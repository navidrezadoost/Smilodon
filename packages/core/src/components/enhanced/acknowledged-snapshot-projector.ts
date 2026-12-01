/**
 * W1-R6B — Acknowledged Snapshot Projection & Recovery.
 *
 * Single explicit owner of the acknowledged snapshot-projection lifecycle:
 * accepted-snapshot projection, projection attempt identity, pending-projection
 * operations and the running guard, render-cycle settlement, failure and retry
 * handling, supersession detection and disconnect invalidation.
 *
 * This collaborator sequences DOM projection of an already-accepted
 * `DataRequestCoordinator` snapshot. It owns NO request identity, query
 * generation, pagination, cancellation, selection or active identity — those
 * remain the authorities of `DataRequestCoordinator`, the selection engine, the
 * item registry and the render scheduler respectively. It introduces no second
 * request or selection state machine.
 *
 * The host (`AcknowledgedRequestController`) injects every DOM/render/engine
 * effect and supplies an `onProjectionSettled` callback so that deferred
 * search/config intent reconciliation stays owned by the controller (where the
 * request-orchestration intents live).
 */
import type {
  DataCoordinatorSnapshot,
  DataRequest,
} from '../../data-loading/request-coordinator.js';
import type {
  DataProjectionEventDetail,
  ResolvedDataLoadingConfig,
} from '../../data-loading/public-types.js';
import { createItemRegistry, type DuplicateKeyPolicy, type ItemRegistry } from '../../engine/item-registry.js';
import type { ItemAdapter } from '../../engine/item-adapter.js';
import type { SelectKey } from '../../engine/contracts.js';
import type { GroupedItem } from '../../types.js';

export interface AcknowledgedProjectionDiagnostic {
  requestId: string;
  queryGeneration: number;
  message: string;
}

/** Minimal mutable view of the component state the projector writes. */
export interface AcknowledgedProjectionState {
  loadedItems: unknown[];
  groupedItems: GroupedItem[];
  searchQuery: string;
  preserveScrollPosition: boolean;
  lastScrollPosition: number;
  isBusy: boolean;
  isSearching: boolean;
  currentPage: number;
}

/**
 * Effects the projector invokes but does not own. The controller/component
 * supplies every implementation; the projector only decides sequencing.
 */
export interface AcknowledgedSnapshotProjectorDeps {
  // Reads
  state: () => AcknowledgedProjectionState;
  dataLoadingConfig: () => ResolvedDataLoadingConfig;
  itemAdapter: () => ItemAdapter<unknown, SelectKey, unknown>;
  getDuplicateKeyPolicy: () => DuplicateKeyPolicy;
  isConnected: () => boolean;
  isActivelyEditingSearchInput: () => boolean;
  currentRenderCycle: () => number;
  renderPlanFilteredKeys: () => readonly SelectKey[];
  busyPresentationVisible: () => boolean;
  dataProjectionCallback: () => ((detail: DataProjectionEventDetail) => void) | undefined;

  // Writes / effects
  setInputValue: (value: string) => void;
  setScrollTop: (value: number) => void;
  rebuildItemRegistry: (items: unknown[], stagedRegistry: ItemRegistry<unknown, SelectKey>) => void;
  groupItemsByProperty: (items: unknown[]) => GroupedItem[];
  renderOptions: () => void;
  waitForRenderCycle: (cycleId: number) => Promise<boolean>;
  updateInputDisplay: () => void;
  syncListboxAccessibility: () => void;
  syncRenderedOptionAccessibility: () => void;
  syncLegacyActiveAria: () => void;
  syncBusyPresentation: () => void;
  removeBusyBucket: () => void;
  shouldRenderLoadMoreTrigger: () => boolean;
  addLoadMoreTrigger: () => void;
  emit: (name: string, detail: unknown) => void;
  dispatchAcknowledgedEvent: (name: string, detail: unknown) => void;
  handleError: (error: Error) => void;

  // Cross-owner coordination (request-orchestration intents stay with the controller)
  /** Returns the coordinator's latest accepted snapshot (or the fallback if released). */
  latestSnapshot: (fallback: DataCoordinatorSnapshot) => DataCoordinatorSnapshot;
  /** True when loaded items differ from the snapshot's committed items. */
  snapshotDiffersFromLoadedItems: (snapshot: DataCoordinatorSnapshot) => boolean;
  /** True when a deferred search intent is pending (blocks auto input-display update). */
  hasPendingSearchIntent: () => boolean;
  /** Consume the "clear coordinator after projection" request; returns whether to clear. */
  consumeClearAfterProjection: () => boolean;
  /** Invoked once projection settlement completes, to reconcile deferred intents. */
  onProjectionSettled: () => void;
}

/**
 * Owns the acknowledged snapshot-projection + recovery lifecycle.
 */
export class AcknowledgedSnapshotProjector {
  private pending = false;
  private settling = false;
  private running = false;
  private task: Promise<void> | null = null;
  private scrollTop = 0;
  private request: DataRequest | null = null;
  private attempt = 0;
  private commitsPosition = false;
  private diagnostic: AcknowledgedProjectionDiagnostic | null = null;
  private failureStageForTest: 'before-publish' | 'after-publish' | null = null;

  constructor(private readonly deps: AcknowledgedSnapshotProjectorDeps) {}

  // ---- read-only accessors (surfaced through the controller) ----
  get projectionPending(): boolean { return this.pending; }
  get projectionSettling(): boolean { return this.settling; }
  get inFlight(): boolean { return this.pending || this.settling; }

  /** The active projection task, if any (callers may await it). */
  waitForProjectionTask(): Promise<void> | null { return this.task; }

  /** Record the scroll position to restore after the next projection. */
  setScrollTop(value: number): void { this.scrollTop = value; }

  /** Reset attempt identity when a fresh completion is accepted. */
  beginAttempt(request: DataRequest, commitPosition: boolean): void {
    this.request = request;
    this.attempt = 0;
    this.commitsPosition = commitPosition;
  }

  // ---- retry ----
  /**
   * Retry the last failed projection against the coordinator's latest accepted
   * snapshot. The controller owns the coordinator; it is asked for the current
   * snapshot through `latestSnapshot`.
   */
  retry(currentSnapshot: DataCoordinatorSnapshot | null): Promise<void> {
    if (!this.pending || !currentSnapshot) return Promise.resolve();
    return this.project(currentSnapshot, this.request, this.commitsPosition);
  }

  // ---- reconcile ----
  reconcile(snapshot: DataCoordinatorSnapshot): void {
    if (!this.deps.snapshotDiffersFromLoadedItems(snapshot)) return;
    const activeTask = this.task;
    if (this.running && activeTask) {
      // Deferred config is reconciled from inside the current projection's
      // settlement callback. Wait until that task releases its running guard,
      // then project the coordinator's latest accepted snapshot.
      void activeTask.then(() => {
        if (!this.deps.isConnected()) return;
        const latestSnapshot = this.deps.latestSnapshot(snapshot);
        if (this.deps.snapshotDiffersFromLoadedItems(latestSnapshot)) {
          void this.project(latestSnapshot, null, false);
        } else {
          // No further projection is needed; let the controller finish intents.
          this.settleWithoutProjection();
        }
      });
      return;
    }
    void this.project(snapshot, null, false);
  }

  // ---- project ----
  project(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
  ): Promise<void> {
    if (this.running) {
      return this.task ?? Promise.resolve();
    }

    this.request = request ?? this.request;
    this.attempt += 1;
    this.pending = true;
    const items = Array.from(snapshot.items);
    let stagedRegistry: ItemRegistry<unknown, SelectKey>;
    let groupedItems: GroupedItem[];
    try {
      stagedRegistry = createItemRegistry(items, this.deps.itemAdapter(), {
        duplicateKeyPolicy: this.deps.getDuplicateKeyPolicy(),
      });
      groupedItems = this.deps.groupItemsByProperty(items);
      if (this.failureStageForTest === 'before-publish') {
        this.failureStageForTest = null;
        throw new Error('Injected acknowledged projection failure before publication');
      }
    } catch (error) {
      this.deps.syncListboxAccessibility();
      this.recordFailure(snapshot, request, error);
      return Promise.resolve();
    }

    this.running = true;
    const task = this.apply(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
    const trackedTask = task.finally(() => {
      if (this.task === trackedTask) {
        this.running = false;
        this.task = null;
      }
    });
    this.task = trackedTask;
    return trackedTask;
  }

  // ---- apply ----
  async apply(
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
      this.deps.state().lastScrollPosition = this.scrollTop;
      this.deps.state().preserveScrollPosition = request?.kind === 'loadMore';
      published = true;

      if (this.failureStageForTest === 'after-publish') {
        this.failureStageForTest = null;
        throw new Error('Injected acknowledged projection failure after publication');
      }

      const dl = this.deps.dataLoadingConfig();
      if (
        !this.deps.state().searchQuery
        && !this.deps.hasPendingSearchIntent()
        && !this.deps.isActivelyEditingSearchInput()
        && !(
          dl.protocol === 'acknowledged'
          && (dl.searchMode === 'remote' || dl.searchMode === 'hybrid')
          && dl.minSearchCharacters > 0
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
      this.deps.setScrollTop(this.scrollTop);
      this.deps.syncListboxAccessibility();
      this.deps.syncRenderedOptionAccessibility();
      this.deps.syncLegacyActiveAria();
      this.deps.state().preserveScrollPosition = false;
      this.pending = false;
      this.diagnostic = null;
      this.settling = true;
      try {
        this.dispatchProjectionNotification({
          requestId: this.request?.requestId ?? request?.requestId ?? 'unknown',
          queryGeneration: this.request?.queryGeneration ?? snapshot.queryGeneration,
          attempt: this.attempt,
          status: 'complete',
        });
      } finally {
        this.settling = false;
      }
      if (this.deps.consumeClearAfterProjection()) {
        this.request = null;
      } else {
        this.request = null;
      }
      this.deps.onProjectionSettled();
    } catch (error) {
      if (published) {
        if (this.deps.isConnected()) this.deps.state().isBusy = true;
        this.deps.state().isSearching = false;
        this.deps.syncListboxAccessibility();
      }
      this.pending = true;
      this.recordFailure(snapshot, request, error);
    }
  }

  // ---- recordFailure ----
  recordFailure(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    error: unknown,
  ): void {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostic = {
      requestId: this.request?.requestId ?? request?.requestId ?? 'unknown',
      queryGeneration: this.request?.queryGeneration ?? snapshot.queryGeneration,
      message,
    };
    this.diagnostic = diagnostic;
    this.deps.emit('diagnostic', {
      timestamp: Date.now(),
      source: 'event',
      name: 'acknowledgedProjectionFailed',
      detail: diagnostic,
    });
    if (diagnostic.requestId !== 'unknown') {
      this.dispatchProjectionNotification({
        requestId: diagnostic.requestId,
        queryGeneration: diagnostic.queryGeneration,
        attempt: this.attempt,
        status: 'failed',
        error: { message },
      });
    }
  }

  // ---- dispatchProjectionNotification ----
  dispatchProjectionNotification(detail: DataProjectionEventDetail): void {
    this.deps.dispatchAcknowledgedEvent('dataProjection', detail);
    try {
      this.deps.dataProjectionCallback()?.(detail);
    } catch (error) {
      this.deps.handleError(error as Error);
    }
  }

  // ---- test seams ----
  failNextProjection(stage: 'before-publish' | 'after-publish' = 'before-publish'): void {
    this.failureStageForTest = stage;
  }

  /** Release attempt identity (supersession invalidation). Not called on plain
   *  disconnect: a failed projection's attempt identity must survive a reconnect
   *  so the recovery path can re-project it under the same request identity. */
  invalidate(): void {
    this.request = null;
  }

  private settleWithoutProjection(): void {
    this.settling = true;
    try {
      this.deps.onProjectionSettled();
    } finally {
      this.settling = false;
    }
  }
}
