/**
 * W1-R6A — Acknowledged Request Orchestration Controller.
 *
 * Owns the deferred-effects orchestration that surrounds the acknowledged
 * data-loading protocol: readiness/start lifecycle, latest-wins search intent
 * coalescing, deferred config reconciliation, and the { project / retry / settle }
 * projection lifecycle. The `DataRequestCoordinator` remains the single authority
 * for request identity, query generations, pagination position, cancellation and
 * config acceptance; this controller only sequences its actions.
 *
 * The component (`EnhancedSelect`) is the sole owner of DOM / engine / render
 * effects and injects them through `AcknowledgedRequestDeps`. Coordination decides
 * *when/why*; the component decides *how to render and emit*.
 *
 * Acknowledged stays opt-in (legacy remains default). No public API, config type,
 * DTO, dependency, or protocol change is introduced here.
 */
import {
  DataRequestCoordinator,
  type DataCoordinatorAction,
  type DataCoordinatorConfig,
  type DataCoordinatorSnapshot,
  type DataRequest,
  type DataSearchMode,
} from '../../data-loading/request-coordinator.js';
import type {
  DataLoadingConfigErrorDetail,
  DataLoadingStateSnapshot,
  DataProjectionEventDetail,
  DataRequestCancelNotification,
  DataRequestCompletion,
  DataRequestCompletionResult,
  ResolvedDataLoadingConfig,
} from '../../data-loading/public-types.js';
import type { GlobalSelectConfig } from '../../config/global-config.js';
import { createItemRegistry, type DuplicateKeyPolicy, type ItemRegistry } from '../../engine/item-registry.js';
import type { ItemAdapter } from '../../engine/item-adapter.js';
import type { SelectKey } from '../../engine/contracts.js';
import type { GroupedItem } from '../../types.js';

export interface AcknowledgedProjectionDiagnostic {
  requestId: string;
  queryGeneration: number;
  message: string;
}

/** Minimal mutable view of the component state the controller writes. */
export interface AcknowledgedCoordinationState {
  searchQuery: string;
  loadedItems: unknown[];
  groupedItems: GroupedItem[];
  preserveScrollPosition: boolean;
  lastScrollPosition: number;
  isBusy: boolean;
  isSearching: boolean;
  isExpanded: boolean;
  lastNotifiedQuery: string | null;
  lastNotifiedResultCount: number;
  currentPage: number;
}

/**
 * Effects the controller invokes but does not own. The component supplies every
 * implementation; the controller only decides sequencing.
 */
export interface AcknowledgedRequestDeps {
  // Reads
  state: () => AcknowledgedCoordinationState;
  config: () => GlobalSelectConfig;
  dataLoadingConfig: () => ResolvedDataLoadingConfig;
  createCoordinatorConfig: () => DataCoordinatorConfig;
  itemAdapter: () => ItemAdapter<unknown, SelectKey, unknown>;
  isConnected: () => boolean;
  hasEverConnected: () => boolean;
  isOpen: () => boolean;
  isActivelyEditingSearchInput: () => boolean;
  currentRenderCycle: () => number;
  renderPlanFilteredKeys: () => readonly SelectKey[];
  getScrollTop: () => number;
  busyPresentationVisible: () => boolean;
  dataRequestCancelCallback: () => ((detail: DataRequestCancelNotification) => void) | undefined;
  dataProjectionCallback: () => ((detail: DataProjectionEventDetail) => void) | undefined;
  dataLoadingConfigErrorCallback: () => ((detail: DataLoadingConfigErrorDetail) => void) | undefined;

  // Writes / effects
  setInputValue: (value: string) => void;
  setScrollTop: (value: number) => void;
  rebuildItemRegistry: (items: unknown[], stagedRegistry: ItemRegistry<unknown, SelectKey>) => void;
  groupItemsByProperty: (items: unknown[]) => GroupedItem[];
  getDuplicateKeyPolicy: () => DuplicateKeyPolicy;
  initializeObservers: () => void;
  renderOptions: () => void;
  waitForRenderCycle: (cycleId: number) => Promise<boolean>;
  updateInputDisplay: () => void;
  syncClearControlState: () => void;
  syncListboxAccessibility: () => void;
  syncRenderedOptionAccessibility: () => void;
  syncLegacyActiveAria: () => void;
  syncBusyPresentation: () => void;
  beginBusyPresentation: () => void;
  cancelBusyPresentation: () => void;
  shouldRenderLoadMoreTrigger: () => boolean;
  addLoadMoreTrigger: () => void;
  removeBusyBucket: () => void;
  observeSelectedLabelTooltipTargets: () => void;
  refreshSelectedLabelTooltipMeasurements: () => void;
  handleSearch: (query: string) => void;
  handleOpen: () => void;
  handleError: (error: Error) => void;
  emit: (name: string, detail: unknown) => void;
  track: (type: string, name: string, detail: unknown) => void;
  dispatchEvent: (name: string, detail: unknown) => void;
}

export class AcknowledgedRequestController {
  private coordinator: DataRequestCoordinator | null = null;
  private searchMode: DataSearchMode | null = null;
  private ready = false;
  private deferredStart = false;
  private startTask: Promise<void> | null = null;
  private clearCoordinatorAfterProjection = false;
  private configUpdatePending = false;
  private deferredModeChange = false;
  private projectionPending = false;
  private projectionSettling = false;
  private pendingSearchQuery: string | null = null;
  private projectionFailureStageForTest: 'before-publish' | 'after-publish' | null = null;
  private projectionRunning = false;
  private projectionTask: Promise<void> | null = null;
  private projectionScrollTop = 0;
  private lastRequest: DataRequest | null = null;
  private projectionCommitsPosition = false;
  private projectionRequest: DataRequest | null = null;
  private projectionAttempt = 0;
  private projectionDiagnostic: AcknowledgedProjectionDiagnostic | null = null;

  constructor(private readonly deps: AcknowledgedRequestDeps) {}

  // ---- read-only accessors (component render pipeline + tests) ----
  get dataRequestCoordinator(): DataRequestCoordinator | null { return this.coordinator; }
  get acknowledgedSearchMode(): DataSearchMode | null { return this.searchMode; }
  get acknowledgedReady(): boolean { return this.ready; }
  get acknowledgedProjectionPending(): boolean { return this.projectionPending; }
  get acknowledgedStartTask(): Promise<void> | null { return this.startTask; }
  get acknowledgedPendingSearchQuery(): string | null { return this.pendingSearchQuery; }
  set acknowledgedPendingSearchQuery(value: string | null) { this.pendingSearchQuery = value; }

  // ---- ensureCoordinator ----

  ensureCoordinator(): DataRequestCoordinator | null {
    if (!this.coordinator) {
      try {
        this.coordinator = new DataRequestCoordinator({
          config: this.deps.createCoordinatorConfig(),
          initialQuery: this.deps.state().searchQuery,
          initialItems: this.deps.state().loadedItems,
          hasMore: this.deps.config().infiniteScroll.enabled || this.deps.config().loadMore.enabled,
        });
      } catch (error) {
        const detail: DataLoadingConfigErrorDetail = {
          issues: [{
            path: 'dataLoading',
            code: 'invalid-value',
            message: `Acknowledged data loading could not start: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
        this.deps.emit('dataLoadingConfigError', detail);
        try {
          this.deps.dataLoadingConfigErrorCallback()?.(detail);
        } catch (callbackError) {
          this.deps.handleError(callbackError as Error);
        }
        return null;
      }
    }
    this.searchMode = this.deps.dataLoadingConfig().searchMode;
    return this.coordinator;
  }

  // ---- runStartTask ----

  async runStartTask(): Promise<void> {
    const coordinator = this.coordinator;
    const projectionRecoveryOnly = Boolean(coordinator && this.projectionPending);
    if (
      !coordinator
      || (this.deps.dataLoadingConfig().protocol !== 'acknowledged' && !projectionRecoveryOnly)
      || !this.deps.isConnected()
    ) return;
    if (this.ready) return;

    if (this.projectionPending) {
      const interruptedProjection = this.projectionTask;
      if (interruptedProjection) await interruptedProjection;
      if (!this.deps.isConnected()) return;
      if (this.projectionPending) {
        await this.retryAcknowledgedProjection();
      }
      if (!this.deps.isConnected() || this.projectionPending) return;
    }

    if (
      this.deps.dataLoadingConfig().protocol !== 'acknowledged'
      || !this.coordinator
    ) return;

    if (this.pendingSearchQuery !== null) {
      this.deps.state().searchQuery = this.pendingSearchQuery;
      this.deps.setInputValue(this.pendingSearchQuery);
      this.pendingSearchQuery = null;
    }

    const configUpdate = coordinator.updateConfig(this.deps.createCoordinatorConfig());
    if (configUpdate.status !== 'accepted') {
      this.ready = false;
      return;
    }
    this.configUpdatePending = false;
    this.deferredModeChange = false;
    this.clearCoordinatorAfterProjection = false;

    this.ready = true;
    this.deps.initializeObservers();
    const configActions = configUpdate.actions;
    this.dispatchAcknowledgedActions(configActions);
    const connectionActions = coordinator.connect(this.deps.state().searchQuery);
    this.dispatchAcknowledgedActions(connectionActions);
    if (configActions.length === 0 && connectionActions.length === 0) this.deps.renderOptions();
    const readyRenderCycleId = this.deps.currentRenderCycle();
    const readyRenderCompleted = await this.deps.waitForRenderCycle(readyRenderCycleId);
    if (!readyRenderCompleted) {
      this.ready = false;
      throw new Error('Acknowledged readiness render was superseded before completion');
    }
  }

  // ---- dispatchAcknowledgedActions ----

  dispatchAcknowledgedActions(actions: readonly DataCoordinatorAction[]): void {
    for (const action of actions) {
      if (action.type === 'cancel') {
        this.deps.cancelBusyPresentation();
        const snapshot = this.coordinator?.getSnapshot();
        if (snapshot) {
          this.deps.state().isBusy = snapshot.busy || this.projectionPending;
          this.deps.state().isSearching = snapshot.activeRequest?.kind === 'search';
          this.deps.syncListboxAccessibility();
        }
        this.dispatchAcknowledgedEvent('dataRequestCancel', action.notification);
        try {
          this.deps.dataRequestCancelCallback()?.(action.notification);
        } catch (error) {
          this.deps.handleError(error as Error);
        }
        continue;
      }

      const request = action.request;
      const coordinator = this.coordinator;
      if (!coordinator || !this.ready) continue;

      if (request.kind === 'loadMore') {
        this.deps.state().lastScrollPosition = this.deps.getScrollTop();
        this.projectionScrollTop = this.deps.state().lastScrollPosition;
        this.deps.state().preserveScrollPosition = true;
        this.deps.state().isSearching = false;
      } else {
        this.projectionScrollTop = 0;
        this.deps.state().preserveScrollPosition = false;
        this.deps.state().isSearching = true;
      }
      this.deps.beginBusyPresentation();
      this.deps.state().isBusy = true;
      this.lastRequest = request;
      this.deps.syncListboxAccessibility();
      this.deps.renderOptions();
      if (request.kind === 'loadMore') {
        this.deps.setScrollTop(this.deps.state().lastScrollPosition);
      }

      if (!coordinator.markNotificationsDispatched(request.requestId)) continue;

      if (request.kind === 'search') {
        const detail = { query: request.query, results: [], count: 0, request };
        this.dispatchAcknowledgedEvent('search', detail);
        try {
          const callback = this.deps.config().callbacks.onSearch as unknown as
            ((query: string, context: DataRequest) => void) | undefined;
          callback?.(request.query, request);
        } catch (error) {
          this.deps.handleError(error as Error);
        }
      } else {
        const page = request.position.mode === 'page'
          ? request.position.page
          : request.position.ordinal;
        const detail = { page, items: [], request };
        this.dispatchAcknowledgedEvent('loadMore', detail);
        try {
          const callback = this.deps.config().callbacks.onLoadMore as unknown as
            ((page: number, context: DataRequest) => void) | undefined;
          callback?.(page, request);
        } catch (error) {
          this.deps.handleError(error as Error);
        }
      }
    }
  }

  // ---- dispatchAcknowledgedEvent ----

  dispatchAcknowledgedEvent(name: string, detail: unknown): void {
    this.deps.dispatchEvent(name, detail);
    this.deps.track('event', name, detail);
  }

  // ---- failNextProjectionForTest ----

  private failNextProjectionForTest(stage: 'before-publish' | 'after-publish' = 'before-publish'): void {
    this.projectionFailureStageForTest = stage;
  }

  // ---- retryAcknowledgedProjection ----

  retryAcknowledgedProjection(): Promise<void> {
    if (!this.coordinator || !this.projectionPending) return Promise.resolve();
    return this.projectAcknowledgedSnapshot(
      this.coordinator.getSnapshot(),
      this.projectionRequest ?? this.lastRequest,
      this.projectionCommitsPosition,
    );
  }

  // ---- acknowledgedSnapshotDiffersFromLoadedItems ----

  acknowledgedSnapshotDiffersFromLoadedItems(snapshot: DataCoordinatorSnapshot): boolean {
    const loadedItems = this.deps.state().loadedItems;
    return loadedItems.length !== snapshot.items.length
      || loadedItems.some((item, index) => item !== snapshot.items[index]);
  }

  // ---- reconcileAcknowledgedSnapshot ----

  reconcileAcknowledgedSnapshot(snapshot: DataCoordinatorSnapshot): void {
    if (!this.acknowledgedSnapshotDiffersFromLoadedItems(snapshot)) return;
    const activeProjection = this.projectionTask;
    if (this.projectionRunning && activeProjection) {
      // Deferred config is reconciled from inside the current projection's
      // settlement callback. Wait until that task releases its running guard,
      // then project the coordinator's latest accepted snapshot.
      void activeProjection.then(() => {
        if (!this.deps.isConnected()) return;
        const latestSnapshot = this.coordinator?.getSnapshot() ?? snapshot;
        if (this.acknowledgedSnapshotDiffersFromLoadedItems(latestSnapshot)) {
          void this.projectAcknowledgedSnapshot(latestSnapshot, null, false);
        } else {
          this.dispatchPendingAcknowledgedSearchIntent();
        }
      });
      return;
    }
    void this.projectAcknowledgedSnapshot(snapshot, null, false);
  }

  // ---- projectAcknowledgedSnapshot ----

  projectAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
  ): Promise<void> {
    if (this.projectionRunning) {
      return this.projectionTask ?? Promise.resolve();
    }

    this.projectionRequest = request ?? this.projectionRequest;
    this.projectionAttempt += 1;
    this.projectionPending = true;
    const items = Array.from(snapshot.items);
    let stagedRegistry: ItemRegistry<unknown, SelectKey>;
    let groupedItems: GroupedItem[];
    try {
      stagedRegistry = createItemRegistry(items, this.deps.itemAdapter(), {
        duplicateKeyPolicy: this.deps.getDuplicateKeyPolicy(),
      });
      groupedItems = this.deps.groupItemsByProperty(items);
      if (this.projectionFailureStageForTest === 'before-publish') {
        this.projectionFailureStageForTest = null;
        throw new Error('Injected acknowledged projection failure before publication');
      }
    } catch (error) {
      this.deps.syncListboxAccessibility();
      this.recordAcknowledgedProjectionFailure(snapshot, request, error);
      return Promise.resolve();
    }

    this.projectionRunning = true;
    const task = this.applyAcknowledgedSnapshot(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
    const trackedTask = task.finally(() => {
      if (this.projectionTask === trackedTask) {
        this.projectionRunning = false;
        this.projectionTask = null;
      }
    });
    this.projectionTask = trackedTask;
    return trackedTask;
  }

  // ---- applyAcknowledgedSnapshot ----

  async applyAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
    items: unknown[],
    stagedRegistry: ItemRegistry<unknown, SelectKey>,
    groupedItems: GroupedItem[],
  ): Promise<void> {
    let published = false;
    try {
      this.deps.rebuildItemRegistry(items, stagedRegistry);
      this.deps.state().groupedItems = groupedItems;
      if (commitPosition && request) {
        this.deps.state().currentPage = snapshot.lastCommittedPage
          ?? (request.position.mode === 'page' ? request.position.page : request.position.ordinal);
      }
      this.deps.state().isSearching = false;
      this.deps.state().isBusy = true;
      this.deps.state().lastScrollPosition = this.projectionScrollTop;
      this.deps.state().preserveScrollPosition = request?.kind === 'loadMore';
      published = true;

      if (this.projectionFailureStageForTest === 'after-publish') {
        this.projectionFailureStageForTest = null;
        throw new Error('Injected acknowledged projection failure after publication');
      }

      if (
        !this.deps.state().searchQuery
        && this.pendingSearchQuery === null
        && !this.deps.isActivelyEditingSearchInput()
        && !(
          this.deps.dataLoadingConfig().protocol === 'acknowledged'
          && (this.deps.dataLoadingConfig().searchMode === 'remote' || this.deps.dataLoadingConfig().searchMode === 'hybrid')
          && this.deps.dataLoadingConfig().minSearchCharacters > 0
        )
      ) {
        this.deps.updateInputDisplay();
      }
      this.deps.syncListboxAccessibility();
      this.deps.renderOptions();
      const renderCycleId = this.deps.currentRenderCycle();
      const completed = await this.deps.waitForRenderCycle(renderCycleId);
      if (!completed) throw new Error('Acknowledged snapshot render was superseded before completion');

      this.deps.state().isBusy = snapshot.busy;
      if (!snapshot.busy) {
        this.deps.syncBusyPresentation();
        const shouldReconcileEmptyState =
          snapshot.status === 'exhausted'
          && this.deps.renderPlanFilteredKeys().length === 0;

        if (shouldReconcileEmptyState) {
          // The first projection rendered while logically busy, so the empty
          // state was intentionally suppressed. Reconcile only this terminal
          // empty case after settlement; keep any minimum-duration busy
          // presentation and its timer intact.
          this.deps.renderOptions();
          const emptyStateRenderCycleId = this.deps.currentRenderCycle();
          const emptyStateRenderCompleted = await this.deps.waitForRenderCycle(emptyStateRenderCycleId);
          if (!emptyStateRenderCompleted) {
            throw new Error('Acknowledged empty-state render was superseded before completion');
          }
        } else {
          if (!this.deps.busyPresentationVisible()) {
            this.deps.removeBusyBucket();
          }
          if (this.deps.shouldRenderLoadMoreTrigger()) this.deps.addLoadMoreTrigger();
        }
      }
      this.deps.setScrollTop(this.projectionScrollTop);
      this.deps.syncListboxAccessibility();
      this.deps.syncRenderedOptionAccessibility();
      this.deps.syncLegacyActiveAria();
      this.deps.state().preserveScrollPosition = false;
      this.projectionPending = false;
      this.projectionDiagnostic = null;
      this.projectionSettling = true;
      try {
        this.dispatchDataProjectionNotification({
          requestId: this.projectionRequest?.requestId ?? request?.requestId ?? 'unknown',
          queryGeneration: this.projectionRequest?.queryGeneration ?? snapshot.queryGeneration,
          attempt: this.projectionAttempt,
          status: 'complete',
        });
      } finally {
        this.projectionSettling = false;
      }
      if (this.clearCoordinatorAfterProjection) {
        this.coordinator = null;
        this.searchMode = null;
        this.clearCoordinatorAfterProjection = false;
        this.projectionRequest = null;
      } else {
        this.projectionRequest = null;
      }
      this.finishAcknowledgedProjectionSettlement();
    } catch (error) {
      if (published) {
        if (this.deps.isConnected()) this.deps.state().isBusy = true;
        this.deps.state().isSearching = false;
        this.deps.syncListboxAccessibility();
      }
      this.projectionPending = true;
      this.recordAcknowledgedProjectionFailure(snapshot, request, error);
    }
  }

  // ---- recordAcknowledgedProjectionFailure ----

  recordAcknowledgedProjectionFailure(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    error: unknown,
  ): void {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostic = {
      requestId: this.projectionRequest?.requestId ?? request?.requestId ?? 'unknown',
      queryGeneration: this.projectionRequest?.queryGeneration ?? snapshot.queryGeneration,
      message,
    };
    this.projectionDiagnostic = diagnostic;
    this.deps.emit('diagnostic', {
      timestamp: Date.now(),
      source: 'event',
      name: 'acknowledgedProjectionFailed',
      detail: diagnostic,
    });
    if (diagnostic.requestId !== 'unknown') {
      this.dispatchDataProjectionNotification({
        requestId: diagnostic.requestId,
        queryGeneration: diagnostic.queryGeneration,
        attempt: this.projectionAttempt,
        status: 'failed',
        error: { message },
      });
    }
  }

  // ---- dispatchDataProjectionNotification ----

  dispatchDataProjectionNotification(detail: DataProjectionEventDetail): void {
    this.dispatchAcknowledgedEvent('dataProjection', detail);
    try {
      this.deps.dataProjectionCallback()?.(detail);
    } catch (error) {
      this.deps.handleError(error as Error);
    }
  }

  // ---- dispatchPendingAcknowledgedSearchIntent ----

  dispatchPendingAcknowledgedSearchIntent(): void {
    const query = this.pendingSearchQuery;
    if (query === null || !this.ready || !this.deps.isConnected()) return;

    this.pendingSearchQuery = null;
    this.deps.handleSearch(query);
  }

  // ---- finishAcknowledgedProjectionSettlement ----

  finishAcknowledgedProjectionSettlement(): void {
    const coordinator = this.coordinator;
    const query = this.pendingSearchQuery;

    if (this.deps.dataLoadingConfig().protocol !== 'acknowledged' || !coordinator) {
      this.configUpdatePending = false;
      this.deferredModeChange = false;
      if (this.deps.dataLoadingConfig().protocol === 'legacy' && query !== null && this.deps.isConnected()) {
        this.pendingSearchQuery = null;
        this.deps.handleSearch(query);
      } else {
        this.dispatchPendingAcknowledgedSearchIntent();
      }
      return;
    }

    if (!this.deps.isConnected() || !this.ready) return;

    if (this.configUpdatePending) {
      const requiresSingleLatestQueryRequest = this.deferredModeChange && query !== null;
      if (requiresSingleLatestQueryRequest) {
        // Apply the mode transition while disconnected, set the latest query,
        // then reconnect once. This prevents an intermediate request for the
        // pre-projection query from escaping before the coalesced latest one.
        this.dispatchAcknowledgedActions(coordinator.disconnect());
      }

      const update = coordinator.updateConfig(this.deps.createCoordinatorConfig());
      if (update.status !== 'accepted') {
        this.ready = false;
        return;
      }
      this.configUpdatePending = false;
      this.deferredModeChange = false;

      if (requiresSingleLatestQueryRequest && query !== null) {
        this.pendingSearchQuery = null;
        this.deps.state().searchQuery = query;
        this.deps.setInputValue(query);
        this.dispatchAcknowledgedActions(coordinator.setQuery(query));
        this.dispatchAcknowledgedActions(coordinator.connect(query));
        this.deps.syncListboxAccessibility();
        this.deps.handleSearch(query);
        return;
      }

      this.dispatchAcknowledgedActions(update.actions);
      const state = coordinator.getSnapshot();
      this.deps.state().isBusy = state.busy;
      this.deps.state().isSearching = state.activeRequest?.kind === 'search';
      this.deps.syncListboxAccessibility();
      if (
        update.actions.every((action) => action.type !== 'request')
        && this.acknowledgedSnapshotDiffersFromLoadedItems(state)
      ) {
        this.reconcileAcknowledgedSnapshot(state);
        return;
      }
    }

    this.dispatchPendingAcknowledgedSearchIntent();
  }
  // ==== Public orchestration (ports of component entry points) ====

  /** Open the acknowledged request lifecycle after the host has installed listeners. */
  start(): void {
    const projectionRecoveryOnly = Boolean(this.coordinator && this.projectionPending);
    if (this.deps.dataLoadingConfig().protocol !== 'acknowledged' && !projectionRecoveryOnly) return;

    if (this.deps.dataLoadingConfig().protocol === 'acknowledged' && !this.ensureCoordinator()) return;
    if (!this.deps.isConnected()) {
      if (!this.deps.hasEverConnected()) this.deferredStart = true;
      return;
    }
    if (this.ready) return;
    if (this.startTask) {
      // A reconnect can arrive while the previous readiness task is still
      // unwinding an interrupted render. Preserve the restart request so the
      // accepted projection is recovered as soon as that task settles.
      this.deferredStart = true;
      return;
    }

    const task = this.runStartTask();
    this.startTask = task;
    void task.finally(() => {
      if (this.startTask !== task) return;
      this.startTask = null;
      if (this.deferredStart && this.deps.isConnected()) {
        this.deferredStart = false;
        this.start();
      }
    }).catch((error) => this.deps.handleError(error as Error));
  }

  /** Teardown invoked from the component's disconnectedCallback. */
  disconnect(): boolean {
    if (!this.coordinator) return false;
    const actions = this.coordinator.disconnect();
    this.ready = false;
    this.dispatchAcknowledgedActions(actions);
    this.deps.state().isBusy = false;
    this.deps.state().isSearching = false;
    this.deps.state().preserveScrollPosition = false;
    return true;
  }

  /** Legacy deferred-start reset (consumed by the component on reconnect). */
  consumeDeferredStart(): boolean {
    const deferred = this.deferredStart;
    this.deferredStart = false;
    return deferred;
  }

  setDeferredStart(): void {
    this.deferredStart = true;
  }

  hasCoordinator(): boolean {
    return this.coordinator !== null;
  }

  /** Return detached coordinator state without exposing its canonical item storage. */
  getDataLoadingState(): DataLoadingStateSnapshot {
    const coordinator = this.coordinator;
    if (!coordinator) {
      const dl = this.deps.dataLoadingConfig();
      const cfg = this.deps.config();
      const isRemote = dl.searchMode === 'remote' || dl.searchMode === 'hybrid';
      const nextEligiblePosition = dl.paginationMode === 'cursor'
        ? { mode: 'cursor' as const, ordinal: 1 }
        : {
          mode: 'page' as const,
          page: isRemote ? dl.firstPage : (cfg.infiniteScroll.initialPage ?? 1) + 1,
        };
      return {
        status: 'idle',
        connected: this.deps.isConnected(),
        busy: false,
        projectionPending: false,
        queryGeneration: 0,
        activeRequest: null,
        hasMore: dl.protocol === 'acknowledged'
          && !isRemote
          && (cfg.infiniteScroll.enabled || cfg.loadMore.enabled),
        nextEligiblePosition,
        error: null,
        resourceLimit: null,
      };
    }

    const snapshot = coordinator.getSnapshot();
    const activeRequest = snapshot.activeRequest
      ? {
        ...snapshot.activeRequest,
        position: { ...snapshot.activeRequest.position },
      } as DataRequest
      : null;
    return {
      status: snapshot.status,
      connected: snapshot.connected,
      busy: snapshot.busy || this.projectionPending,
      projectionPending: this.projectionPending,
      queryGeneration: snapshot.queryGeneration,
      activeRequest,
      hasMore: snapshot.hasMore,
      nextEligiblePosition: { ...snapshot.nextEligiblePosition },
      error: snapshot.error ? { ...snapshot.error } : null,
      resourceLimit: snapshot.resourceLimit ? { ...snapshot.resourceLimit } : null,
    };
  }

  /** Synchronously accept/classify a host completion; DOM projection proceeds asynchronously. */
  completeDataRequest(completion: DataRequestCompletion): DataRequestCompletionResult {
    const coordinator = this.coordinator;
    if (!coordinator) {
      const candidate = completion as unknown;
      if (
        candidate === null
        || typeof candidate !== 'object'
        || !('requestId' in candidate)
        || typeof candidate.requestId !== 'string'
        || candidate.requestId.length === 0
        || !('queryGeneration' in candidate)
        || !Number.isSafeInteger(candidate.queryGeneration)
        || (candidate.queryGeneration as number) < 0
        || !('status' in candidate)
        || typeof candidate.status !== 'string'
        || !['succeeded', 'empty', 'exhausted', 'failed', 'cancelled'].includes(candidate.status)
      ) return 'invalid';
      return 'unknown-request';
    }

    const snapshotBefore = coordinator.getSnapshot();
    const completionRecord = completion && typeof completion === 'object'
      ? completion as unknown as Record<string, unknown>
      : null;
    const activeRequest = snapshotBefore.activeRequest;
    const request = activeRequest
      && completionRecord?.requestId === activeRequest.requestId
      && completionRecord?.queryGeneration === activeRequest.queryGeneration
      ? activeRequest
      : null;
    const status = completionRecord?.status;
    const advancesPosition = status === 'succeeded'
      || status === 'exhausted'
      || (status === 'empty' && completionRecord?.advance === 'next');
    const result = coordinator.completeDataRequest(completion);

    if (result === 'accepted' && request) {
      this.lastRequest = request;
      this.projectionRequest = request;
      this.projectionAttempt = 0;
      this.projectionCommitsPosition = advancesPosition;
      void this.projectAcknowledgedSnapshot(coordinator.getSnapshot(), request, advancesPosition);
    } else if (result === 'resource-limit') {
      const resourceLimit = coordinator.getSnapshot().resourceLimit;
      this.deps.emit('diagnostic', {
        timestamp: Date.now(),
        source: 'event',
        name: 'acknowledgedDataLoadingResourceLimit',
        detail: resourceLimit,
      });
    }

    return result;
  }

  /**
   * Search intent (component's _handleSearch acknowledged branches).
   * Returns true when the intent was handled by the acknowledged path; false
   * when the caller must continue with legacy/local search handling.
   */
  handleSearchIntent(query: string): boolean {
    const previousQuery = this.pendingSearchQuery ?? this.deps.state().searchQuery;
    const queryPresenceChanged = Boolean(previousQuery) !== Boolean(query);
    if (this.coordinator && (this.projectionPending || this.projectionSettling)) {
      // Keep the committed query/generation stable until the accepted snapshot
      // has been projected. Coalesce input as a latest-wins intent and dispatch
      // exactly one new generation after recovery/projection succeeds.
      this.pendingSearchQuery = query;
      this.deps.setInputValue(query);
      this.deps.syncClearControlState();
      if (queryPresenceChanged) this.deps.observeSelectedLabelTooltipTargets();
      this.deps.refreshSelectedLabelTooltipMeasurements();
      return true;
    }

    const dl = this.deps.dataLoadingConfig();
    if (dl.protocol === 'acknowledged' && (dl.searchMode === 'remote' || dl.searchMode === 'hybrid')) {
      const state = this.deps.state();
      const wasEligible = Array.from(state.searchQuery.trim()).length >= dl.minSearchCharacters;
      const isEligible = Array.from(query.trim()).length >= dl.minSearchCharacters;
      if (wasEligible && !isEligible) this.deps.cancelBusyPresentation();
      state.searchQuery = query;
      this.deps.syncClearControlState();
      if (queryPresenceChanged) this.deps.observeSelectedLabelTooltipTargets();
      this.deps.refreshSelectedLabelTooltipMeasurements();
      state.lastNotifiedQuery = query;
      state.lastNotifiedResultCount = 0;
      if (this.coordinator) {
        const beforeSnapshot = this.coordinator.getSnapshot();
        const actions = this.coordinator.setQuery(query);
        if (this.ready) this.dispatchAcknowledgedActions(actions);
        const startsRequest = actions.some((action) => action.type === 'request');
        if (this.ready && !startsRequest) {
          const snapshot = this.coordinator.getSnapshot();
          const restoredDataChanged = beforeSnapshot.items.length !== snapshot.items.length
            || beforeSnapshot.items.some((item, index) => item !== snapshot.items[index])
            || beforeSnapshot.hasMore !== snapshot.hasMore
            || JSON.stringify(beforeSnapshot.nextEligiblePosition) !== JSON.stringify(snapshot.nextEligiblePosition);
          state.isBusy = snapshot.busy || this.projectionPending;
          state.isSearching = snapshot.activeRequest?.kind === 'search';
          this.deps.syncListboxAccessibility();
          if (actions.some((action) => action.type === 'cancel') || restoredDataChanged) {
            void this.projectAcknowledgedSnapshot(snapshot, null, false);
          } else {
            this.deps.renderOptions();
          }
        } else if (!this.ready) {
          this.deps.renderOptions();
        }
      } else if (!this.deps.isOpen()) {
        this.deps.handleOpen();
      } else {
        this.deps.renderOptions();
      }
      return true;
    }
    return false;
  }

  /** Local acknowledged path: pagination still belongs to the coordinator's generation. */
  dispatchLocalSearchQuery(query: string): void {
    if (this.deps.dataLoadingConfig().protocol === 'acknowledged' && this.coordinator) {
      this.dispatchAcknowledgedActions(this.coordinator.setQuery(query));
    }
  }

  /**
   * Reconcile acknowledged lifecycle after the component applied a new dataLoading
   * config. Ports the acknowledged branches of the component's updateConfig.
   */
  onConfigUpdated(previous: ResolvedDataLoadingConfig, searchEligibilityBecameInactive: boolean): void {
    const dl = this.deps.dataLoadingConfig();
    this.searchMode = dl.searchMode;
    if (dl.protocol === 'legacy') this.deferredStart = false;
    const coordinator = this.coordinator;
    const switchesToLegacy = previous.protocol === 'acknowledged' && dl.protocol === 'legacy';
    const acknowledgedModeChanged = previous.protocol !== dl.protocol
      || previous.searchMode !== dl.searchMode
      || previous.paginationMode !== dl.paginationMode;
    if (searchEligibilityBecameInactive) this.deps.cancelBusyPresentation();

    if (coordinator && switchesToLegacy) {
      if (this.ready && !this.projectionPending && !this.projectionSettling) {
        const update = coordinator.updateConfig(this.deps.createCoordinatorConfig());
        if (update.status === 'accepted') this.dispatchAcknowledgedActions(update.actions);
      }
      this.ready = false;
      this.dispatchAcknowledgedActions(coordinator.disconnect());
      if (this.projectionPending || this.projectionSettling) {
        this.clearCoordinatorAfterProjection = true;
      } else {
        this.coordinator = null;
        this.searchMode = null;
        this.deps.state().isBusy = false;
        this.deps.state().isSearching = false;
        this.deps.syncListboxAccessibility();
        this.deps.renderOptions();
      }
    } else if (coordinator && dl.protocol === 'acknowledged') {
      this.clearCoordinatorAfterProjection = false;
      if (this.projectionPending || this.projectionSettling) {
        this.configUpdatePending = true;
        this.deferredModeChange ||= acknowledgedModeChanged;
      } else if (this.ready) {
        const update = coordinator.updateConfig(this.deps.createCoordinatorConfig());
        if (update.status === 'accepted') {
          this.dispatchAcknowledgedActions(update.actions);
          const snapshot = coordinator.getSnapshot();
          this.deps.state().isBusy = snapshot.busy;
          this.deps.state().isSearching = snapshot.activeRequest?.kind === 'search';
          this.deps.syncListboxAccessibility();
          if (update.actions.every((action) => action.type !== 'request')) {
            if (this.acknowledgedSnapshotDiffersFromLoadedItems(snapshot)) {
              this.reconcileAcknowledgedSnapshot(snapshot);
            } else {
              this.deps.renderOptions();
            }
          }
        }
      }
    }
  }

  /** Manual/sentinel load-more for the acknowledged protocol (and post-config reconnect path). */
  loadMore(trigger: 'manual' | 'sentinel'): boolean {
    if (!this.coordinator || !this.ready || this.projectionPending || this.projectionSettling) return false;
    const actions = this.coordinator.requestLoadMore(trigger);
    this.dispatchAcknowledgedActions(actions);
    return true;
  }

  /** Keyboard boundary / sentinel gating read. */
  hasInFlightProjection(): boolean {
    return this.projectionPending || this.projectionSettling;
  }

  // ==== Test seams (public for the harness; mirror the historical members) ====

  enableForTest(config: DataCoordinatorConfig, options: { hasMore?: boolean } = {}): void {
    if (this.coordinator) {
      throw new Error('Acknowledged data loading is already enabled for this test instance');
    }
    this.searchMode = config.dataLoading?.searchMode ?? 'local';
    this.coordinator = new DataRequestCoordinator({
      config,
      initialQuery: this.deps.state().searchQuery,
      initialItems: this.deps.state().loadedItems,
      hasMore: options.hasMore,
    });
    this.ready = false;
    if (this.deps.isConnected()) this.deps.initializeObservers();
  }

  /** Listener installation must precede this private test-only readiness gate. */
  async setReadyForTest(): Promise<void> {
    if (!this.coordinator) throw new Error('Enable acknowledged data loading before readiness');
    if (!this.deps.isConnected()) throw new Error('Acknowledged readiness requires a connected test element');
    if (this.ready) return;

    if (this.projectionPending) {
      const interruptedProjection = this.projectionTask;
      if (interruptedProjection) await interruptedProjection;
      if (this.projectionPending) {
        await this.retryAcknowledgedProjection();
      }
      if (this.projectionPending) {
        throw new Error('Acknowledged readiness cannot open while snapshot projection is pending');
      }
    }

    if (this.pendingSearchQuery !== null) {
      const query = this.pendingSearchQuery;
      this.deps.state().searchQuery = query;
      this.deps.setInputValue(query);
      this.pendingSearchQuery = null;
    }

    this.ready = true;
    this.deps.initializeObservers();
    const actions = this.coordinator.connect(this.deps.state().searchQuery);
    this.dispatchAcknowledgedActions(actions);
    if (actions.length === 0) this.deps.renderOptions();
    const readyRenderCycleId = this.deps.currentRenderCycle();
    const readyRenderCompleted = await this.deps.waitForRenderCycle(readyRenderCycleId);
    if (!readyRenderCompleted) {
      this.ready = false;
      throw new Error('Acknowledged readiness render was superseded before completion');
    }
  }

  async completeForTest(completion: unknown): Promise<string> {
    const result = this.completeDataRequest(completion as DataRequestCompletion);
    if (result !== 'accepted') return result;
    await this.projectionTask;
    return result;
  }

  failNextProjection(stage: 'before-publish' | 'after-publish' = 'before-publish'): void {
    this.projectionFailureStageForTest = stage;
  }

  retryProjectionForTest(): Promise<void> {
    return this.retryAcknowledgedProjection();
  }
}

