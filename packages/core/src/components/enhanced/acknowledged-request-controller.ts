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
  DatasetReplacement,
  DatasetReplacementResult,
  ItemPresentationRecord,
  ItemPresentationResolver,
  PresentationRefreshOptions,
  PresentationRefreshResult,
} from '../../data-loading/presentation-refresh.js';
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
import { type DuplicateKeyPolicy, type ItemRegistry } from '../../engine/item-registry.js';
import type { ItemAdapter } from '../../engine/item-adapter.js';
import type { SelectKey } from '../../engine/contracts.js';
import type { GroupedItem } from '../../types.js';
import {
  AcknowledgedSnapshotProjector,
  type AcknowledgedProjectionDiagnostic,
  type AcknowledgedSnapshotProjectorDeps,
} from './acknowledged-snapshot-projector.js';

export type { AcknowledgedProjectionDiagnostic } from './acknowledged-snapshot-projector.js';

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
  /**
   * Refresh genuinely detached selected records (selected identities absent
   * from the current accepted dataset) through the component's single
   * `SelectedRecordCache`. Called after a successful presentation-refresh
   * commit so retained detached labels track the new locale. `relabel` may
   * return a replacement item, or `undefined` to leave a record unchanged.
   */
  refreshDetachedSelectedRecords: (relabel: (key: SelectKey, item: unknown) => unknown) => void;
  /**
   * Read-only enumeration of genuinely detached selected records (selected
   * identities absent from the current accepted dataset). Used to run detached
   * resolver validation BEFORE the authoritative commit so a resolver error on a
   * detached record cannot produce an `applied` result over a partially
   * refreshed state. Must not mutate any component state.
   */
  enumerateDetachedSelectedRecords: () => ReadonlyArray<{ key: SelectKey; item: unknown }>;
  /**
   * Advance the component's async selected-value generation so any in-flight
   * deferred selected-record lookup (`fetchSelectedItems`) issued before a
   * presentation refresh cannot settle afterwards and restore old-locale
   * records. Called on a successful refresh commit.
   */
  invalidateAsyncSelectionLookups: () => void;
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
  private pendingSearchQuery: string | null = null;
  /** Deferred local-page clear request (Issue #191) awaiting projection settlement. */
  private pendingLocalClear = false;
  private lastRequest: DataRequest | null = null;
  private readonly projector: AcknowledgedSnapshotProjector;
  /** Highest presentation-refresh revision applied (or in flight) on this instance. */
  private lastAppliedRevision = Number.NEGATIVE_INFINITY;
  /** Highest revision ever *requested*; ensures duplicate/older requests are stale. */
  private lastRequestedRevision = Number.NEGATIVE_INFINITY;
  /** At most one retained latest pending refresh (bounded coordination). */
  private pendingRefresh: { resolve: ItemPresentationResolver; options: PresentationRefreshOptions } | null = null;
  /** Per-revision result resolvers for queued (and the retained) refresh. */
  private readonly pendingRefreshResolvers = new Map<number, (result: PresentationRefreshResult) => void>();
  /** True while the drain loop is applying a retained pending revision. */
  private refreshSettling = false;

  constructor(private readonly deps: AcknowledgedRequestDeps) {
    this.projector = new AcknowledgedSnapshotProjector(this.createProjectorDeps());
  }

  private createProjectorDeps(): AcknowledgedSnapshotProjectorDeps {
    return {
      state: () => this.deps.state(),
      dataLoadingConfig: () => this.deps.dataLoadingConfig(),
      itemAdapter: () => this.deps.itemAdapter(),
      getDuplicateKeyPolicy: () => this.deps.getDuplicateKeyPolicy(),
      isConnected: () => this.deps.isConnected(),
      isActivelyEditingSearchInput: () => this.deps.isActivelyEditingSearchInput(),
      currentRenderCycle: () => this.deps.currentRenderCycle(),
      renderPlanFilteredKeys: () => this.deps.renderPlanFilteredKeys(),
      busyPresentationVisible: () => this.deps.busyPresentationVisible(),
      dataProjectionCallback: () => this.deps.dataProjectionCallback(),
      setInputValue: (value) => this.deps.setInputValue(value),
      setScrollTop: (value) => this.deps.setScrollTop(value),
      rebuildItemRegistry: (items, stagedRegistry) => this.deps.rebuildItemRegistry(items, stagedRegistry),
      groupItemsByProperty: (items) => this.deps.groupItemsByProperty(items),
      renderOptions: () => this.deps.renderOptions(),
      waitForRenderCycle: (cycleId) => this.deps.waitForRenderCycle(cycleId),
      updateInputDisplay: () => this.deps.updateInputDisplay(),
      syncListboxAccessibility: () => this.deps.syncListboxAccessibility(),
      syncRenderedOptionAccessibility: () => this.deps.syncRenderedOptionAccessibility(),
      syncLegacyActiveAria: () => this.deps.syncLegacyActiveAria(),
      syncBusyPresentation: () => this.deps.syncBusyPresentation(),
      removeBusyBucket: () => this.deps.removeBusyBucket(),
      shouldRenderLoadMoreTrigger: () => this.deps.shouldRenderLoadMoreTrigger(),
      addLoadMoreTrigger: () => this.deps.addLoadMoreTrigger(),
      emit: (name, detail) => this.deps.emit(name, detail),
      dispatchAcknowledgedEvent: (name, detail) => this.dispatchAcknowledgedEvent(name, detail),
      handleError: (error) => this.deps.handleError(error),
      latestSnapshot: (fallback) => this.coordinator?.getSnapshot() ?? fallback,
      snapshotDiffersFromLoadedItems: (snapshot) => this.acknowledgedSnapshotDiffersFromLoadedItems(snapshot),
      hasPendingSearchIntent: () => this.pendingSearchQuery !== null,
      consumeClearAfterProjection: () => {
        const clear = this.clearCoordinatorAfterProjection;
        if (clear) {
          this.coordinator = null;
          this.searchMode = null;
          this.clearCoordinatorAfterProjection = false;
        }
        return clear;
      },
      onProjectionSettled: () => this.finishAcknowledgedProjectionSettlement(),
    };
  }

  // ---- read-only accessors (component render pipeline + tests) ----
  get dataRequestCoordinator(): DataRequestCoordinator | null { return this.coordinator; }
  get acknowledgedSearchMode(): DataSearchMode | null { return this.searchMode; }
  get acknowledgedReady(): boolean { return this.ready; }
  get acknowledgedProjectionPending(): boolean { return this.projector.projectionPending; }
  get acknowledgedStartTask(): Promise<void> | null { return this.startTask; }
  get acknowledgedPendingSearchQuery(): string | null { return this.pendingSearchQuery; }
  set acknowledgedPendingSearchQuery(value: string | null) { this.pendingSearchQuery = value; }

  private get projectionPending(): boolean { return this.projector.projectionPending; }
  private get projectionSettling(): boolean { return this.projector.projectionSettling; }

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
      const interruptedProjection = this.projector.waitForProjectionTask();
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
        this.projector.setScrollTop(this.deps.state().lastScrollPosition);
        this.deps.state().preserveScrollPosition = true;
        this.deps.state().isSearching = false;
      } else {
        this.projector.setScrollTop(0);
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

  // ---- retryAcknowledgedProjection ----

  retryAcknowledgedProjection(): Promise<void> {
    const snapshot = this.coordinator?.getSnapshot() ?? null;
    return this.projector.retry(snapshot);
  }

  // ---- refreshItemPresentation (SM-144) ----

  /**
   * Apply a locale/presentation remap to every accepted record through the
   * consumer's resolver, then project the refreshed snapshot through the
   * existing acknowledged projection lifecycle and await settlement.
   *
   * Returns a truthful asynchronous result: `applied` only once this revision's
   * projection has settled; `stale` when a newer revision (or a disconnect)
   * superseded it; `invalid` on resolver error before any mutation; `failed`
   * when a resolved projection fails after authoritative commit.
   */
  async refreshItemPresentation(
    resolve: ItemPresentationResolver,
    options: PresentationRefreshOptions,
  ): Promise<PresentationRefreshResult> {
    const coordinator = this.coordinator;
    if (!coordinator || !this.ready) {
      return { status: 'unsupported', reason: 'acknowledged data loading is not active' };
    }
    // Supported scope for 1.24.0: acknowledged local-page pagination only.
    // Remote/hybrid search and cursor pagination refresh/remap are not
    // supported in this increment; reject BEFORE any mutation so an
    // unsupported caller gets a precise result and the dataset is untouched.
    const dl = this.deps.dataLoadingConfig();
    if (dl.searchMode !== 'local' || dl.paginationMode !== 'page') {
      return {
        status: 'unsupported',
        reason: 'refreshItemPresentation supports acknowledged local-page pagination only',
      };
    }
    const revision = options?.revision;
    if (typeof revision !== 'number' || !Number.isFinite(revision)) {
      return { status: 'invalid', errors: ['revision must be a finite number'] };
    }
    // Only a revision strictly above the highest *requested* revision may
    // proceed. Equalling the highest requested (duplicate) or being lower than
    // it is genuinely stale: a newer intent already exists.
    if (revision <= this.lastRequestedRevision) {
      return { status: 'stale' };
    }
    this.lastRequestedRevision = revision;

    // Bounded latest-revision coordination. If a projection for a prior
    // revision is still settling, do NOT discard this newest valid revision.
    // Retain exactly the latest pending request (older pending ones are
    // superseded) and let the settle loop apply it as soon as the in-flight
    // projection releases. A newer request never has to be re-issued by the
    // caller, and a genuinely newer revision always eventually settles.
    if (this.projector.inFlight || this.refreshSettling) {
      this.pendingRefresh = { resolve, options: { revision } };
      return new Promise<PresentationRefreshResult>((resolveResult) => {
        this.pendingRefreshResolvers.set(revision, resolveResult);
        // Drop resolvers for superseded pending revisions as stale.
        for (const [pendingRevision, resolverFn] of this.pendingRefreshResolvers) {
          if (pendingRevision < revision) {
            this.pendingRefreshResolvers.delete(pendingRevision);
            resolverFn({ status: 'stale' });
          }
        }
      });
    }

    return this.applyRefreshRevision(resolve, revision);
  }

  /**
   * Run one refresh revision end-to-end (stage, commit, detached records,
   * project). Only invoked when no projection is in flight, so the staging
   * snapshot it reads cannot be raced by another revision.
   */
  private async applyRefreshRevision(
    resolve: ItemPresentationResolver,
    revision: number,
  ): Promise<PresentationRefreshResult> {
    const coordinator = this.coordinator;
    if (!coordinator) return { status: 'stale' };

    const adapter = this.deps.itemAdapter();
    // Canonical identity of a record. Uses the same key derivation as the
    // registry so staging is validated against the identities that will be
    // committed. `getKey` is positional, so we need the record's index in its
    // own snapshot; we look it up by identity from the snapshot we are staging.
    const identityOf = (item: unknown): SelectKey => {
      const key = adapter.getKey(item as never, -1);
      if (key === undefined || key === null || key === '') {
        throw new Error('item has no derivable canonical identity');
      }
      return key;
    };

    // Per-item resolver outcomes keyed by canonical identity so the remap
    // callback (which the coordinator invokes per record) does not re-run the
    // resolver — preventing reentrancy from committing stale staged data.
    const resolutions = new Map<SelectKey, { item: unknown } | { unchanged: true }>();
    const stagedErrors: string[] = [];

    const resolveIdentity = (item: unknown, index: number): void => {
      const key = adapter.getKey(item as never, index);
      if (resolutions.has(key)) return;
      const record: ItemPresentationRecord = {
        key,
        value: adapter.getValue(item as never, index),
        item,
        label: adapter.getLabel(item as never, index),
        disabled: adapter.isDisabled?.(item as never, index) === true,
        groupKey: adapter.getGroupKey?.(item as never, index) ?? null,
      };
      let outcome: ReturnType<ItemPresentationResolver>;
      try {
        outcome = resolve(record);
      } catch (error) {
        stagedErrors.push(`resolver threw for key ${String(key)}: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      if (outcome && typeof outcome === 'object') {
        if ('error' in outcome && typeof outcome.error === 'string') {
          stagedErrors.push(outcome.error || `resolver reported an error for key ${String(key)}`);
          return;
        }
        if ('item' in outcome) {
          resolutions.set(key, { item: outcome.item });
          return;
        }
        if ('unchanged' in outcome && outcome.unchanged === true) {
          resolutions.set(key, { unchanged: true });
          return;
        }
      }
      stagedErrors.push(`resolver returned an unrecognized result for key ${String(key)}`);
    };

    // Stage the resolvers against the CURRENT accepted items (their own
    // identities) before any authoritative mutation.
    const before = coordinator.getSnapshot();
    before.items.forEach((item, index) => resolveIdentity(item, index));
    if (stagedErrors.length > 0) {
      return { status: 'invalid', errors: Object.freeze(stagedErrors) };
    }

    // Stage the (possibly transformed) replacement for a record: run the
    // resolver result against the record's canonical identity and validate that
    // the replacement preserves identity, value-membership, order and disabled
    // semantics. Both the accepted items AND the retained browse snapshot are
    // re-mapped through this same function against their OWN identities, so no
    // snapshot's staged records can leak into another on equal-length grounds.
    const stageReplacement = (item: unknown, index: number): unknown => {
      const key = adapter.getKey(item as never, index);
      const outcome = resolutions.get(key);
      if (!outcome || 'unchanged' in outcome) return undefined;
      // Validate the replacement record before returning it to the coordinator.
      const replacement = outcome.item;
      const replacementIndex = index;
      const nextKey = adapter.getKey(replacement as never, replacementIndex);
      if (nextKey !== key) {
        throw new Error(`replacement changed identity for key ${String(key)}`);
      }
      const nextValue = adapter.getValue(replacement as never, replacementIndex);
      const currentValue = adapter.getValue(item as never, index);
      if (!Object.is(nextValue, currentValue)) {
        throw new Error(`replacement changed value membership for key ${String(key)}`);
      }
      const currentDisabled = adapter.isDisabled?.(item as never, index) === true;
      const nextDisabled = adapter.isDisabled?.(replacement as never, replacementIndex) === true;
      if (nextDisabled !== currentDisabled) {
        throw new Error(`replacement changed disabled-selection semantics for key ${String(key)}`);
      }
      // Group membership must not change (a relabel may not move or merge groups).
      const currentGroup = adapter.getGroupKey?.(item as never, index) ?? null;
      const nextGroup = adapter.getGroupKey?.(replacement as never, replacementIndex) ?? null;
      if (currentGroup !== nextGroup) {
        throw new Error(`replacement changed group membership for key ${String(key)}`);
      }
      return replacement;
    };

    // ---- Detached selected-record validation BEFORE commitment ----
    // Genuinely detached selected records are selected identities absent from
    // the current accepted dataset. Their replacements are resolved and
    // validated HERE, before any authoritative mutation, so:
    //   - a resolver error on a detached record rejects the refresh as
    //     `invalid` with NO mutation (never a misleading `applied`), and
    //   - the already-validated replacements can be applied after the commit
    //     without re-running the resolver (no reentrancy divergence).
    const acceptedKeys = new Set<SelectKey>(before.items.map((item, index) => adapter.getKey(item as never, index)));
    const detachedReplacements = new Map<SelectKey, unknown>();
    let detachedRecords: ReadonlyArray<{ key: SelectKey; item: unknown }>;
    try {
      detachedRecords = this.deps.enumerateDetachedSelectedRecords();
    } catch (error) {
      this.deps.handleError(error as Error);
      detachedRecords = [];
    }
    for (const { key, item } of detachedRecords) {
      if (acceptedKeys.has(key)) continue;
      const record: ItemPresentationRecord = {
        key,
        value: adapter.getValue(item as never, -1),
        item,
        label: adapter.getLabel(item as never, -1),
        disabled: adapter.isDisabled?.(item as never, -1) === true,
        groupKey: adapter.getGroupKey?.(item as never, -1) ?? null,
      };
      let outcome: ReturnType<ItemPresentationResolver>;
      try {
        outcome = resolve(record);
      } catch (error) {
        stagedErrors.push(`resolver threw for detached key ${String(key)}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      if (outcome && typeof outcome === 'object') {
        if ('error' in outcome && typeof outcome.error === 'string') {
          stagedErrors.push(outcome.error || `resolver reported an error for detached key ${String(key)}`);
          continue;
        }
        if ('unchanged' in outcome && outcome.unchanged === true) {
          continue;
        }
        if ('item' in outcome) {
          // Validate identity/value/disabled/group preservation for the
          // detached record exactly as for accepted records.
          const nextKey = adapter.getKey(outcome.item as never, -1);
          if (nextKey !== key) {
            stagedErrors.push(`replacement changed identity for detached key ${String(key)}`);
            continue;
          }
          if (!Object.is(adapter.getValue(outcome.item as never, -1), record.value)) {
            stagedErrors.push(`replacement changed value membership for detached key ${String(key)}`);
            continue;
          }
          if ((adapter.isDisabled?.(outcome.item as never, -1) === true) !== record.disabled) {
            stagedErrors.push(`replacement changed disabled-selection semantics for detached key ${String(key)}`);
            continue;
          }
          if ((adapter.getGroupKey?.(outcome.item as never, -1) ?? null) !== record.groupKey) {
            stagedErrors.push(`replacement changed group membership for detached key ${String(key)}`);
            continue;
          }
          detachedReplacements.set(key, outcome.item);
          continue;
        }
      }
      stagedErrors.push(`resolver returned an unrecognized result for detached key ${String(key)}`);
    }
    // A detached resolver error is a pre-commit failure: no mutation, never
    // reported as applied.
    if (stagedErrors.length > 0) {
      return { status: 'invalid', errors: Object.freeze(stagedErrors) };
    }

    let committed: { committed: boolean; actions: readonly DataCoordinatorAction[] };
    try {
      committed = coordinator.refreshAcceptedItems(stageReplacement, identityOf);
    } catch (error) {
      // A staging validation threw (malformed/incompatible replacement). The
      // coordinator rejects on identity drift without throwing, but a bad
      // adapter result can surface here; report as invalid with no mutation.
      return {
        status: 'invalid',
        errors: Object.freeze([error instanceof Error ? error.message : String(error)]),
      };
    }
    if (!committed.committed) {
      // Identity changed, duplicate identities appeared, or a snapshot could not
      // be staged coherently. No authoritative mutation happened.
      return { status: 'invalid', errors: Object.freeze(['presentation refresh could not be staged coherently']) };
    }
    // A successful refresh invalidates any in-flight request issued under the
    // old presentation epoch. Emit the established cancellation envelope so a
    // completion for that prior request (including one carrying old-locale
    // labels) is `stale` rather than overwriting the refreshed set.
    if (committed.actions.length > 0) this.dispatchAcknowledgedActions(committed.actions);
    // Record the applied revision only after a successful authoritative commit
    // so a failed/rolled-back attempt never advances the monotonic guard.
    this.lastAppliedRevision = revision;
    // Guard against old asynchronous selected-record lookups: a deferred
    // fetchSelectedItems issued before this refresh must not settle afterwards
    // and restore old-locale records.
    try {
      this.deps.invalidateAsyncSelectionLookups();
    } catch (error) {
      this.deps.handleError(error as Error);
    }

    // Apply the pre-validated detached replacements through the single
    // SelectedRecordCache. Resolution + validation already happened BEFORE the
    // commit, so this step only applies known-good items (no resolver re-run)
    // and a failure here cannot produce an `invalid`/misleading result over a
    // committed dataset — it is a presentation best-effort tail.
    try {
      this.deps.refreshDetachedSelectedRecords((key) => detachedReplacements.get(key));
    } catch (error) {
      // Detached application is best-effort presentation; a failure here must
      // not roll back the already-committed accepted dataset.
      this.deps.handleError(error as Error);
    }

    return this.settleRefreshProjection(revision);
  }

  private async settleRefreshProjection(revision: number): Promise<PresentationRefreshResult> {
    const result = await this.projectRefreshAndSettle(revision);
    // After this revision settles, drain the single retained latest pending
    // revision (if any). This guarantees the newest valid revision eventually
    // applies even though it arrived while this projection was in flight.
    await this.drainPendingRefresh();
    return result;
  }

  /**
   * Drain the retained latest pending refresh if one exists and no projection
   * or drain is currently active. If a projection task is still in flight
   * (e.g. an ordinary pagination projection that just settled), wait for it to
   * release before draining so the pending refresh never races an in-flight
   * snapshot. Bounded: at most one retained pending refresh is ever drained.
   *
   * This is called from BOTH the refresh path (`settleRefreshProjection`) and
   * the generic acknowledgement of *any* projection settlement
   * (`finishAcknowledgedProjectionSettlement`), so a refresh queued while a
   * pagination projection was in flight is still guaranteed to settle.
   */
  private schedulePendingRefreshDrain(): void {
    if (this.refreshSettling) return;
    if (!this.pendingRefresh && this.pendingRefreshResolvers.size === 0) return;
    const task = this.projector.waitForProjectionTask();
    if (task) {
      void task.then(() => {
        if (this.refreshSettling) return;
        void this.drainPendingRefresh();
      });
    } else {
      void this.drainPendingRefresh();
    }
  }

  private async projectRefreshAndSettle(revision: number): Promise<PresentationRefreshResult> {
    const coordinator = this.coordinator;
    if (!coordinator) return { status: 'stale' };
    try {
      await this.projector.project(coordinator.getSnapshot(), null, false);
    } catch (error) {
      return {
        status: 'failed',
        phase: 'projection',
        committed: true,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    // A newer revision replaced ours while settling, or we disconnected.
    if (!this.deps.isConnected()) return { status: 'stale' };
    if (this.lastAppliedRevision > revision) return { status: 'stale' };
    if (this.projector.projectionPending) {
      // Projection failed and remained pending for retry recovery: report the
      // honest failure while leaving the coordinator's committed items intact.
      return { status: 'failed', phase: 'projection', committed: true, reason: 'projection pending recovery' };
    }
    return { status: 'applied', revision };
  }

  /**
   * Apply the single retained latest pending refresh (bounded: at most one is
   * kept). Superseded pending revisions were already resolved `stale` at
   * enqueue time. If the request was invalidated by a disconnect or a newer
   * dataset operation (replacement), its resolver is drained `stale`.
   *
   * Loops until no pending refresh remains so a revision that arrives *while an
   * earlier pending revision is being drained* is still applied (bounded to the
   * single retained latest pending at any instant; it never builds a queue).
   * Every enqueued resolver is guaranteed to settle exactly once.
   */
  private async drainPendingRefresh(): Promise<void> {
    if (this.refreshSettling) return;
    this.refreshSettling = true;
    try {
      while (this.pendingRefresh) {
        const pending = this.pendingRefresh;
        this.pendingRefresh = null;
        const pendingRevision = pending.options.revision;
        const resolveResult = this.pendingRefreshResolvers.get(pendingRevision);

        // Only a revision strictly above the last *applied* revision still
        // applies. A replacement (fresh epoch) or disconnect invalidates it.
        if (
          !this.deps.isConnected()
          || !this.coordinator
          || !this.ready
          || pendingRevision <= this.lastAppliedRevision
        ) {
          this.pendingRefreshResolvers.delete(pendingRevision);
          resolveResult?.({ status: 'stale' });
          continue;
        }

        let result: PresentationRefreshResult;
        try {
          result = await this.applyRefreshRevision(pending.resolve, pendingRevision);
        } catch (error) {
          result = {
            status: 'failed',
            phase: 'commit',
            committed: false,
            reason: error instanceof Error ? error.message : String(error),
          };
        }
        this.pendingRefreshResolvers.delete(pendingRevision);
        resolveResult?.(result);
      }
    } finally {
      this.refreshSettling = false;
    }
  }

  /**
   * Invalidate every retained/queued refresh as `stale`. Called on disconnect
   * and on any newer dataset operation (replacement) so a queued refresh can
   * never apply on top of a superseding operation.
   */
  private invalidatePendingRefresh(): void {
    this.pendingRefresh = null;
    if (this.pendingRefreshResolvers.size === 0) return;
    const resolvers = [...this.pendingRefreshResolvers.values()];
    this.pendingRefreshResolvers.clear();
    for (const resolveResult of resolvers) resolveResult({ status: 'stale' });
  }

  // ---- replaceDataSet (SM-144) ----

  /**
   * Atomically replace the accepted dataset for an acknowledged local-page
   * setup, then project it through the existing lifecycle.
   *
   * Selection is intentionally untouched here; the component reconciles
   * selection retention after the new dataset is committed.
   */
  async replaceDataSet(dataset: DatasetReplacement): Promise<DatasetReplacementResult> {
    const coordinator = this.coordinator;
    if (!coordinator || !this.ready) {
      return { status: 'unsupported', reason: 'acknowledged data loading is not active' };
    }
    const dl = this.deps.dataLoadingConfig();
    if (dl.searchMode !== 'local' || dl.paginationMode !== 'page') {
      // Remote/hybrid/cursor replacement is not authorized in this increment.
      return { status: 'unsupported', reason: 'replaceDataSet supports acknowledged local-page pagination only' };
    }
    // Required-field validation before any mutation (A5): `items` must be
    // present. We do not fall back to an empty array — a caller that omitted a
    // required field gets a precise rejection, never a silent empty dataset.
    if (dataset === null || typeof dataset !== 'object' || !('items' in dataset) || !Array.isArray(dataset.items)) {
      return { status: 'invalid', errors: Object.freeze(['items is required and must be an array']) };
    }
    if (this.projector.inFlight || this.refreshSettling) {
      return { status: 'stale' };
    }
    // A replacement is a newer dataset operation: any queued presentation
    // refresh is superseded.
    this.invalidatePendingRefresh();

    const adapter = this.deps.itemAdapter();
    const identify = (item: unknown): SelectKey => {
      const key = adapter.getKey(item as never, -1);
      if (key === undefined || key === null || key === '') {
        throw new Error('item has no derivable canonical identity');
      }
      return key;
    };

    const result = coordinator.replaceAcceptedDataSet(
      {
        items: dataset.items,
        initialPage: dataset.initialPage,
        hasMore: dataset.hasMore,
      },
      identify,
    );
    if (!result.ok) {
      // Invalid or unsupported input performs NO authoritative mutation.
      return { status: 'invalid', errors: result.errors };
    }

    // Emit the established cancellation notification for any request that was
    // in flight across the replacement epoch.
    if (result.actions.length > 0) this.dispatchAcknowledgedActions(result.actions);

    try {
      await this.projector.project(coordinator.getSnapshot(), null, false);
    } catch (error) {
      return {
        status: 'failed',
        phase: 'projection',
        committed: true,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    if (!this.deps.isConnected()) return { status: 'stale' };
    if (this.projector.projectionPending) {
      return { status: 'failed', phase: 'projection', committed: true, reason: 'projection pending recovery' };
    }
    // Verify the coordinator's committed items and the component's projected
    // loaded items agree after replacement — a divergence means the two page
    // projections disagree and the replacement must NOT report applied.
    if (this.acknowledgedSnapshotDiffersFromLoadedItems(coordinator.getSnapshot())) {
      return {
        status: 'failed',
        phase: 'projection',
        committed: true,
        reason: 'component loaded items diverged from the coordinator after replacement',
      };
    }
    return { status: 'applied' };
  }

  // ---- acknowledgedSnapshotDiffersFromLoadedItems ----

  acknowledgedSnapshotDiffersFromLoadedItems(snapshot: DataCoordinatorSnapshot): boolean {
    const loadedItems = this.deps.state().loadedItems;
    return loadedItems.length !== snapshot.items.length
      || loadedItems.some((item, index) => item !== snapshot.items[index]);
  }

  // ---- reconcileAcknowledgedSnapshot ----

  reconcileAcknowledgedSnapshot(snapshot: DataCoordinatorSnapshot): void {
    this.projector.reconcile(snapshot);
  }

  // ---- projectAcknowledgedSnapshot ----

  projectAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
  ): Promise<void> {
    return this.projector.project(snapshot, request, commitPosition);
  }

  // ---- applyAcknowledgedSnapshot ----

  applyAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
    items: unknown[],
    stagedRegistry: ItemRegistry<unknown, SelectKey>,
    groupedItems: GroupedItem[],
  ): Promise<void> {
    return this.projector.apply(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
  }

  // ---- recordAcknowledgedProjectionFailure ----

  recordAcknowledgedProjectionFailure(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    error: unknown,
  ): void {
    this.projector.recordFailure(snapshot, request, error);
  }

  // ---- dispatchDataProjectionNotification ----

  dispatchDataProjectionNotification(detail: DataProjectionEventDetail): void {
    this.projector.dispatchProjectionNotification(detail);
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

    // Any projection settlement (including an ordinary pagination projection)
    // is an opportunity to drain a refresh that was queued while that
    // projection was in flight. This is what guarantees a pending refresh
    // settles even when it did not arrive during another *refresh's* projection.
    this.schedulePendingRefreshDrain();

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
    if (this.pendingLocalClear) {
      this.pendingLocalClear = false;
      this.applyLocalSearchClear();
    }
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
    this.invalidatePendingRefresh();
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
      this.projector.beginAttempt(request, advancesPosition);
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

  /**
   * Local-page acknowledged clear (Issue #191).
   *
   * Synchronizes the coordinator query to `''` through the existing local
   * dispatch path so its generation advances and a cleared query's in-flight
   * completion becomes `stale`. Unlike routing through the component's
   * `_handleSearch('')`, it does NOT open a closed popup and does NOT emit
   * `onSearch` — preserving the established local clear interaction boundaries.
   * While a snapshot projection is pending/settling the clear is deferred and
   * re-applied on settlement via the existing pending-intent drain (no separate
   * state machine).
   */
  handleLocalSearchClear(): void {
    if (!this.coordinator || this.deps.dataLoadingConfig().protocol !== 'acknowledged') return;
    if (this.projectionPending || this.projectionSettling) {
      this.pendingLocalClear = true;
      return;
    }
    this.applyLocalSearchClear();
  }

  private applyLocalSearchClear(): void {
    const state = this.deps.state();
    const previousQuery = state.searchQuery;
    const queryPresenceChanged = Boolean(previousQuery);
    state.searchQuery = '';
    this.deps.setInputValue('');
    this.deps.syncClearControlState();
    if (queryPresenceChanged) this.deps.observeSelectedLabelTooltipTargets();
    this.deps.refreshSelectedLabelTooltipMeasurements();
    this.dispatchLocalSearchQuery('');
    this.deps.renderOptions();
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
      const interruptedProjection = this.projector.waitForProjectionTask();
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
    await this.projector.waitForProjectionTask();
    return result;
  }

  /**
   * Non-awaited completion seam: dispatches the completion (which starts the
   * snapshot projection and leaves it in flight) but does NOT await settlement.
   * Lets a test deterministically queue a refresh while an ordinary
   * (pagination) projection is still in flight.
   */
  acceptForTest(completion: unknown): string {
    return this.completeDataRequest(completion as DataRequestCompletion);
  }

  /** Await any currently in-flight projection task (test seam). */
  waitForProjectionForTest(): Promise<void> {
    return this.projector.waitForProjectionTask() ?? Promise.resolve();
  }

  failNextProjection(stage: 'before-publish' | 'after-publish' = 'before-publish'): void {
    this.projector.failNextProjection(stage);
  }

  retryProjectionForTest(): Promise<void> {
    return this.retryAcknowledgedProjection();
  }
}

