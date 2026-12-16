/**
 * Enhanced Select Component
 * Implements all advanced features: infinite scroll, load more, busy state, 
 * server-side selection, and full customization
 * 
 * Redesigned with formal elegance, refined microinteractions, and polished UX
 */

import type {
  CallbackConfig,
  GlobalSelectConfig,
  ScrollToSelectedConfig,
  SelectedOptionsConfig,
} from '../config/global-config.js';
import { selectConfig } from '../config/global-config.js';
import { validateScrollToSelectedConfig, validateSelectedOptionsConfig } from '../config/public-config.js';
import { validateDataLoadingConfig } from '../data-loading/public-config.js';
import type {
  DataLoadingConfigErrorDetail,
  DataLoadingStateSnapshot,
  DataProjectionEventDetail,
  DataRequestCancelNotification,
  DataRequestCompletion,
  DataRequestCompletionResult,
  EnhancedSelectAcknowledgedSurface,
  ResolvedDataLoadingConfig,
  SelectInstanceConfig,
} from '../data-loading/public-types.js';

import type {
  SelectEventName,
  SelectEventsDetailMap,
  GroupedItem,
  RendererHelpers,
  ClassMap,
  SelectCapabilitiesReport,
  LimitationState,
  LimitationPolicyMap,
  KnownLimitationId,
  TrackingSnapshot,
  TrackingEntry,
  EmptyStateContext,
  ChangeEventProvenance,
  ChangeEventDetail,
  SetSelectedValuesOptions,
} from '../types.js';
import type { OptionRenderer as OptionRendererFn } from '../renderers/contracts.js';
import type { CloseReason, SelectKey } from '../engine/contracts.js';
import { createDefaultItemAdapter, type ItemAdapter } from '../engine/item-adapter.js';
import { createItemRegistry, type DuplicateKeyPolicy, type ItemRecord, type ItemRegistry } from '../engine/item-registry.js';
import type { SelectionReason, ActiveReason } from '../engine/selection-policy.js';
import type { SelectEvent } from '../engine/select-events.js';
import { computeWindowKeys, type VirtualizationScope } from '../engine/virtualization.js';
import { computeAccessibilityEffects, deriveAccessibilityState } from '../engine/accessibility.js';
import { applyAccessibilityEffects } from '../platform/web/accessibility-effects.js';
import { SelectEngineBridge } from '../platform/web/select-engine-bridge.js';
import { DefaultSelectEffectRunner } from '../platform/web/select-effect-runner.js';
import { PopupPresentation } from '../platform/web/popup-presentation.js';
import {
  SelectedRecordCache,
  assertActiveProjection as assertActiveProjectionFn,
  assertSelectionProjection as assertSelectionProjectionFn,
  buildRetainedRecord,
  projectActive,
  projectedActiveKeySnapshot as projectedActiveKeySnapshotFn,
  projectedSelectedKeysSnapshot as projectedSelectedKeysSnapshotFn,
  resolveSelectedEntries,
  type LegacySelectedEntry,
} from './enhanced/selection-compatibility.js';
import { SelectOption } from './select-option.js';
import { DEFAULT_ENHANCED_SELECT_STYLES } from './enhanced/default-styles.js';
import {
  GlobalStyleMirroring,
  MIRRORED_STYLES_SCOPE_CLASS,
  MIRRORED_STYLESHEET_CACHE_LIMIT,
  type MirroredStylesheetCacheEntry,
} from './enhanced/global-style-mirroring.js';
import { resolveKeyboardIntent } from './enhanced/keyboard-intents.js';
import { arrayIncludesValue } from '../utils/value-equality.js';
import {
  createVisualNavigationModel,
  resolveVisualBoundary,
  resolveVisualMovement,
  resolveVisualRange,
  type VisualNavigationModel,
} from '../utils/visual-navigation.js';
import { GuardedVirtualizationController } from './enhanced/guarded-virtualization.js';
import { resolveSelectedTargetKey } from '../utils/selected-target-resolver.js';
import {
  buildGroupedSource,
  buildLegacyRenderPlan,
  buildVirtualRenderPlan,
  type RenderPlan,
} from './enhanced/render-planning.js';
import { RenderScheduler } from './enhanced/render-scheduler.js';
import { buildGroupHeader } from './enhanced/dom-realizer.js';
import {
  type DataCoordinatorAction,
  type DataCoordinatorConfig,
  type DataCoordinatorSnapshot,
  type DataRequest,
} from '../data-loading/request-coordinator.js';
import type {
  DatasetReplacement,
  DatasetReplacementResult,
  ItemPresentationResolver,
  PresentationRefreshOptions,
  PresentationRefreshResult,
} from '../data-loading/presentation-refresh.js';
import {
  AcknowledgedRequestController,
  type AcknowledgedRequestDeps,
} from './enhanced/acknowledged-request-controller.js';
import {
  SelectedValueResolver,
  type ResolveEffects,
} from './enhanced/selected-value-resolver.js';
import {
  CustomOptionRealizer,
  type CustomOptionMeta,
} from './enhanced/custom-option-realizer.js';
import { OptionRealizer } from './enhanced/option-realizer.js';
import { ConnectionLifecycleCoordinator } from './enhanced/connection-lifecycle.js';
import { InteractiveEventBinding, type EventBinding } from './enhanced/interactive-event-binding.js';
import { ConfigurationLifecycleCoordinator } from './enhanced/configuration-lifecycle.js';
import {
  buildStructure,
  assembleStructure,
  type StructuralRefs,
} from './enhanced/component-structure.js';
// W1-R10B: chip/badge presentation DOM realization and chip exit-animation
// resource lifetime live in a dedicated presenter. It owns no selection
// identity or state authority; the projected entries and every cross-cutting
// effect (label/class/remove/icon/label-key registration) are injected.
import { ChipPresenter } from './enhanced/selected-presentation.js';
// W1-R10C: popup geometry coordination (dropdown bottom/top placement resolution
// + stacking-context ancestor lift/restore) lives in a dedicated coordinator.
// It owns no popup state authority (engine/state, R4B display, virtualization)
// and mutates only data-placement + lifted ancestors' inline styles.
import { PopupGeometryCoordinator } from './enhanced/popup-geometry.js';
import { OpenSelectedScrollController } from './enhanced/open-selected-scroll.js';
import { BusyPresentationOwner } from './enhanced/busy-presentation.js';
import { NavigationExecutor } from './enhanced/navigation-executor.js';

type InlineStyleSnapshot = {
  value: string;
  priority: string;
};

type DropdownInlineStyleOwnership = {
  appliedValue: string;
  appliedPriority: string;
  previousValue: string;
  previousPriority: string;
  relatedBorderParts?: Map<string, {
    applied: InlineStyleSnapshot;
    previous: InlineStyleSnapshot;
  }>;
};

const DROPDOWN_BORDER_LONGHANDS = [
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat',
];

interface PageCache {
  [page: number]: unknown[];
}

interface SelectState {
  readonly isOpen: boolean;
  isBusy: boolean;
  isSearching: boolean;
  currentPage: number;
  totalPages: number;
  /** Compatibility projection of engine selectedKeys for rendering and legacy APIs. */
  selectedIndices: Set<number>;
  /** Registered selected records projected from engine selectedKeys. */
  selectedItems: Map<number, unknown>;
  /** Compatibility projection of engine activeKey through the current item registry. */
  activeIndex: number;
  searchQuery: string;
  loadedItems: unknown[];
  groupedItems: GroupedItem[];
  preserveScrollPosition: boolean;
  lastScrollPosition: number;
  lastNotifiedQuery: string | null;
  lastNotifiedResultCount: number;
  isExpanded: boolean;
}

type SelectedLabelTooltipContent = {
  kind: 'selected-label' | 'search-query';
  text: string;
};

// W1-R5A: the render plan is owned by the deterministic render-planning module;
// the component keeps this alias so existing internal references are unchanged.
type EnhancedSelectRenderPlan = RenderPlan;

interface OptionsViewportAnchor {
  key: SelectKey | null;
  /** Option top relative to the options viewport's top edge. */
  offset: number;
  scrollTop: number;
  order: readonly SelectKey[];
}

const LEGACY_DATA_LOADING_CONFIG: ResolvedDataLoadingConfig = {
  protocol: 'legacy',
  searchMode: 'local',
  paginationMode: 'page',
  firstPage: 1,
  minSearchCharacters: 0,
};

const DATA_LOADING_CONFIG_FIELDS = [
  'protocol', 'searchMode', 'paginationMode', 'firstPage', 'fetchLimit', 'minSearchCharacters',
] as const;
const INVALID_OBJECT_VALUE = Object.freeze({ kind: 'object' });
const INVALID_ARRAY_VALUE = Object.freeze({ kind: 'array' });
const INVALID_FUNCTION_VALUE = Object.freeze({ kind: 'function' });

interface InvalidDataLoadingCandidateSignature {
  readonly rootKind: string;
  readonly rootValue: unknown;
  readonly fieldValues: readonly unknown[];
  readonly issues: readonly (readonly [string, string, string])[];
}

function invalidConfigValueSignature(value: unknown): unknown {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
  if (typeof value === 'function') return INVALID_FUNCTION_VALUE;
  return Array.isArray(value) ? INVALID_ARRAY_VALUE : INVALID_OBJECT_VALUE;
}

function createInvalidDataLoadingCandidateSignature(
  candidate: unknown,
  issues: readonly DataLoadingConfigErrorDetail['issues'][number][],
): InvalidDataLoadingCandidateSignature {
  const candidatePrototype = candidate !== null && typeof candidate === 'object'
    ? Object.getPrototypeOf(candidate)
    : undefined;
  const isRecord = candidate !== null
    && typeof candidate === 'object'
    && !Array.isArray(candidate)
    && (candidatePrototype === Object.prototype || candidatePrototype === null);
  const recordCandidate = isRecord ? candidate as Record<string, unknown> : undefined;
  const rootKind = isRecord
    ? 'record'
    : candidate === null
      ? 'null'
      : Array.isArray(candidate)
        ? 'array'
        : typeof candidate;

  return {
    rootKind,
    rootValue: candidate === null || typeof candidate !== 'object' ? candidate : undefined,
    // Compare at most five supported field values. Unknown fields are represented by their
    // validation issues below; their values are invalid regardless of shape. Signature work is
    // therefore independent of nested-value depth (and linear only in the already-built issue list).
    fieldValues: recordCandidate
      ? DATA_LOADING_CONFIG_FIELDS.map((field) => invalidConfigValueSignature(recordCandidate[field]))
      : [],
    issues: issues.map(({ path, code, message }) => [path, code, message] as const),
  };
}

function invalidDataLoadingSignaturesEqual(
  left: InvalidDataLoadingCandidateSignature,
  right: InvalidDataLoadingCandidateSignature,
): boolean {
  if (left.rootKind !== right.rootKind || !Object.is(left.rootValue, right.rootValue)) return false;
  if (left.fieldValues.length !== right.fieldValues.length || left.issues.length !== right.issues.length) return false;
  for (let index = 0; index < left.fieldValues.length; index += 1) {
    if (!Object.is(left.fieldValues[index], right.fieldValues[index])) return false;
  }
  for (let index = 0; index < left.issues.length; index += 1) {
    const leftIssue = left.issues[index];
    const rightIssue = right.issues[index];
    if (leftIssue[0] !== rightIssue[0] || leftIssue[1] !== rightIssue[1] || leftIssue[2] !== rightIssue[2]) {
      return false;
    }
  }
  return true;
}

/**
 * #142: the single active horizontal range-reduction scroll correction.
 *
 * When removing chips shrinks the chip viewport's scrollable width below the
 * current `scrollLeft`, the browser would clamp the offset abruptly in one
 * frame. The component schedules a correction *before* that clamp is visible:
 * it records the desired (still-valid, pre-removal) offset and, once the
 * footer/layout has settled, animates toward the nearest valid offset. All
 * resources (rAF, ResizeObserver, timers) are torn down on completion, on a
 * newer manual scroll intent, on disconnect, or on config/mode change.
 */
interface ChipRemovalScroll {
  /** Offset captured before removal, restored during the transition. */
  origin: number;
  /** The single scheduled rAF (guarded), or null once flushed. */
  frame: number | null;
  /** Observes the scroll host while the layout settles after removal. */
  resizeObserver: ResizeObserver | null;
  /** Lifecycle timer id for the next tween tick (cleared on release). */
  tweenTimer: number | null;
  /** The offset the component last wrote (tween/instant); a `scroll` event that
   * lands elsewhere is treated as genuine user intent. */
  expectedOffset: number;
  /** True once the tween has started; further flushes are no-ops until it ends. */
  animating: boolean;
  /** Temporary noninteractive spacer reserving the removed chips' width so the
   * scroll range does not shrink mid-animation (released on completion). */
  reservation: HTMLElement | null;
  /** Total reserved width (chips + flex gaps) that the reservation element
   * occupies; subtracted from the scroll width to compute the post-removal max. */
  reservedWidth: number;
}

/**
 * #142: geometry captured *before* the chip DOM is re-rendered for a removal,
 * used to decide whether the scroll range will shrink below the current
 * offset (and therefore whether a correction is needed), and to compute the
 * nearest still-valid offset.
 */
interface RemovalScrollCapture {
  /** Offset before the removal (the value the restoration step re-applies). */
  origin: number;
  /** Scrollable width before the removal. */
  preScrollWidth: number;
  /** Client width of the scroll host. */
  clientWidth: number;
  /** Visible content width after removal = preScrollWidth - sum(removed chip widths). */
  postScrollWidth: number;
  /** True when the range is about to shrink below the current offset. */
  willDeficit: boolean;
  /** Number of active chips before removal (for the empty -> 0 prune). */
  preActiveCount: number;
}

export class EnhancedSelect extends HTMLElement implements EnhancedSelectAcknowledgedSurface {
  static get observedAttributes(): string[] {
    return ['aria-label', 'aria-description', 'aria-busy', 'style', 'class', 'dir'];
  }

  /** live set of all connected instances; used to auto-close siblings */
  private static _instances: Set<EnhancedSelect> = new Set();
  // W1-R2: scope class + cache limit + shared text cache are defined by the
  // mirroring subsystem module. They remain reachable here for the established
  // internal observability contract (perf/lifecycle probes) and for
  // _createOptionsContainer's scope-class application.
  private static readonly _MIRRORED_STYLES_SCOPE_CLASS = MIRRORED_STYLES_SCOPE_CLASS;
  private static readonly _MIRRORED_STYLESHEET_CACHE_LIMIT = MIRRORED_STYLESHEET_CACHE_LIMIT;
  private static readonly _mirroredStylesheetTextCache = new Map<string, MirroredStylesheetCacheEntry>();

  private _config: GlobalSelectConfig;
  private _dataLoadingConfig: ResolvedDataLoadingConfig = { ...LEGACY_DATA_LOADING_CONFIG };
  private _dataLoadingConfigErrorCallback?: (detail: DataLoadingConfigErrorDetail) => void;
  private _dataRequestCancelCallback?: (detail: DataRequestCancelNotification) => void;
  private _dataProjectionCallback?: (detail: DataProjectionEventDetail) => void;
  private _hasLastInvalidDataLoadingCandidate = false;
  private _lastInvalidDataLoadingCandidate?: InvalidDataLoadingCandidateSignature;
  private _shadow: ShadowRoot;
  // W1-R10A: the typed structural reference contract (single authoritative set
  // of structural element refs; populated from the structure builder).
  private _structure!: StructuralRefs;
  private _container: HTMLElement;
  private _inputContainer: HTMLElement;
  private _inputContent: HTMLElement;
  private _input: HTMLInputElement;
  private _selectedLabelTooltip: HTMLDivElement;
  private _selectedLabelTooltipTextMeasure: HTMLSpanElement;
  // W1-R12A: the selected-label tooltip state machine (triggers, pointer/focus
  // tracking, dismissal, hide timer, measure frame, resize observation) is
  // owned by the ChipPresenter (selected-presentation.ts). The DOM element refs
  // above remain here (structure owner R10A) and are supplied to the presenter
  // via accessors. No tooltip state fields remain on the component.
  private _selectedLabelKeys = new WeakMap<HTMLElement, SelectKey>();
  private _dropdown: HTMLElement;
  private _dropdownConfigInlineStyles = new Map<string, DropdownInlineStyleOwnership>();
  private _optionsContainer: HTMLElement;
  private _loadMoreTrigger?: HTMLElement;
  private _acknowledgedSentinel?: HTMLDivElement;
  private _busyBucket?: HTMLElement;
  private _managedLoaderClasses = new Set<string>();
  private _busyBucketContentObserver?: MutationObserver;
  // W1-R12C: the deferred min-display-time visible busy presentation state
  // machine is owned by the instance below (derived effect of logical busy +
  // config). Render-owned buckets/observers stay in the component.
  private readonly _busyPresentation = new BusyPresentationOwner({
    isBusy: () => this._state.isBusy,
    isEnabled: () => this._config.busyBucket.enabled,
    minimumDisplayTime: () => Number(this._config.busyBucket.minDisplayTime ?? 0),
    now: () => Date.now(),
    scheduleTimeout: (cb, delay) => this._setLifecycleTimeout(cb, delay),
    clearTimeout: (id) => {
      window.clearTimeout(id);
      this._lifecycleTimers.delete(id);
    },
    requestRender: () => this._renderOptions(),
    onHideCompleted: () => {
      this._busyBucket = undefined;
      this._clearBusyBucketContentObserver();
    },
    onCancel: () => {
      this._clearBusyBucketContentObserver();
      this._busyBucket = undefined;
      this._optionsContainer?.querySelector('.busy-bucket')?.remove();
    },
  });
  private _liveRegion?: HTMLElement;
  private _errorDescription?: HTMLElement;
  private _state: SelectState;
  private _engine: SelectEngineBridge = new SelectEngineBridge();
  private _virtualizationScope: VirtualizationScope<SelectKey> = {
    dataKeys: [],
    filteredKeys: [],
    registeredKeys: [],
    windowKeys: [],
    mountedKeys: [],
    selectedKeys: new Set(),
    activeKey: null,
  };
  private _renderPlan: EnhancedSelectRenderPlan = {
    mode: 'legacy-full',
    filteredIndices: [],
    filteredKeys: [],
    intendedRenderKeys: [],
    displayIndexByKey: new Map(),
    sourceIndexByKey: new Map(),
    filteredIndexByKey: new Map(),
    groupedPresentation: [],
  };
  // SM-202 B1: the exact semantic snapshot the currently-realized option DOM was
  // built from. A render whose semantic inputs are identical to this snapshot
  // (e.g. closing and reopening an unchanged list) reuses the realized rows
  // instead of tearing them down and rebuilding. Any difference — including an
  // uncaptured/dirty state — forces the existing full rebuild path.
  private _realizedOptionStateKey: string | null = null;
  // Presentation policy and membership are snapshotted when the dropdown opens
  // so selection/config updates cannot reorder an active list.
  private _selectedOptionsSelectionAtOpen: ReadonlySet<SelectKey> | null = null;
  private _selectedOptionsConfigAtOpen: SelectedOptionsConfig = {
    placement: 'original',
    groupedPlacement: 'within-group',
  };
  private _scrollToSelectedConfigAtOpen: ScrollToSelectedConfig = {
    enabled: true,
    multiSelectTarget: 'first',
    onOpen: 'reveal',
    behavior: 'smooth',
    block: 'nearest',
  };
  private _closedOptionsViewportAnchor: OptionsViewportAnchor | null = null;
  private _openOptionsViewportAnchor: OptionsViewportAnchor | null = null;
  private _emptyStateContext: EmptyStateContext | null = null;
  // Guarded virtualization is private and disabled by default. The public/
  // default renderer stays on its legacy full path; this controller is only
  // used through a private test activation seam. One explicit lifecycle owner
  // (instance, scroll listener, ResizeObserver, generations, RAF, spacers,
  // cleanup) — see GuardedVirtualizationController.
  private _guarded = new GuardedVirtualizationController({
    getOptionsContainer: () => this._optionsContainer,
    getFilteredKeys: () => this._renderPlan.filteredKeys,
    getFilteredIndex: (key) => this._renderPlan.filteredIndexByKey.get(key),
    getIndexToKey: () => this._itemRegistry.indexToKey,
    getEstimatedItemHeight: () => this._config.estimatedItemHeight,
    requestFrame: (callback) => this._requestLifecycleFrame(callback),
    cancelFrame: (id) => {
      cancelAnimationFrame(id);
      this._lifecycleRafs.delete(id);
    },
    onRequestRender: () => this._renderOptions(),
    onGuardedScroll: () => this._scheduleGuardedVirtualWindowUpdate(),
  });

  // Compatibility accessors for the established private lifecycle test contract.
  // State is single-owned by `_guarded`; these expose it under the historical
  // private field names without duplicating storage.
  private get _guardedVirtualizer(): ReturnType<GuardedVirtualizationController['ensureVirtualizer']> | null {
    return this._guarded.virtualizerInstance;
  }
  private set _guardedVirtualizer(value: ReturnType<GuardedVirtualizationController['ensureVirtualizer']> | null) {
    this._guarded.setVirtualizerForTest(value);
  }
  private get _guardedVirtualWindow(): { startIndex: number; endIndex: number } | null {
    return this._guarded.currentWindow;
  }
  private get _guardedVirtualWindowRafId(): number | null {
    return this._guarded.currentWindowRafId;
  }
  private get _guardedOptionResizeObserver(): ResizeObserver | null {
    return this._guarded.currentOptionResizeObserver;
  }
  private get _guardedScrollListenerAttached(): boolean {
    return this._guarded.isScrollListenerAttached;
  }
  private _effectRunner = new DefaultSelectEffectRunner();
  private _itemAdapter: ItemAdapter<unknown, SelectKey> = this._createEngineItemAdapter();
  private _itemRegistry: ItemRegistry<unknown, SelectKey> = createItemRegistry([], this._itemAdapter);
  // Engine selectedKeys owns identity. The registry resolves current records;
  // SelectedRecordCache (single owner) keeps the last known record available
  // while a selected key is detached. Owned here, logic in selection-compatibility.
  private _selectedRecordCache = new SelectedRecordCache();
  private _registryItemsRef: unknown[] = [];
  private _pageCache: PageCache = {};
  // W1-R6A: acknowledged request orchestration lives in a dedicated controller.
  // The DataRequestCoordinator remains the authority for identity/generations/
  // pagination/cancellation; the controller sequences its actions and owns the
  // deferred/coalesced intent lifecycle. The public protocol stays opt-in.
  private _hasEverConnected = false;
  private _acknowledged = new AcknowledgedRequestController({
    state: () => this._acknowledgedStateView(),
    config: () => this._config,
    dataLoadingConfig: () => this._dataLoadingConfig,
    createCoordinatorConfig: () => this._createCoordinatorConfig(),
    itemAdapter: () => this._itemAdapter,
    isConnected: () => this.isConnected,
    hasEverConnected: () => this._hasEverConnected,
    isOpen: () => this._state.isOpen,
    isActivelyEditingSearchInput: () => this._isActivelyEditingSearchInput(),
    currentRenderCycle: () => this._renderScheduler.current,
    renderPlanFilteredKeys: () => this._renderPlan.filteredKeys,
    getScrollTop: () => this._optionsContainer.scrollTop,
    busyPresentationVisible: () => this._busyPresentation.visible,
    dataRequestCancelCallback: () => this._dataRequestCancelCallback,
    dataProjectionCallback: () => this._dataProjectionCallback,
    dataLoadingConfigErrorCallback: () => this._dataLoadingConfigErrorCallback,
    setInputValue: (value) => { this._input.value = value; },
    setScrollTop: (value) => { this._optionsContainer.scrollTop = value; },
    rebuildItemRegistry: (items, staged) => this._rebuildItemRegistry(items, staged),
    groupItemsByProperty: (items) => this._groupItemsByProperty(items),
    getDuplicateKeyPolicy: () => this._getDuplicateKeyPolicy(),
    initializeObservers: () => this._initializeObservers(),
    renderOptions: () => this._renderOptions(),
    waitForRenderCycle: (cycleId) => this._waitForRenderCycle(cycleId),
    updateInputDisplay: () => this._updateInputDisplay(),
    syncClearControlState: () => this._syncClearControlState(),
    syncListboxAccessibility: () => this._syncListboxAccessibility(),
    syncRenderedOptionAccessibility: () => this._syncRenderedOptionAccessibility(),
    syncLegacyActiveAria: () => this._syncLegacyActiveAria(),
    syncBusyPresentation: () => this._busyPresentation.sync(),
    beginBusyPresentation: () => this._busyPresentation.begin(),
    cancelBusyPresentation: () => this._busyPresentation.cancel(),
    shouldRenderLoadMoreTrigger: () => this._shouldRenderLoadMoreTrigger(),
    addLoadMoreTrigger: () => this._addLoadMoreTrigger(),
    removeBusyBucket: () => { this._optionsContainer.querySelector('.busy-bucket')?.remove(); },
    observeSelectedLabelTooltipTargets: () => this._chipPresenter.observeTargets(),
    refreshSelectedLabelTooltipMeasurements: () => this._chipPresenter.refreshMeasurements(),
    refreshDetachedSelectedRecords: (relabel) => this._refreshDetachedSelectedRecords(relabel),
    enumerateDetachedSelectedRecords: () => this._enumerateDetachedSelectedRecords(),
    invalidateAsyncSelectionLookups: () => { this._asyncGeneration += 1; },
    handleSearch: (query) => this._handleSearch(query),
    handleOpen: () => this._handleOpen(),
    handleError: (error) => this._handleError(error),
    emit: (name, detail) => this._emit(name as SelectEventName, detail as Record<string, unknown>),
    track: (type, name, detail) => this._track(type as never, name, detail),
    dispatchEvent: (name, detail) => {
      this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    },
  } satisfies AcknowledgedRequestDeps);
  // Compatibility accessors: the historical private members remain reachable
  // at the same member path for the render pipeline and the test harness.
  private get _dataRequestCoordinator() { return this._acknowledged.dataRequestCoordinator; }
  private get _acknowledgedReady() { return this._acknowledged.acknowledgedReady; }
  private get _acknowledgedProjectionPending() { return this._acknowledged.acknowledgedProjectionPending; }
  private get _acknowledgedProjectionSettling() { return this._acknowledged.hasInFlightProjection() && !this._acknowledged.acknowledgedProjectionPending; }
  private get _acknowledgedStartTask() { return this._acknowledged.acknowledgedStartTask; }
  private get _acknowledgedSearchMode() { return this._acknowledged.acknowledgedSearchMode; }
  private get _acknowledgedPendingSearchQuery() { return this._acknowledged.acknowledgedPendingSearchQuery; }
  private set _acknowledgedPendingSearchQuery(value: string | null) { this._acknowledged.acknowledgedPendingSearchQuery = value; }

  /** Live coordination view; the controller writes these fields directly. */
  private _acknowledgedStateView(): import('./enhanced/acknowledged-request-controller.js').AcknowledgedCoordinationState {
    return this._state;
  }
  // W1-R6C: asynchronous selected-value resolution lives in a dedicated
  // resolver. It sequences lookup/stale/error/disconnect/retention ordering;
  // the component remains the selection authority (engine + SelectedRecordCache)
  // and owns the shared `_asyncGeneration` counter, exposed here as accessors.
  private readonly _selectedResolver = new SelectedValueResolver({
    nextGeneration: () => ++this._asyncGeneration,
    currentGeneration: () => this._asyncGeneration,
    isConnected: () => this.isConnected,
    fetchSelectedItems: (values) => this._config.serverSide.fetchSelectedItems!(values as unknown[]),
    buildRegistryAndReplace: (items, context) => this._buildSelectedRegistryAndReplace(items, context),
    setBusy: (busy) => this._setBusy(busy),
    renderOptions: () => this._renderOptions(),
    updateInputDisplay: () => this._updateInputDisplay(),
    emitChange: () => this._emitChange(),
    stageChangeProvenance: (provenance) => this._stageChangeProvenance(provenance),
    scrollToSelected: () => this._scrollToSelected(),
    handleError: (error) => this._handleError(error),
  });
  private _resizeObserver?: ResizeObserver;
  private _intersectionObserver?: IntersectionObserver;
  private _busyTimeout?: number;
  private _searchTimeout?: number;
  private _typeBuffer = '';
  private _typeTimeout?: number;
  private _uniqueId: string;
  private _hasError = false;
  private _errorMessage = '';
  private _boundArrowClick: ((e: Event) => void) | null = null;
  private _arrowContainer?: HTMLElement;
  private _arrowPositionAncestorObserver: MutationObserver | null = null;
  private _clearControl?: HTMLButtonElement;
  private _clearControlIcon?: HTMLElement;
  private _pendingFirstRenderMark = false;
  private _pendingSearchRenderMark = false;
  private _rangeAnchorKey: SelectKey | null = null;
  /** Chip identity is tracked independently of dropdown option positions. */
  private _lastRenderedChipKeys: Set<SelectKey> | null = null;
  // R10B: chip presentation nodes and exit-animation resources are owned by
  // the ChipPresenter (constructed below). The component no longer keeps a
  // parallel element/exit-state map.
  private _latestChipScrollGeneration = 0;
  private _latestChipScrollFrame: number | null = null;
  // #142: the single active horizontal range-reduction scroll correction (at
  // most one per component). Component-owned because it reads host geometry and
  // writes the viewport scroll offset; it never touches chip DOM/selection.
  private _chipRemovalScroll: ChipRemovalScroll | null = null;
  // #142: the pending prediction captured before render, consumed at detach.
  private _pendingRemovalCapture: RemovalScrollCapture | null = null;
  // #142: set by a genuine user scroll gesture (not by our own scroll writes or
  // the browser's native clamp). A newer manual intent supersedes a pending
  // smooth correction.
  private _chipRemovalScrollUserInteracting = false;
  private _optionRenderer?: OptionRendererFn;
  private _groupHeaderRenderer?: import('../types.js').GroupHeaderRenderer;
  private _classMap?: ClassMap;
  private _rendererHelpers: RendererHelpers;
  // W1-R7: custom option DOM normalization (part/class/data/id/aria + active
  // class sync) lives in a dedicated realizer. It owns the per-element WeakMap
  // bookkeeping only; identity/selection/active authority stays with the engine
  // and render scheduler. Reads classMap/classNames via injected accessors.
  private readonly _customOptions = new CustomOptionRealizer({
    classMap: () => this._classMap,
    classNames: () => this._config.styles.classNames,
  });
  // W1-R8: per-option element construction (custom-renderer vs built-in
  // SelectOption + decorateBuiltInOption + optionRemove wiring) lives in a
  // dedicated realizer. It owns no identity/state authority; every input is
  // supplied via read-only accessors. Click toggling stays container-delegated.
  private readonly _optionRealizer = new OptionRealizer({
    uniqueId: () => this._uniqueId,
    optionRenderer: () => this._optionRenderer,
    rendererHelpers: () => this._rendererHelpers,
    normalizeCustom: (element, meta) => this._customOptions.normalizeElement(element, meta),
    disabledBehavior: () => this._getDisabledOptionBehavior(),
    isSelected: (index) => this._state.selectedIndices.has(index),
    isActive: (index) => this._state.activeIndex === index,
    classMap: () => this._classMap,
    direction: () => this._config.direction ?? 'ltr',
    classNames: () => this._config.styles.classNames,
    showRemoveButton: () => this._config.selection.mode === 'multi' && Boolean(this._config.selection.showRemoveButton),
    removeButtonIcon: () => this._config.selection.removeButtonIcon,
    handleRemove: (index) => this._handleOptionRemove(index),
  });
  // W1-R10B: selected-value (chip) presentation. Owns chip DOM realization and
  // chip exit-animation resource lifetime only. Reads projected entries and
  // all cross-cutting effects via injected accessors; scroll generation,
  // focus restoration, tooltip/tab-stop measurement and the placeholder input
  // remain component-owned.
  private readonly _chipPresenter = new ChipPresenter({
    getLabel: (item) => this._getItemLabel(item),
    showRemoveButton: () => this._config.selection.showRemoveButton !== false,
    isMultiMode: () => this._config.selection.mode === 'multi',
    classNames: () => this._config.styles.classNames ?? {},
    removeButtonIcon: () => this._config.selection.removeButtonIcon,
    setIconContent: (target, markup, fallback) => this._setIconContent(target, markup, fallback),
    onLabelCreated: (label, key) => this._selectedLabelKeys.set(label, key),
    onRemove: (index, key) => this._handleOptionRemove(index, key),
    isConnected: () => this.isConnected,
    onExitFinished: () => {
      this._syncMultiSelectPlaceholderVisibility();
      this._chipPresenter.observeTargets();
      this._chipPresenter.refreshMeasurements();
    },
    beforeChipRemoved: (badge) => this._beforeChipRemoved(badge),
    moveFocusOutOfChip: (badge) => this._moveFocusOutOfChip(badge),
    onExitBeginLabel: (label) => this._chipPresenter.beginExitLabel(label),
    onAfterRender: () => this._syncMultiSelectPlaceholderVisibility(),
    // W1-R12A: selected-label tooltip ownership deps.
    tooltipElement: () => this._selectedLabelTooltip,
    tooltipMeasureElement: () => this._selectedLabelTooltipTextMeasure,
    inputContent: () => this._inputContent,
    input: () => this._input,
    resolveTooltipContent: (trigger) => this._getSelectedLabelTooltipContent(trigger),
    isTooltipContentTruncated: (trigger, content) => this._isSelectedLabelTooltipContentTruncated(trigger, content),
    isLabelTruncated: (trigger) => this._isSelectedLabelTruncated(trigger),
    isLabelVisibleInViewport: (trigger) => this._isSelectedLabelVisibleInViewport(trigger),
    shouldObserveInput: () => this._shouldObserveSelectedLabelTooltipInput(),
    activeChipBadges: () => this._getActiveChipBadges(),
    setTimer: (callback, delay) => this._setLifecycleTimeout(callback, delay),
    clearTimer: (id) => {
      window.clearTimeout(id);
      this._lifecycleTimers.delete(id);
    },
    requestFrame: (callback) => this._requestLifecycleFrame(callback),
  });
  // W1-R10C: popup geometry coordination. Owns dropdown bottom/top placement
  // resolution and stacking-context ancestor lift/restore. Reads host/dropdown/
  // container geometry only; owns no popup state authority.
  private readonly _popupGeometry = new PopupGeometryCoordinator({
    host: () => this,
    dropdown: () => this._dropdown,
    container: () => this._container,
    placementMode: () => this._config.dropdownPlacement?.mode,
  });
  // W1-R11A: deferred open-selected scroll orchestration. Owns the operation
  // generation, entrance-settling scheduling, user-interaction/scroll
  // cancellation, and bounded scroll-resource cleanup. Reads popup/connection
  // state and the keyboard-active generation as predicates; owns no logical
  // state, selected/active identity, render-cycle identity, or geometry.
  private readonly _openSelectedScroll = new OpenSelectedScrollController({
    optionsContainer: () => this._optionsContainer,
    dropdown: () => this._dropdown,
    isOpen: () => this._state.isOpen,
    isConnected: () => this.isConnected,
    scrollEnabled: () => this._config.scrollToSelected.enabled,
    keyboardGeneration: () => this._keyboardActiveChangeGeneration,
    entranceFallbackDurationMs: () => this._getDropdownEntranceFallbackDurationMs(),
    runScroll: (onOpen) => this._runOpenSelectedScroll(onOpen),
    registerTimer: (id) => this._lifecycleTimers.add(id),
    unregisterTimer: (id) => this._lifecycleTimers.delete(id),
  });
  // W1-R11B: navigation execution dispatch. Given an intent resolved by R4A,
  // it routes to the component's existing execution helpers. It owns no active/
  // selected identity, focus, accessibility, or scroll state; it is a stateless
  // router over injected effects. Boundary/activation bodies (formerly inline in
  // the keydown switch) are restored as `_handleBoundaryIntent` /
  // `_handleActivateIntent` so the executor introduces no second authority.
  private readonly _navigationExecutor = new NavigationExecutor({
    open: () => this._handleOpen(),
    move: (delta, modifiers) => this._moveActive(delta, modifiers),
    boundary: (boundary, modifiers) => this._handleBoundaryIntent(boundary, modifiers),
    activate: (modifiers) => this._handleActivateIntent(modifiers),
    selectAll: () => this._selectAll(),
    closeEscape: () => this._handleClose('escape'),
    closeTab: () => this._handleClose(),
    typeAhead: (char) => this._handleTypeAhead(char),
  });
  // W1-R2: mirroring lifecycle (observers, container, sync generation,
  // stylesheet resolution) is owned by the subsystem instance below.
  private _globalStyleMirroring!: GlobalStyleMirroring;
  // W1-R9A: connection-scoped listener acquisition/release (the abort signal and
  // the document/window/input-content listeners) lives in a dedicated
  // coordinator. It coordinates ONLY the connection lifecycle; each extracted
  // controller keeps ownership of its own internal resources.
  private readonly _connectionLifecycle = new ConnectionLifecycleCoordinator({
    targets: () => ({
      document,
      window,
      inputContent: this._inputContent,
    }),
    onDocumentPointerDown: (event) => this._onDocumentPointerDown(event),
    onMeasure: () => {
      // #142: a genuine user scroll supersedes a pending smooth correction. The
      // input-content scroll listener (owned by this coordinator) is reused here
      // so no additional scroll listener is registered. Our own writes land on
      // the expected offset and are ignored. The browser's native clamp lands
      // on the current (post-removal) maximum and can deliver its scroll event
      // before the next frame's correction flush adopts it as the expected
      // offset (e.g. a batch removal that shrinks the range below the origin
      // before the full reservation is in place); that clamp is part of the
      // removal, not manual scroll intent, or it would cancel the very
      // correction that is about to animate away from it.
      const removal = this._chipRemovalScroll;
      if (removal !== null
        && Math.abs(this._inputContent.scrollLeft - removal.expectedOffset) >= 1.5
        && !this._isNativeRemovalClamp(removal)) {
        this._noteChipRemovalScrollUserIntent();
      }
      this._chipPresenter.scheduleMeasure();
    },
  });
  private _asyncGeneration = 0;
  // SM-201: provenance appended to the NEXT `_emitChange` detail. Every emission
  // site is synchronous (or resumes synchronously inside a single operation's
  // await continuation), so a write-then-emit pair cannot interleave with a
  // different site. `_emitChange` consumes and resets it, so an untagged
  // emission can never inherit a stale tag.
  private _pendingChangeProvenance: ChangeEventProvenance = {};
  private _lifecycleTimers = new Set<number>();
  private _lifecycleRafs = new Set<number>();
  // W1-R9B: interactive event listener lifetime (delegated/control handlers on
  // the stable control elements) is owned by a dedicated coordinator. Handler
  // logic stays in the component; this owner holds only acquisition/release.
  private readonly _interactiveEvents = new InteractiveEventBinding();
  // W1-R9C: configuration-change reconciliation ORDER and connected/disconnected
  // branching are owned by this coordinator. Each step maps to a private method;
  // the coordinator only sequences them and never reads component state itself.
  private readonly _configurationLifecycle = new ConfigurationLifecycleCoordinator(
    [
      { name: 'inputState', scope: 'always', run: () => this._reconcileInputState() },
      { name: 'clearControlAria', scope: 'always', run: () => this._reconcileClearControlAria() },
      { name: 'clearControlIcon', scope: 'always', run: () => this._reconcileClearControlIcon() },
      { name: 'styleVariables', scope: 'always', run: () => this._syncStyleConfigVariables() },
      { name: 'dropdownInlineStyles', scope: 'always', run: () => this._syncDropdownConfigInlineStyles() },
      { name: 'listboxAccessibility', scope: 'always', run: () => this._syncListboxAccessibility() },
      { name: 'direction', scope: 'connected', run: () => this._syncDirectionConfig() },
      { name: 'inputContainerMode', scope: 'always', run: () => this._syncInputContainerMode() },
      { name: 'multiSelectDisplay', scope: 'always', run: () => this._syncMultiSelectDisplayConfig() },
      { name: 'dropdownPlacement', scope: 'connected', run: () => this._syncDropdownPlacement() },
      { name: 'observers', scope: 'connected', run: () => this._initializeObservers() },
      { name: 'clearControlState', scope: 'always', run: () => this._syncClearControlState() },
      { name: 'inputDisplay', scope: 'always', run: () => this._reconcileInputDisplay() },
      { name: 'renderOptions', scope: 'connected', run: () => this._renderOptions() },
    ],
    {
      syncArrowContainerFlowState: () => this._syncArrowContainerFlowState(),
      syncListboxAccessibility: () => this._syncListboxAccessibility(),
      syncComboboxAccessibility: () => this._syncComboboxAccessibility(),
    },
    () => this.isConnected,
  );
  private _keyboardActiveChangeGeneration = 0;
  private _tracking: TrackingSnapshot = { events: [], styles: [], limitations: [] };
  private _suppressBlurClose = false;
  // Invalidates a pending delayed blur-close callback when focus is regained
  // (or a newer blur supersedes it) before the 150ms delay elapses.
  private _blurCloseGeneration = 0;
  // W1-R5B: render-cycle generations, waiters, timeouts, and supersession are
  // owned by RenderScheduler. The component reads `current` for guards.
  private _renderScheduler = new RenderScheduler();
  private _suppressNextOpenClick = false;
  // R10C: dropdown placement state is owned by the PopupGeometryCoordinator.
  // W1-R4B: popup DOM presentation + visual exit lifecycle (inert/aria-hidden,
  // display, data-motion, exit timer/listener, cancellation, cleanup) is owned by
  // the subsystem instance below. The engine remains the popup authority; the
  // subsystem only reflects an already-decided open/closed state onto the DOM.
  private _popupPresentation!: PopupPresentation;
  private _multiScrollDrag = {
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startScrollLeft: 0,
  };
  // R10C: lifted-ancestor stacking promotion state is owned by PopupGeometryCoordinator.

  private _onDocumentPointerDown = (e: PointerEvent): void => {
    const path = (e.composedPath && e.composedPath()) || [];
    let clickedInside = false;

    for (const node of path as any[]) {
      if (node === this || node === this._container) {
        clickedInside = true;
        break;
      }

      if (node instanceof Node) {
        try {
          if (this._shadow && this._shadow.contains(node as Node)) {
            clickedInside = true;
            break;
          }
        } catch (err) {
          // ignore
        }
      }

      if (node instanceof Element) {
        try {
          if (node.matches('[data-sm-selectable], [data-selectable], [data-sm-state], .input-container, .select-container, .dropdown-arrow-container, .clear-control-button')) {
            clickedInside = true;
            break;
          }
        } catch (err) {
          // ignore
        }
      }
    }

    if (!clickedInside) {
      this._handleClose('outside-pointer');
    }
  };

  get classMap(): ClassMap | undefined {
    return this._classMap;
  }

  set classMap(map: ClassMap | undefined) {
    if (this._areClassMapsEqual(this._classMap, map)) return;

    this._invalidateGuardedMeasurements();
    this._realizedOptionStateKey = null;
    this._classMap = map;
    this._setGlobalStylesMirroring(Boolean(this._optionRenderer || map || this._groupHeaderRenderer));
    this._track('style', 'classMapChanged', {
      hasClassMap: Boolean(map),
      keys: map ? Object.keys(map) : [],
    });

    if (!this.isConnected) return;
    this._renderOptions();
  }

  /**
   * DOM-based renderer for group headers.  When provided, the component will
   * call this function for each group during rendering.  The returned element
   * will receive `.group-header` and `part="group-header"` automatically.
   */
  get groupHeaderRenderer(): import('../types.js').GroupHeaderRenderer | undefined {
    return this._groupHeaderRenderer;
  }

  set groupHeaderRenderer(renderer: import('../types.js').GroupHeaderRenderer | undefined) {
    if (this._groupHeaderRenderer === renderer) return;

    this._groupHeaderRenderer = renderer;
    this._setGlobalStylesMirroring(Boolean(this._optionRenderer || this._classMap || renderer));
    this._track('style', 'groupHeaderRendererChanged', { enabled: Boolean(renderer) });

    if (!this.isConnected) return;
    this._renderOptions();
  }

  constructor() {
    super();
    
    this._shadow = this.attachShadow({ mode: 'open' });
    this._uniqueId = `enhanced-select-${Math.random().toString(36).substr(2, 9)}`;
    this._rendererHelpers = this._buildRendererHelpers();
    
    // Merge global config with component-level config
    this._config = selectConfig.getConfig() as GlobalSelectConfig;
    this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: !this._config.enabled });
    this._syncEngineSelectionConfig();
    
    // Initialize state
    const host = this;
    this._state = {
      get isOpen() {
        return host._engine.state.popup === 'open';
      },
      isBusy: false,
      isSearching: false,
      currentPage: this._config.infiniteScroll.initialPage || 1,
      totalPages: 1,
      selectedIndices: new Set(),
      selectedItems: new Map(),
      activeIndex: -1,
      searchQuery: '',
      loadedItems: [],
      groupedItems: [],
      preserveScrollPosition: false,
      lastScrollPosition: 0,
      lastNotifiedQuery: null,
      lastNotifiedResultCount: 0,
      isExpanded: false,
    };
    
    // Create DOM structure (W1-R10A: static structure built by the structure
    // owner; the component keeps a single authoritative reference to each part).
    const structure = buildStructure(
      {
        uniqueId: this._uniqueId,
        placeholder: this._config.placeholder,
        enabled: this._config.enabled,
        searchable: this._config.searchable,
        styles: this._config.styles,
        clearControl: {
          icon: this._config.clearControl.icon,
          ariaLabel: this._config.clearControl.ariaLabel,
        },
      },
      (hasCustomArrow) => {
        // Host-level marker reflecting custom-arrow presence (never flattens the
        // built-in fallback SVG).
        if (hasCustomArrow) {
          this.setAttribute('data-custom-arrow', 'true');
        } else {
          this.removeAttribute('data-custom-arrow');
        }
      },
      EnhancedSelect._MIRRORED_STYLES_SCOPE_CLASS,
    );
    this._structure = structure;
    this._container = structure.container;
    this._inputContainer = structure.inputContainer;
    this._inputContent = structure.inputContent;
    this._input = structure.input;
    this._selectedLabelTooltip = structure.selectedLabelTooltip;
    this._selectedLabelTooltipTextMeasure =
      structure.selectedLabelTooltipTextMeasure;
    this._arrowContainer = structure.arrowContainer;
    this._clearControl = structure.clearControl;
    this._clearControlIcon = structure.clearControlIcon;
    this._dropdown = structure.dropdown;
    this._syncDropdownConfigInlineStyles();
    this._optionsContainer = structure.optionsContainer;
    this._liveRegion = structure.liveRegion;
    this._errorDescription = structure.errorDescription;

    // Initialize styles BEFORE assembling DOM (order matters in shadow DOM)
    this._initializeStyles();
    this._syncStyleConfigVariables();
    // NOTE: _syncDirectionConfig moved to connectedCallback to comply with Web Components spec
    // (cannot call setAttribute on host element in constructor)
    this._assembleDOM();
    // W1-R2: construct the global-style mirroring lifecycle owner. It needs
    // the host, shadow root and options container (all present post-assembly).
    // Pass a minimal host adapter (only the members the subsystem needs), not
    // the whole component, so the module stays decoupled from the selection engine.
    const mirrorHost = this;
    this._globalStyleMirroring = new GlobalStyleMirroring({
      host: {
        hostElement: mirrorHost,
        get isConnected() { return mirrorHost.isConnected; },
        get shadowRoot() { return mirrorHost.shadowRoot as ShadowRoot; },
        matches: (selectors: string) => mirrorHost.matches(selectors),
        closest: (selectors: string) => mirrorHost.closest(selectors),
        getOptionsContainer: () => mirrorHost._optionsContainer ?? null,
      },
      cache: EnhancedSelect._mirroredStylesheetTextCache,
      cacheLimit: EnhancedSelect._MIRRORED_STYLESHEET_CACHE_LIMIT,
      onChanged: (detail) => this._track('style', 'globalStylesMirroringChanged', detail),
    });
    // W1-R4B: popup presentation subsystem. It owns only the dropdown's DOM
    // presentational lifecycle; it receives the element plus a narrow predicate
    // (the engine remains authoritative for open/closed state), never `this`.
    this._popupPresentation = new PopupPresentation({
      popup: this._dropdown,
      isSemanticallyClosed: () => !this._state.isOpen,
    });
    // W1-R9B: interactive listeners are (re)acquired on connect, not at
    // construction, so their lifetime is symmetric with disconnect.
    this._initializeObservers();
    this._syncComboboxAccessibility();
    this._syncListboxAccessibility();
  }

  connectedCallback(): void {
    this._hasEverConnected = true;
    // Adapter capability marker without adding a field to the public class
    // declaration. React-node remove icons require the isolated root contract.
    this.setAttribute('data-smilodon-react-icon-portals', 'isolated-v1');
    // register instance
    EnhancedSelect._instances.add(this);
    this._runEngineEffects(this._engine.dispatch({ type: 'CONNECT' }));
    this._runEngineEffects(this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: !this._config.enabled }));
    this._chipPresenter.observeTargets();
    this._connectionLifecycle.attach();
    // W1-R9B: acquire interactive listeners on every connect (bind is idempotent).
    this._attachEventListeners();

    // WORKAROUND: Force display style on host element for Angular compatibility
    // Angular's rendering seems to not apply :host styles correctly in some cases
    // Must be done in connectedCallback when element is attached to DOM
    this.style.display = 'block';
    
    // Sync direction attribute (must be in connectedCallback, not constructor)
    this._syncDirectionConfig();
    this._syncArrowContainerFlowState();
    this._observeArrowPositionAncestors();
    this._syncComboboxAccessibility();

    if (this._dataRequestCoordinator || this._dataLoadingConfig.protocol === 'acknowledged') {
      // Acknowledged dispatch remains behind the explicit readiness
      // gate; reconnect only restores observer ownership here.
      this._initializeObservers();
    }

    if (this._optionRenderer || this._classMap || this._groupHeaderRenderer) {
      this._setGlobalStylesMirroring(true);
    }
    
    // Load initial data if server-side is enabled
    if (this._config.serverSide.enabled && this._config.serverSide.initialSelectedValues) {
      this._loadInitialSelectedItems();
    }

    // Re-render options after connect so SelectOption instances created while
    // disconnected (common in Vue/Nuxt client mounting) receive connectedCallback.
    if (this._state.loadedItems.length > 0 || this._state.groupedItems.length > 0) {
      this._renderOptions();
      this._updateInputDisplay();
    }
    
    // Emit open event if configured to start open
    if (this._config.callbacks.onOpen) {
      this._config.callbacks.onOpen();
    }

    if (this._acknowledged.consumeDeferredStart()) {
      this.startDataLoading();
    }
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) return;
    // W1-R9C: observed-attribute → reconciliation mapping is owned by the
    // configuration lifecycle coordinator (branch order preserved).
    this._configurationLifecycle.handleObservedAttribute(name);
  }

  disconnectedCallback(): void {
    this._arrowPositionAncestorObserver?.disconnect();
    this._arrowPositionAncestorObserver = null;
    this.removeAttribute('data-smilodon-arrow-in-flow');
    this._cancelOpenSelectedScroll();
    this._cancelLatestChipScroll();
    this._cancelChipRemovalScroll();
    this._chipRemovalScrollUserInteracting = false;
    this._clearChipPresentation();
    this._busyPresentation.cancel();
    this._acknowledged.disconnect();

    // A disconnected popup must not retain a visual exit or a live timer.
    this._popupPresentation.hideImmediately();

    // unregister instance
    EnhancedSelect._instances.delete(this);
    if (this._state.isOpen) {
      this._handleClose('disconnect');
    }
    this._runEngineEffects(this._engine.dispatch({ type: 'DISCONNECT' }));
    this._connectionLifecycle.detach();
    this._chipPresenter.hide(true);
    this._chipPresenter.disconnectObservation();
    this._asyncGeneration += 1;
    this._cancelGuardedVirtualWindowUpdate();
    this._clearLifecycleTasks();
    this._destroyGuardedVirtualizer(true);
    this._virtualizationScope = {
      ...this._virtualizationScope,
      mountedKeys: [],
    };
    Array.from(this._optionsContainer.children)
      .filter((element) => element.hasAttribute('data-index') || element.hasAttribute('data-virtual-spacer'))
      .forEach((element) => element.remove());

    // Cleanup observers
    this._resizeObserver?.disconnect();
    this._intersectionObserver?.disconnect();
    if (this._busyTimeout) clearTimeout(this._busyTimeout);
    if (this._typeTimeout) clearTimeout(this._typeTimeout);
    if (this._searchTimeout) clearTimeout(this._searchTimeout);
    this._endMultiScrollDrag();
    
    // W1-R9B: release ALL interactive listeners (delegated/control handlers),
    // not just the arrow click, so a detached element keeps no live handler.
    this._interactiveEvents.unbind();

    this._renderScheduler.reset();
    this._realizedOptionStateKey = null;

    this._globalStyleMirroring?.teardown();
  }

  private _setGlobalStylesMirroring(enabled: boolean): void {
    // Policy stays here; execution + lifecycle + diagnostics wiring live in the
    // mirroring subsystem (which emits globalStylesMirroringChanged via onChanged).
    this._globalStyleMirroring.setEnabled(enabled);
  }

  /** Narrow host adapter for the mirroring subsystem (theme projection target). */
  private getOptionsContainer(): HTMLElement | null {
    return this._optionsContainer ?? null;
  }

  /** Lifecycle-observability proxies: delegate to the mirroring subsystem. */
  private get _globalStylesObserver(): MutationObserver | null {
    return this._globalStyleMirroring?.globalStylesObserver ?? null;
  }

  private get _themeContextObserver(): MutationObserver | null {
    return this._globalStyleMirroring?.themeContextObserver ?? null;
  }

  private get _globalStylesContainer(): HTMLElement | null {
    return this._globalStyleMirroring?.globalStylesContainer ?? null;
  }

  private _areClassMapsEqual(left: ClassMap | undefined, right: ClassMap | undefined): boolean {
    if (left === right) return true;
    if (!left || !right) return false;

    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;

    return leftKeys.every((key) => left[key] === right[key]);
  }

  private _setLifecycleTimeout(callback: () => void, delay = 0): number {
    const id = window.setTimeout(() => {
      this._lifecycleTimers.delete(id);
      if (!this.isConnected) return;
      callback();
    }, delay);
    this._lifecycleTimers.add(id);
    return id;
  }

  private _requestLifecycleFrame(callback: () => void): number {
    const id = requestAnimationFrame(() => {
      this._lifecycleRafs.delete(id);
      if (!this.isConnected) return;
      callback();
    });
    this._lifecycleRafs.add(id);
    return id;
  }

  private _clearLifecycleTasks(): void {
    for (const id of this._lifecycleTimers) {
      clearTimeout(id);
    }
    this._lifecycleTimers.clear();

    for (const id of this._lifecycleRafs) {
      cancelAnimationFrame(id);
    }
    this._lifecycleRafs.clear();
  }




  private _setCssVariable(name: string, value: unknown): void {
    if (value == null || value === '') {
      this.style.removeProperty(name);
      return;
    }

    this.style.setProperty(name, String(value));
  }

  private _applyStyleVariableMap(
    styleConfig: Record<string, unknown> | undefined,
    variableMap: Record<string, string>,
  ): void {
    Object.entries(variableMap).forEach(([styleKey, variableName]) => {
      this._setCssVariable(variableName, (styleConfig as Record<string, unknown> | undefined)?.[styleKey]);
    });
  }

  private _getDisabledOptionBehavior() {
    const behavior = this._config.selection.disabledOptionBehavior ?? {};
    return {
      selectable: behavior.selectable === true,
      hoverable: behavior.hoverable === true,
      focusable: behavior.focusable === true,
      closeOnClick: behavior.closeOnClick === true,
    };
  }

  private _isDisabledOptionSelectable(item: unknown): boolean {
    return Boolean((item as any)?.disabled) && this._getDisabledOptionBehavior().selectable;
  }

  private _isOptionSelectionBlocked(item: unknown): boolean {
    return Boolean((item as any)?.disabled) && !this._isDisabledOptionSelectable(item);
  }

  private _isPhase2DevRuntime(): boolean {
    const env = (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV;
    return env !== 'production';
  }

  private _getDuplicateKeyPolicy(): DuplicateKeyPolicy {
    return this._isPhase2DevRuntime() ? 'throw' : 'warn';
  }

  private _warnPhase2(message: string): void {
    if (this._isPhase2DevRuntime() && typeof console !== 'undefined') {
      console.warn(message);
    }
  }

  private _getItemValue(item: unknown): unknown {
    return this._config.serverSide.getValueFromItem?.(item) ?? (item as any)?.value ?? item;
  }

  private _getItemLabel(item: unknown): string {
    return this._config.serverSide.getLabelFromItem?.(item) ?? (item as any)?.label ?? String(item);
  }

  private _createEngineItemAdapter(): ItemAdapter<unknown, SelectKey> {
    return createDefaultItemAdapter({
      getValue: (item) => this._getItemValue(item),
      getLabel: (item) => this._getItemLabel(item),
      isDisabled: (item) => Boolean((item as any)?.disabled),
      getGroupKey: (item) => {
        const group = (item as { group?: unknown } | null)?.group;
        return group == null ? null : String(group);
      },
      onIndexFallback: (message) => this._warnPhase2(message),
    });
  }

  private _getBlockedDisabledKeys(): SelectKey[] {
    const keys = this._itemRegistry.records
      .filter((record) => record.disabled && this._isOptionSelectionBlocked(record.item))
      .map((record) => record.key);
    for (const entry of this._getSelectedEntries()) {
      if (this._isOptionSelectionBlocked(entry.item)) keys.push(entry.key);
    }
    return keys;
  }

  private _syncEngineSelectionConfig(): void {
    const required = Boolean(this._input?.hasAttribute('required'));
    const disabledKeys = this._getBlockedDisabledKeys();
    this._engine.dispatch({
      type: 'SELECTION_CONFIG_CHANGED',
      multiple: this._config.selection.mode === 'multi',
      required,
      allowDeselect: this._config.selection.allowDeselect === true,
      maxSelections: this._config.selection.maxSelections ?? 0,
      disabledKeys,
    });
    if (this._state) {
      this._syncLegacySelectionFromEngine();
      this._syncLegacyActiveFromEngine();
      this._assertSelectionProjection('selection config');
      this._assertActiveProjection('selection config');
    }
  }

  private _rebuildItemRegistry(
    items: unknown[] = this._state.loadedItems,
    stagedRegistry?: ItemRegistry<unknown, SelectKey>,
  ): void {
    // Build first so duplicate-key rejection leaves the previous runtime intact.
    const registry = stagedRegistry ?? createItemRegistry(items, this._itemAdapter, {
      duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
    });
    const activeKey = this._engine.state.activeKey;
    const anchorKey = this._rangeAnchorKey;
    this._itemRegistry = registry;
    this._state.loadedItems = items;
    this._registryItemsRef = items;
    const disabledKeys = this._getBlockedDisabledKeys();
    this._rangeAnchorKey = anchorKey !== null && registry.keyToRecord.has(anchorKey) ? anchorKey : null;
    this._engine.dispatch({
      type: 'ITEMS_REGISTERED',
      keys: registry.records.map((record) => record.key),
      disabledKeys,
    });
    if (activeKey !== null && registry.keyToRecord.get(activeKey)?.disabled) {
      this._dispatchActiveKey(null, 'programmatic', 'items registered with disabled active key');
    } else {
      this._syncLegacyActiveFromEngine();
    }
    // Selection projection + consistency assertion for the post-registration
    // snapshot are published exactly once, by _syncEngineSelectionConfig (which
    // always re-projects and asserts once _state exists — true for every real
    // _rebuildItemRegistry call; the constructor's pre-_state call is a no-op).
    this._syncEngineSelectionConfig();
  }

  private _ensureRegistryCurrent(): void {
    if (
      this._registryItemsRef !== this._state.loadedItems
      || this._itemRegistry.records.length !== this._state.loadedItems.length
      || this._itemRegistry.records.some((record, index) => record.item !== this._state.loadedItems[index])
    ) {
      this._rebuildItemRegistry();
      return;
    }

    this._syncLegacySelectionFromEngine();
    this._syncLegacyActiveFromEngine();
    this._assertSelectionProjection('registry read');
    this._assertActiveProjection('registry read');
  }

  private _getRecordByIndex(index: number): ItemRecord<unknown, SelectKey> | null {
    const key = this._itemRegistry.indexToKey.get(index);
    return key === undefined ? null : this._itemRegistry.keyToRecord.get(key) ?? null;
  }

  private _getSelectedEntries(): LegacySelectedEntry[] {
    if (!this._state) return [];
    return resolveSelectedEntries(
      this._engine.state.selectedKeys,
      this._itemRegistry,
      this._selectedRecordCache,
    );
  }

  private _syncLegacySelectionFromEngine(): void {
    const selectedKeys = this._engine.state.selectedKeys;
    // Prune/refresh the retained cache and project legacy indices/items in a
    // single pass over selectedKeys (parity with the pre-extraction loop count).
    const projection = this._selectedRecordCache.reconcileAndProject(selectedKeys, this._itemRegistry);
    this._state.selectedIndices = projection.selectedIndices;
    this._state.selectedItems = projection.selectedItems;
  }
  /**
   * SM-144 — refresh genuinely detached selected records through the single
   * `SelectedRecordCache`. A detached record is a selected identity ABSENT from
   * the current accepted dataset (not merely an unmounted option). `relabel`
   * returns the refreshed item for a key, or `undefined` to leave it unchanged.
   * Only keys retained by the cache are touched; the accepted dataset is the
   * coordinator's authority and is never mutated here.
   */
  private _refreshDetachedSelectedRecords(relabel: (key: SelectKey, item: unknown) => unknown): void {
    let changed = false;
    for (const key of [...this._selectedRecordCache.keys()]) {
      const entry = this._getSelectedEntries().find((candidate) => candidate.key === key);
      const current = entry ?? this._selectedRecordCache.resolve(key, this._itemRegistry);
      if (!current) continue;
      const nextItem = relabel(key, current.item);
      if (nextItem === undefined) continue;
      const refreshed = buildRetainedRecord(
        { key, index: current.index, item: nextItem },
        this._getItemLabel(nextItem),
        this._getItemValue(nextItem),
      );
      this._selectedRecordCache.retain(key, refreshed);
      changed = true;
    }
    if (!changed) return;
    // Re-render chips/input and refresh tooltip measurements for new labels.
    this._updateInputDisplay();
    this._chipPresenter.observeTargets();
    this._chipPresenter.refreshMeasurements();
  }
  /**
   * Read-only enumeration of genuinely detached selected records: selected
   * identities that are absent from the current accepted item registry. Mirrors
   * the lookup used by `_refreshDetachedSelectedRecords` without mutating any
   * state, so the controller can validate detached replacements before the
   * authoritative presentation-refresh commit.
   */
  private _enumerateDetachedSelectedRecords(): Array<{ key: SelectKey; item: unknown }> {
    const detached: Array<{ key: SelectKey; item: unknown }> = [];
    const selectedEntries = this._getSelectedEntries();
    for (const key of [...this._selectedRecordCache.keys()]) {
      if (this._itemRegistry.keyToRecord.has(key)) continue;
      const entry = selectedEntries.find((candidate) => candidate.key === key);
      const current = entry ?? this._selectedRecordCache.resolve(key, this._itemRegistry);
      if (!current) continue;
      detached.push({ key, item: current.item });
    }
    return detached;
  }


  private _projectedSelectedKeysSnapshot(): Set<SelectKey> {
    return projectedSelectedKeysSnapshotFn(this._state.selectedIndices, this._itemRegistry);
  }

  private _assertSelectionProjection(context: string): void {
    if (!this._isPhase2DevRuntime()) return;
    assertSelectionProjectionFn(
      { selectedIndices: this._state.selectedIndices, selectedItems: this._state.selectedItems },
      this._engine.state.selectedKeys,
      this._itemRegistry,
      context,
    );
  }

  private _projectedActiveKeySnapshot(): SelectKey | null {
    return projectedActiveKeySnapshotFn(this._state.activeIndex, this._itemRegistry);
  }

  private _syncLegacyActiveFromEngine(): void {
    this._state.activeIndex = projectActive(this._engine.state.activeKey, this._itemRegistry).activeIndex;
    this._syncLegacyActiveAria();
  }

  private _assertActiveProjection(context: string): void {
    if (!this._isPhase2DevRuntime()) return;
    assertActiveProjectionFn(
      { activeIndex: this._state.activeIndex },
      this._engine.state.activeKey,
      this._itemRegistry,
      context,
    );
  }

  private _dispatchActiveKey(key: SelectKey | null, reason: ActiveReason, context: string): void {
    const effects = this._engine.dispatch({ type: 'ACTIVE_KEY_CHANGED', key, reason });
    this._runEngineEffects(effects);
    this._syncLegacyActiveFromEngine();
    this._assertActiveProjection(context);
  }

  private _clearDisabledEngineActive(context: string): void {
    const activeKey = this._engine.state.activeKey;
    if (activeKey !== null && this._itemRegistry.keyToRecord.get(activeKey)?.disabled) {
      this._dispatchActiveKey(null, 'programmatic', context);
    } else {
      this._syncLegacyActiveFromEngine();
      this._assertActiveProjection(context);
    }
  }

  /**
   * @deprecated Test/backward-compatibility shim. Production active-state authority is engine.activeKey.
   * Kept for existing renderer tests; component mutation paths dispatch by key.
   */
  private _mirrorLegacyActive(reason: ActiveReason, context: string): void {
    this._dispatchActiveKey(this._projectedActiveKeySnapshot(), reason, context);
  }

  private _dispatchSelection(event: SelectEvent, context: string): void {
    this._engine.dispatch(event);
    this._syncLegacySelectionFromEngine();
    this._assertSelectionProjection(context);
  }

  /**
   * @deprecated Test/backward-compatibility shim. Production selection authority is engine.selectedKeys.
   * Kept for existing styling tests; dispatches to engine authority.
   */
  private _mirrorLegacySelection(event: SelectEvent, context: string): void {
    this._dispatchSelection(event, context);
  }

  private _requestSelectionReplacement(entries: readonly LegacySelectedEntry[], reason: SelectionReason, context: string): void {
    for (const entry of entries) {
      const record = this._itemRegistry.keyToRecord.get(entry.key)
        ?? this._selectedRecordCache.resolve(entry.key, this._itemRegistry)
        ?? buildRetainedRecord(entry, this._getItemLabel(entry.item), this._getItemValue(entry.item));
      this._selectedRecordCache.retain(entry.key, record);
    }
    this._dispatchSelection({ type: 'REPLACE_SELECTION_REQUEST', keys: entries.map(({ key }) => key), reason }, context);
  }

  private _registerShadowItems(indices: readonly number[]): void {
    const keys = indices.map((index) => this._itemRegistry.indexToKey.get(index)).filter((key): key is SelectKey => key !== undefined);
    this._engine.dispatch({ type: 'ITEMS_REGISTERED', keys, disabledKeys: this._getBlockedDisabledKeys() });
    this._clearDisabledEngineActive('visible items');
    this._assertSelectionProjection('visible items');
  }

  private _syncLegacyActiveAria(): void {
    this._syncComboboxAccessibility();
  }

  private _syncStyleConfigVariables(): void {
    const styles = this._config.styles;
    if (!styles) return;
    this._syncLoaderClassNames();

    this._applyStyleVariableMap(styles.option, {
      background: '--select-option-bg',
      backgroundColor: '--select-option-bg',
      color: '--select-option-color',
      border: '--select-option-border',
      borderBottom: '--select-option-border-bottom',
      borderRadius: '--select-option-border-radius',
      boxShadow: '--select-option-shadow',
      transform: '--select-option-transform',
      padding: '--select-option-padding',
      margin: '--select-option-margin',
      fontSize: '--select-option-font-size',
      fontWeight: '--select-option-font-weight',
      lineHeight: '--select-option-line-height',
      textAlign: '--select-option-text-align',
      zIndex: '--select-option-z-index',
    });

    this._applyStyleVariableMap(styles.selectedOption, {
      background: '--select-option-selected-bg',
      backgroundColor: '--select-option-selected-bg',
      color: '--select-option-selected-color',
      border: '--select-option-selected-border',
      borderBottom: '--select-option-selected-border-bottom',
      borderRadius: '--select-option-selected-border-radius',
      boxShadow: '--select-option-selected-shadow',
      transform: '--select-option-selected-transform',
      fontWeight: '--select-option-selected-weight',
    });

    this._applyStyleVariableMap(styles.hoverOption, {
      background: '--select-option-hover-bg',
      backgroundColor: '--select-option-hover-bg',
      color: '--select-option-hover-color',
      border: '--select-option-hover-border',
      borderBottom: '--select-option-hover-border-bottom',
      boxShadow: '--select-option-hover-shadow',
      transform: '--select-option-hover-transform',
    });

    this._applyStyleVariableMap(styles.activeOption, {
      background: '--select-option-active-bg',
      backgroundColor: '--select-option-active-bg',
      color: '--select-option-active-color',
      border: '--select-option-active-border',
      outline: '--select-option-active-outline',
      outlineOffset: '--select-option-active-outline-offset',
      boxShadow: '--select-option-active-shadow',
      transform: '--select-option-active-transform',
    });

    this._applyStyleVariableMap(styles.disabledOption, {
      background: '--select-option-disabled-bg',
      backgroundColor: '--select-option-disabled-bg',
      color: '--select-option-disabled-color',
      border: '--select-option-disabled-border',
      borderBottom: '--select-option-disabled-border-bottom',
      opacity: '--select-option-disabled-opacity',
      cursor: '--select-option-disabled-cursor',
    });

    this._applyStyleVariableMap(styles.selectedIndicator, {
      width: '--select-option-selected-indicator-width',
      height: '--select-option-selected-indicator-height',
      background: '--select-option-selected-indicator-bg',
      backgroundColor: '--select-option-selected-indicator-bg',
      borderRadius: '--select-option-selected-indicator-radius',
      left: '--select-option-selected-indicator-left',
      right: '--select-option-selected-indicator-right',
      top: '--select-option-selected-indicator-top',
      transform: '--select-option-selected-indicator-transform',
      animation: '--select-option-selected-indicator-animation',
    });

    this._setCssVariable(
      '--select-option-selected-indicator-display',
      this._config.selection.showSelectedIndicator === false
        ? 'none'
        : (styles.selectedIndicator as Record<string, unknown> | undefined)?.display
    );

    this._applyStyleVariableMap(styles.badge, {
      width: '--select-badge-width',
      minWidth: '--select-badge-min-width',
      maxWidth: '--select-badge-max-width',
      height: '--select-badge-height',
      minHeight: '--select-badge-min-height',
      padding: '--select-badge-padding',
      margin: '--select-badge-margin',
      gap: '--select-badge-gap',
      background: '--select-badge-bg',
      backgroundColor: '--select-badge-bg',
      color: '--select-badge-color',
      border: '--select-badge-border',
      borderRadius: '--select-badge-border-radius',
      boxShadow: '--select-badge-shadow',
      fontSize: '--select-badge-font-size',
      fontWeight: '--select-badge-font-weight',
      lineHeight: '--select-badge-line-height',
      letterSpacing: '--select-badge-letter-spacing',
    });

    this._applyStyleVariableMap(styles.badgeHover, {
      background: '--select-badge-hover-bg',
      backgroundColor: '--select-badge-hover-bg',
      color: '--select-badge-hover-color',
      border: '--select-badge-hover-border',
      boxShadow: '--select-badge-hover-shadow',
      transform: '--select-badge-hover-transform',
    });

    this._applyStyleVariableMap(styles.badgeActive, {
      background: '--select-badge-active-bg',
      backgroundColor: '--select-badge-active-bg',
      color: '--select-badge-active-color',
      border: '--select-badge-active-border',
      boxShadow: '--select-badge-active-shadow',
      transform: '--select-badge-active-transform',
    });

    this._applyStyleVariableMap(styles.badgeLabel, {
      color: '--select-badge-label-color',
      fontSize: '--select-badge-label-font-size',
      fontWeight: '--select-badge-label-font-weight',
      lineHeight: '--select-badge-label-line-height',
      letterSpacing: '--select-badge-label-letter-spacing',
      textAlign: '--select-badge-label-text-align',
    });

    this._applyStyleVariableMap(styles.badgeRemove, {
      width: '--select-badge-remove-size',
      height: '--select-badge-remove-size',
      minWidth: '--select-badge-remove-min-width',
      minHeight: '--select-badge-remove-min-height',
      marginLeft: '--select-badge-remove-margin-left',
      background: '--select-badge-remove-bg',
      backgroundColor: '--select-badge-remove-bg',
      border: '--select-badge-remove-border',
      borderRadius: '--select-badge-remove-radius',
      color: '--select-badge-remove-color',
      fontSize: '--select-badge-remove-font-size',
      fontWeight: '--select-badge-remove-font-weight',
    });

    this._applyStyleVariableMap(styles.badgeRemoveIcon, {
      width: '--select-badge-remove-icon-size',
      height: '--select-badge-remove-icon-size',
      color: '--select-badge-remove-icon-color',
      fontSize: '--select-badge-remove-icon-font-size',
      lineHeight: '--select-badge-remove-icon-line-height',
      transform: '--select-badge-remove-icon-transform',
      opacity: '--select-badge-remove-icon-opacity',
    });

    this._applyStyleVariableMap(styles.badgeRemoveHover, {
      background: '--select-badge-remove-hover-bg',
      backgroundColor: '--select-badge-remove-hover-bg',
      color: '--select-badge-remove-hover-color',
      border: '--select-badge-remove-hover-border',
      boxShadow: '--select-badge-remove-hover-shadow',
      transform: '--select-badge-remove-hover-transform',
    });

    this._applyStyleVariableMap(styles.badgeRemoveActive, {
      background: '--select-badge-remove-active-bg',
      backgroundColor: '--select-badge-remove-active-bg',
      color: '--select-badge-remove-active-color',
      border: '--select-badge-remove-active-border',
      boxShadow: '--select-badge-remove-active-shadow',
      transform: '--select-badge-remove-active-transform',
    });

    this._applyStyleVariableMap(styles.groupHeader, {
      padding: '--select-group-header-padding',
      margin: '--select-group-header-margin',
      color: '--select-group-header-color',
      background: '--select-group-header-bg',
      backgroundColor: '--select-group-header-bg',
      border: '--select-group-header-border',
      borderBottom: '--select-group-header-border-bottom',
      borderRadius: '--select-group-header-border-radius',
      boxShadow: '--select-group-header-shadow',
      textAlign: '--select-group-header-text-align',
      fontSize: '--select-group-header-font-size',
      fontWeight: '--select-group-header-weight',
      textTransform: '--select-group-header-text-transform',
      letterSpacing: '--select-group-header-letter-spacing',
      position: '--select-group-header-position',
      top: '--select-group-header-top',
      zIndex: '--select-group-header-z-index',
    });

    this._applyStyleVariableMap(styles.loader, {
      gap: '--select-loader-gap',
      padding: '--select-loader-padding',
      color: '--select-loader-color',
      background: '--select-loader-bg',
      backgroundColor: '--select-loader-bg',
      fontSize: '--select-loader-font-size',
      textAlign: '--select-loader-text-align',
      alignItems: '--select-loader-align-items',
      justifyContent: '--select-loader-justify-content',
    });
  }

  private _syncLoaderClassNames(additionalTarget?: HTMLElement): void {
    const classNames = new Set(
      (this._config.styles.classNames?.loader ?? '').split(/\s+/).filter(Boolean),
    );
    const targets = [
      this._busyBucket,
      this._optionsContainer?.querySelector<HTMLElement>('.searching-state'),
      additionalTarget,
    ].filter((element): element is HTMLElement => Boolean(element));
    for (const target of targets) {
      target.classList.remove(...this._managedLoaderClasses);
      target.classList.add(...classNames);
    }
    this._managedLoaderClasses = classNames;
  }

  private _syncDropdownPlacement(): void {
    // R10C: placement resolution + data-placement reflection owned by the
    // PopupGeometryCoordinator.
    this._popupGeometry.syncPlacement();
  }

  private _syncDirectionConfig(): void {
    if (!this.isConnected) return;
    this.setAttribute('dir', this._config.direction ?? 'ltr');
  }

  private _setIconContent(target: HTMLElement, markup: string | undefined, fallback: string): void {
    const content = markup && markup.trim() ? markup : fallback;
    let fallbackTarget = target.querySelector<HTMLElement>(':scope > [data-smilodon-fallback-icon]');
    if (!fallbackTarget) {
      fallbackTarget = document.createElement('span');
      fallbackTarget.setAttribute('data-smilodon-fallback-icon', '');
      target.prepend(fallbackTarget);
    }
    if (!target.querySelector(':scope > [data-smilodon-react-icon-root]')) {
      const portalRoot = document.createElement('span');
      portalRoot.setAttribute('data-smilodon-react-icon-root', '');
      target.append(portalRoot);
    }

    // Only Core's fallback subtree is replaceable. React may reconcile a
    // separate portal root beneath this stable icon target.
    fallbackTarget.replaceChildren();

    if (content.trim().startsWith('<')) {
      fallbackTarget.innerHTML = content;
      return;
    }

    fallbackTarget.textContent = content;
  }

  private _syncInputContainerMode(): void {
    if (!this._inputContainer || !this._input) return;

    const isMulti = this._config.selection.mode === 'multi';
    this._inputContainer.classList.toggle('input-container--multi', isMulti);
    this._inputContainer.classList.toggle('input-container--single', !isMulti);

    if (isMulti) {
      this._input.style.flex = '1 0 var(--select-multi-input-min-width, 96px)';
      this._input.style.width = 'auto';
      this._input.style.minWidth = 'var(--select-multi-input-min-width, 96px)';
    } else {
      this._input.style.flex = '1 1 auto';
      this._input.style.width = '100%';
      this._input.style.minWidth = '0';
    }

    this._syncMultiSelectDisplayConfig();
  }

  private _syncMultiSelectDisplayConfig(): void {
    if (!this._inputContainer || !this._input) return;

    const isMulti = this._config.selection.mode === 'multi';
    const mode = this._config.multiSelectDisplay?.mode ?? 'wrap';
    const dragEnabled = this._config.multiSelectDisplay?.dragScroll !== false;

    if (!isMulti) {
      this._inputContainer.removeAttribute('data-multi-scroll-mode');
      this._inputContainer.removeAttribute('data-drag-scroll');
      this._inputContainer.classList.remove('is-dragging-scroll');
      this._inputContainer.style.removeProperty('--select-multi-input-max-height-config');
      this._inputContainer.style.removeProperty('--select-multi-input-overflow-x-config');
      this._inputContainer.style.removeProperty('--select-multi-input-overflow-y-config');
      this._inputContainer.style.removeProperty('--select-multi-input-flex-wrap-config');
      this._inputContainer.style.removeProperty('--select-multi-input-align-content-config');
      return;
    }

    const configuredMaxHeight = this._config.multiSelectDisplay?.maxHeight;
    const defaultMaxHeight = '160px';

    let maxHeight = configuredMaxHeight ?? 'none';
    let overflowX = this._config.multiSelectDisplay?.overflowX ?? 'hidden';
    let overflowY = this._config.multiSelectDisplay?.overflowY ?? 'hidden';
    let flexWrap = 'wrap';
    let alignContent = 'flex-start';

    if (mode === 'vertical') {
      maxHeight = configuredMaxHeight ?? defaultMaxHeight;
      overflowY = this._config.multiSelectDisplay?.overflowY ?? 'auto';
    } else if (mode === 'horizontal') {
      maxHeight = configuredMaxHeight ?? defaultMaxHeight;
      overflowX = this._config.multiSelectDisplay?.overflowX ?? 'auto';
      overflowY = this._config.multiSelectDisplay?.overflowY ?? 'hidden';
      flexWrap = 'nowrap';
      alignContent = 'center';
    }

    this._inputContainer.setAttribute('data-multi-scroll-mode', mode);
    this._inputContainer.setAttribute('data-drag-scroll', String(dragEnabled && mode === 'horizontal'));
    this._inputContainer.style.setProperty('--select-multi-input-max-height-config', maxHeight);
    this._inputContainer.style.setProperty('--select-multi-input-overflow-x-config', overflowX);
    this._inputContainer.style.setProperty('--select-multi-input-overflow-y-config', overflowY);
    this._inputContainer.style.setProperty('--select-multi-input-flex-wrap-config', flexWrap);
    this._inputContainer.style.setProperty('--select-multi-input-align-content-config', alignContent);
  }

  private _canUseHorizontalMultiScroll(target: HTMLElement | null): boolean {
    if (this._config.selection.mode !== 'multi') return false;
    if ((this._config.multiSelectDisplay?.mode ?? 'wrap') !== 'horizontal') return false;
    if (this._config.multiSelectDisplay?.dragScroll === false) return false;
    if (!target) return true;
    if (target.closest('.dropdown-arrow-container, .clear-control-button, .badge-remove')) return false;
    if (target.matches('.select-input')) return false;
    return true;
  }

  private _isScrollableMultiSelectMode(): boolean {
    if (this._config.selection.mode !== 'multi') return false;
    const mode = this._config.multiSelectDisplay?.mode ?? 'wrap';
    return mode === 'vertical' || mode === 'horizontal';
  }

  private _isPointerOnInputScrollbar(event: Pick<MouseEvent, 'clientX' | 'clientY'>): boolean {
    if (!this._isScrollableMultiSelectMode()) return false;

    const rect = this._inputContent.getBoundingClientRect();
    const verticalScrollbarWidth = this._inputContent.offsetWidth - this._inputContent.clientWidth;
    const horizontalScrollbarHeight = this._inputContent.offsetHeight - this._inputContent.clientHeight;

    if (
      verticalScrollbarWidth > 0
      && event.clientX >= rect.right - verticalScrollbarWidth
      && event.clientX <= rect.right
      && event.clientY >= rect.top
      && event.clientY <= rect.bottom
    ) {
      return true;
    }

    if (
      horizontalScrollbarHeight > 0
      && event.clientY >= rect.bottom - horizontalScrollbarHeight
      && event.clientY <= rect.bottom
      && event.clientX >= rect.left
      && event.clientX <= rect.right
    ) {
      return true;
    }

    return false;
  }

  private _beginMultiScrollDrag(e: PointerEvent): void {
    const scrollHost = this._inputContent;
    this._noteChipRemovalScrollUserIntent();
    this._multiScrollDrag.active = true;
    this._multiScrollDrag.moved = false;
    this._multiScrollDrag.pointerId = e.pointerId;
    this._multiScrollDrag.startX = e.clientX;
    this._multiScrollDrag.startScrollLeft = scrollHost.scrollLeft;
    this._inputContainer.classList.add('is-dragging-scroll');

    try {
      scrollHost.setPointerCapture(e.pointerId);
    } catch (_error) {
      // ignore pointer capture issues
    }
  }

  private _updateMultiScrollDrag(e: PointerEvent): void {
    if (!this._multiScrollDrag.active || this._multiScrollDrag.pointerId !== e.pointerId) return;

    const deltaX = e.clientX - this._multiScrollDrag.startX;
    if (Math.abs(deltaX) > 3) {
      this._multiScrollDrag.moved = true;
    }

    this._inputContent.scrollLeft = this._multiScrollDrag.startScrollLeft - deltaX;
  }

  private _endMultiScrollDrag(pointerId?: number): void {
    if (!this._multiScrollDrag.active) return;
    if (pointerId != null && this._multiScrollDrag.pointerId !== pointerId) return;

    try {
      if (this._multiScrollDrag.pointerId >= 0) {
        this._inputContent.releasePointerCapture(this._multiScrollDrag.pointerId);
      }
    } catch (_error) {
      // ignore pointer capture issues
    }

    this._multiScrollDrag.active = false;
    this._multiScrollDrag.pointerId = -1;
    this._inputContainer.classList.remove('is-dragging-scroll');
  }





  private _syncDropdownConfigInlineStyles(): void {
    if (!this._dropdown) return;

    const toCssProperty = (property: string): string => {
      if (property.startsWith('--')) return property;
      if (property === 'cssFloat') return 'float';
      return property.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`);
    };
    const configured = new Map<string, string>();
    for (const [property, value] of Object.entries(this._config.styles.dropdown ?? {})) {
      if (value === undefined || value === null || String(value).trim() === '') continue;
      configured.set(toCssProperty(property), String(value));
    }

    const style = this._dropdown.style;
    const readValue = (property: string) => style.getPropertyValue(property).trim();
    const readSnapshot = (property: string): InlineStyleSnapshot => ({
      value: readValue(property),
      priority: style.getPropertyPriority(property),
    });
    const sameSnapshot = (left: InlineStyleSnapshot, right: InlineStyleSnapshot) =>
      left.value === right.value && left.priority === right.priority;
    const readBorderParts = () => new Map(
      DROPDOWN_BORDER_LONGHANDS.map((part) => [part, readSnapshot(part)]),
    );
    const restoreValue = (property: string, value: string, priority: string) => {
      if (value) style.setProperty(property, value, priority);
      else style.removeProperty(property);
    };

    for (const [property, previousOwnership] of this._dropdownConfigInlineStyles) {
      const currentValue = readValue(property);
      const currentPriority = style.getPropertyPriority(property);
      const isStillCoreOwned = currentValue === previousOwnership.appliedValue
        && currentPriority === previousOwnership.appliedPriority;
      const previousValue = isStillCoreOwned ? previousOwnership.previousValue : currentValue;
      const previousPriority = isStillCoreOwned ? previousOwnership.previousPriority : currentPriority;
      const nextValue = configured.get(property);
      const relatedBorderParts = previousOwnership.relatedBorderParts;

      if (nextValue === undefined) {
        const borderPartRestorations = relatedBorderParts
          ? [...relatedBorderParts].map(([part, ownership]) => {
            const current = readSnapshot(part);
            return [part, sameSnapshot(current, ownership.applied) ? ownership.previous : current] as const;
          })
          : [];
        if (isStillCoreOwned) restoreValue(property, previousValue, previousPriority);
        for (const [part, restore] of borderPartRestorations) {
          restoreValue(part, restore.value, restore.priority);
        }

        // A shorthand and a longhand can both own the same border components.
        // When one layer is released, rebase any still-active layer whose saved
        // baseline came from the released layer's applied value. Otherwise the
        // final release can resurrect an intermediate Core value instead of
        // the consumer-authored declaration.
        if (relatedBorderParts) {
          for (const [otherProperty, otherOwnership] of this._dropdownConfigInlineStyles) {
            if (otherProperty === property || !otherOwnership.relatedBorderParts) continue;
            for (const [part, released] of relatedBorderParts) {
              const other = otherOwnership.relatedBorderParts.get(part);
              if (!other) continue;
              const current = readSnapshot(part);
              if (sameSnapshot(current, other.applied) && sameSnapshot(other.previous, released.applied)) {
                otherOwnership.relatedBorderParts.set(part, {
                  ...other,
                  previous: released.previous,
                });
              }
            }
          }
        }
        this._dropdownConfigInlineStyles.delete(property);
        continue;
      }

      const tracksBorderParts = property === 'border' || property === 'border-width';
      const beforeBorderParts = tracksBorderParts ? readBorderParts() : undefined;
      style.setProperty(property, nextValue);
      const afterBorderParts = tracksBorderParts ? readBorderParts() : undefined;
      let nextRelatedBorderParts: DropdownInlineStyleOwnership['relatedBorderParts'];
      if (beforeBorderParts && afterBorderParts) {
        nextRelatedBorderParts = new Map();
        for (const part of DROPDOWN_BORDER_LONGHANDS) {
          const before = beforeBorderParts.get(part)!;
          const after = afterBorderParts.get(part)!;
          const previous = relatedBorderParts?.get(part);
          if (previous || !sameSnapshot(before, after)) {
            nextRelatedBorderParts.set(part, {
              previous: previous && sameSnapshot(before, previous.applied) ? previous.previous : before,
              applied: after,
            });
          }
        }
      }
      this._dropdownConfigInlineStyles.set(property, {
        appliedValue: readValue(property),
        appliedPriority: style.getPropertyPriority(property),
        previousValue,
        previousPriority,
        ...(nextRelatedBorderParts ? { relatedBorderParts: nextRelatedBorderParts } : {}),
      });
      configured.delete(property);
    }

    for (const [property, value] of configured) {
      const previousValue = readValue(property);
      const previousPriority = style.getPropertyPriority(property);
      const tracksBorderParts = property === 'border' || property === 'border-width';
      const beforeBorderParts = tracksBorderParts ? readBorderParts() : undefined;
      style.setProperty(property, value);
      const afterBorderParts = tracksBorderParts ? readBorderParts() : undefined;
      let relatedBorderParts: DropdownInlineStyleOwnership['relatedBorderParts'];
      if (beforeBorderParts && afterBorderParts) {
        relatedBorderParts = new Map();
        for (const part of DROPDOWN_BORDER_LONGHANDS) {
          const before = beforeBorderParts.get(part)!;
          const after = afterBorderParts.get(part)!;
          if (!sameSnapshot(before, after)) relatedBorderParts.set(part, { previous: before, applied: after });
        }
      }
      this._dropdownConfigInlineStyles.set(property, {
        appliedValue: readValue(property),
        appliedPriority: style.getPropertyPriority(property),
        previousValue,
        previousPriority,
        ...(relatedBorderParts ? { relatedBorderParts } : {}),
      });
    }
  }





  private _syncArrowContainerFlowState(): void {
    if (!this._arrowContainer) return;
    const position = getComputedStyle(this._arrowContainer).position;
    const shouldMarkInFlow = position === 'static' || position === 'relative';
    if (this.hasAttribute('data-smilodon-arrow-in-flow') === shouldMarkInFlow) return;
    if (shouldMarkInFlow) this.setAttribute('data-smilodon-arrow-in-flow', '');
    else this.removeAttribute('data-smilodon-arrow-in-flow');
  }

  /**
   * A position token can be inherited from a layout ancestor. Observe only
   * that existing ancestor chain so class/style changes resync the marker;
   * no polling or document-wide subtree observer is needed.
   */
  private _observeArrowPositionAncestors(): void {
    this._arrowPositionAncestorObserver?.disconnect();
    this._arrowPositionAncestorObserver = null;
    if (typeof MutationObserver === 'undefined') return;

    const ancestors: HTMLElement[] = [];
    let ancestor = this.parentElement;
    while (ancestor) {
      ancestors.push(ancestor);
      ancestor = ancestor.parentElement;
    }
    if (ancestors.length === 0) return;

    const observer = new MutationObserver(() => {
      if (this.isConnected) this._syncArrowContainerFlowState();
    });
    for (const node of ancestors) {
      observer.observe(node, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    this._arrowPositionAncestorObserver = observer;
  }


  private _assembleDOM(): void {
    // W1-R10A: fixed assembly order + listbox/aria-owns wiring is owned by the
    // structure module; the behavioural post-assembly sync stays here.
    assembleStructure(this._shadow, this._structure, this._uniqueId);

    this._syncInputContainerMode();
    this._syncClearControlState();
  }

  private _initializeStyles(): void {
    const style = document.createElement('style');
    style.textContent = DEFAULT_ENHANCED_SELECT_STYLES;
    
    // Insert as first child to ensure styles are processed first
    if (this._shadow.firstChild) {
      this._shadow.insertBefore(style, this._shadow.firstChild);
    } else {
      this._shadow.appendChild(style);
    }
    
  }

  private _isArrowOrClearControlEvent(event: Event): boolean {
    const path = event.composedPath();

    return (
      (this._arrowContainer != null && path.includes(this._arrowContainer)) ||
      (this._clearControl != null && path.includes(this._clearControl))
    );
  }

  private _attachEventListeners(): void {
    // W1-R9B: the interactive listeners are declared here as descriptors and
    // their acquisition/release is owned by `_interactiveEvents`. Handler logic
    // stays in this component; the owner only holds the listener lifetime.
    const bindings: EventBinding[] = [];

    const shadow = this._shadow;
    bindings.push({ target: shadow, type: 'pointerover', listener: (event) => this._chipPresenter.handlePointerOver(event as PointerEvent) });
    bindings.push({ target: shadow, type: 'pointerout', listener: (event) => this._chipPresenter.handlePointerOut(event as PointerEvent) });
    bindings.push({ target: shadow, type: 'focusin', listener: (event) => this._chipPresenter.handleFocusIn(event as FocusEvent) });
    bindings.push({ target: shadow, type: 'focusout', listener: (event) => this._chipPresenter.handleFocusOut(event as FocusEvent) });
    bindings.push({ target: shadow, type: 'keydown', listener: (event) => {
      const keyboardEvent = event as KeyboardEvent;
      if (keyboardEvent.key !== 'Escape' || this._selectedLabelTooltip.hidden) return;
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this._chipPresenter.dismiss();
    } });
    // Arrow click handler
    if (this._arrowContainer) {
      // SM-ARROW-REOPEN-01: the arrow container is a plain <div> (not a focus
      // sink), and the input-container pointerdown handler deliberately returns
      // early for arrow targets (`_isArrowOrClearControlEvent`). Nothing then
      // prevents the browser's default pointerdown focus transfer, so pressing
      // the arrow (including slotted SVG/path) blurs the focused input and
      // moves focus to <body>. The input blur handler schedules a delayed
      // close; when the click handler reopens the popup, that schedule is still
      // live and, once the original input has lost focus to <body>, it closes
      // the freshly reopened popup. Preserve focus on the trigger at
      // pointerdown time, exactly like the clear control and option paths do.
      // The click handler below remains the sole owner of open/close intent.
      // Primary button only; middle/right buttons and non-primary pointers
      // fall through unchanged.
      bindings.push({ target: this._arrowContainer, type: 'pointerdown', listener: (event: PointerEvent) => {
        if (this._config.enabled && event.button === 0) {
          event.preventDefault();
        }
      } });
      this._boundArrowClick = (e: Event) => {
        e.stopPropagation();
        e.preventDefault();

        // delegate to the existing open/close helpers so we don't accidentally
        // drift out of sync with the logic in those methods (focus, events,
        // scroll-to-selected, etc.)
        if (this._state.isOpen && this._config.selection.toggleOnTriggerClick !== false) {
          this._handleClose();
        } else if (!this._state.isOpen) {
          this._handleOpen('pointer');
        }
      };
      bindings.push({ target: this._arrowContainer, type: 'click', listener: this._boundArrowClick });
    }

    if (this._clearControl) {
      const clearControl = this._clearControl;
      bindings.push({ target: clearControl, type: 'pointerdown', listener: (e) => {
        e.stopPropagation();
        e.preventDefault();
      } });

      bindings.push({ target: clearControl, type: 'click', listener: (e) => {
        e.stopPropagation();
        e.preventDefault();
        this._handleClearControlClick();
      } });
    }

    // Input container click - focus input and open dropdown
    // Prevent the original pointer event from bubbling/causing default focus behavior
    // which can interfere with option click handling when opening the dropdown
    bindings.push({ target: this._inputContainer, type: 'pointerdown', listener: (e: PointerEvent) => {
      // Prevent propagation to document click listener but do NOT preventDefault.
      // Allow default so browser events (click) on newly opened options still fire.
      // e.stopPropagation(); // BUG: By stopping propagation here, the document click listener doesn't see it, which is fine for not closing it. But be very careful.

      if (!this._config.enabled) return;
      if (this._isArrowOrClearControlEvent(e)) return;
      const target = e.target as HTMLElement | null;
      if (this._isPointerOnInputScrollbar(e)) {
        this._suppressNextOpenClick = true;
        return;
      }

      const isHorizontalMultiMode = this._config.selection.mode === 'multi'
        && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal';
      const enableHorizontalDrag = this._canUseHorizontalMultiScroll(target);

      if (enableHorizontalDrag && e.button === 0) {
        this._beginMultiScrollDrag(e);
        this._suppressNextOpenClick = false;
        e.preventDefault();
        return;
      }
      
      // If we clicked the container, but not the input itself, we must prevent default
      // otherwise the browser moves focus from our input to the body, immediately triggering blur.
      if (target && !target.matches('.select-input')) {
        e.preventDefault();
      }

      const clickedInput = Boolean(target && target.matches('.select-input'));

      if (
        this._state.isOpen &&
        this._config.selection.toggleOnTriggerClick !== false &&
        !isHorizontalMultiMode &&
        !enableHorizontalDrag &&
        !(clickedInput && this._config.searchable)
      ) {
        this._handleClose();
        return;
      }

      const wasClosed = !this._state.isOpen;
      if (wasClosed) {
        this._handleOpen('pointer');
      }

      // Focus the input (do not prevent default behavior for input itself)
      this._applyFocusIntent('input', 'input-container-trigger');

      // If we just opened the dropdown, transfer pointer capture to the
      // options container so the subsequent pointerup lands there instead of
      // staying with the input container (which would swallow the event).
      if (wasClosed && this._optionsContainer && typeof e.pointerId === 'number') {
        try {
          this._optionsContainer.setPointerCapture(e.pointerId);
        } catch (_err) {
          // Some browsers may throw if element is not yet "connected"; ignore
        }
      }
    } });

    bindings.push({ target: this._inputContainer, type: 'click', listener: (e: MouseEvent) => {
      const isHorizontalMultiMode = this._config.selection.mode === 'multi'
        && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal';

      if (!this._config.enabled || !isHorizontalMultiMode) {
        this._suppressNextOpenClick = false;
        this._multiScrollDrag.moved = false;
        return;
      }

      if (this._isArrowOrClearControlEvent(e)) {
        this._suppressNextOpenClick = false;
        this._multiScrollDrag.moved = false;
        return;
      }

      if (this._suppressNextOpenClick || this._multiScrollDrag.moved || this._isPointerOnInputScrollbar(e)) {
        this._suppressNextOpenClick = false;
        this._multiScrollDrag.moved = false;
        return;
      }

      this._suppressNextOpenClick = false;
      this._multiScrollDrag.moved = false;

      if (!this._state.isOpen) {
        this._handleOpen('pointer');
      }

      this._applyFocusIntent('input', 'input-container-activation');
    } });

    bindings.push({ target: this._inputContent, type: 'pointermove', listener: (e: PointerEvent) => {
      this._updateMultiScrollDrag(e);
    } });

    bindings.push({ target: this._inputContent, type: 'pointerup', listener: (e: PointerEvent) => {
      this._endMultiScrollDrag(e.pointerId);
    } });

    bindings.push({ target: this._inputContent, type: 'pointercancel', listener: (e: PointerEvent) => {
      this._endMultiScrollDrag(e.pointerId);
    } });

    bindings.push({ target: this._inputContent, type: 'wheel', options: { passive: false }, listener: (e: WheelEvent) => {
      if (
        this._config.selection.mode === 'multi'
        && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal'
      ) {
        const primaryDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (primaryDelta !== 0) {
          this._noteChipRemovalScrollUserIntent();
          this._inputContent.scrollLeft += primaryDelta;
        }
        e.preventDefault();
      }
    } });

    
    // Input container click - prevent event from reaching document listener
    bindings.push({ target: this._container, type: 'click', listener: (e) => {
      e.stopPropagation();
    } });
    
    // Input focus/blur
    bindings.push({ target: this._input, type: 'focus', listener: () => {
      // Focus returned before a pending delayed blur close fired: invalidate it
      // so the reopen is never closed by a stale callback.
      this._blurCloseGeneration += 1;
      this._runEngineEffects(this._engine.dispatch({ type: 'FOCUS_GAINED' }));
      this._handleOpen();
    } });
    // When the input loses focus we normally close the dropdown, but
    // clicking an option will blur the input before the option's click
    // handler executes. To avoid the blur timer closing the dropdown
    // prematurely we use a short-lived flag that is set whenever we start
    // interacting with the options container. The close callback checks this
    // flag and skips closing if the user is about to click an option.
    bindings.push({ target: this._input, type: 'blur', listener: (e) => {
      this._runEngineEffects(this._engine.dispatch({ type: 'FOCUS_LOST' }));
      const related = (e as FocusEvent).relatedTarget as Node | null;
      if (this._isFocusWithinComponent(related)) {
        return;
      }

      // Delay to allow option click/focus transitions. The blur may be
      // superseded by a refocus/reopen before this fires; a generation token
      // makes a stale callback a no-op (see _blurCloseGeneration).
      const blurGeneration = ++this._blurCloseGeneration;
      this._setLifecycleTimeout(() => {
        if (blurGeneration !== this._blurCloseGeneration) {
          // Focus returned (or another blur superseded this callback).
          return;
        }
        if (this._suppressBlurClose) {
          // another pointerdown inside options is in progress; keep open
          return;
        }
        if (this._isFocusWithinComponent(this._shadow.activeElement as Node | null)) {
          return;
        }

        this._handleClose('blur');
      }, 150);
    } });
    
    // Input search
    bindings.push({ target: this._input, type: 'input', listener: (e) => {
      if (!this._config.searchable) return;
      const query = (e.target as HTMLInputElement).value;
      this._chipPresenter.clearDismissedInput();
      this._handleSearch(query);
    } });

    const findOptionElement = (event: Event): Element | null => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      for (const node of path) {
        if (!(node instanceof Element)) continue;
        if (node.matches('select-option[data-sm-index], [data-sm-selectable][data-sm-index], [data-selectable][data-index]')) {
          return node;
        }
      }
      return null;
    };

    const resolveOptionRecord = (event: Event, option = findOptionElement(event)) => {
      if (!option) return null;

      const index = Number(option.getAttribute('data-sm-index') ?? option.getAttribute('data-index'));
      if (!Number.isSafeInteger(index) || index < 0) return null;
      this._ensureRegistryCurrent();
      const record = this._getRecordByIndex(index);
      return record ? { option, record } : null;
    };

    // Option presses happen inside the options container, which is a sibling of
    // the input container. Without preventing the default mousedown focus
    // transition, the browser moves focus from the focused input to <body>,
    // firing the input blur. The delayed blur-close then races the 150ms
    // suppress flag; under slow frames (heavily loaded CI) the flag expires
    // first and the popup closes spuriously mid multi-select interaction
    // (Issue #143 / #169). Preventing the default keeps focus on the input and
    // removes the race entirely. The delegated click still selects the option;
    // wheel/scroll on the list is unaffected.
    bindings.push({ target: this._optionsContainer, type: 'pointerdown', listener: (event) => {
      this._suppressBlurClose = true;
      this._setLifecycleTimeout(() => {
        this._suppressBlurClose = false;
      }, 150); // Increased timeout to ensure click finishes before blur checks

      // Preserve input focus for pointer interaction with an option. Primary
      // button only; secondary buttons and non-option targets fall through.
      // This mirrors the input-container pointerdown guard that stops focus
      // moving to <body> when the container (not the input) is pressed.
      if (event.button === 0 && findOptionElement(event)) {
        event.preventDefault();
      }

      const option = findOptionElement(event);
      if (!option?.matches('[aria-disabled="true"], .smilodon-option--disabled, .disabled')) return;
      const resolved = resolveOptionRecord(event, option);
      if (!resolved || !resolved.record.disabled) return;
      if (this._getDisabledOptionBehavior().selectable) return;
      event.preventDefault();
    } });

    // Delegated click listener for improved event handling (robust across shadow DOM)
    const handleOptionEvent = (e: MouseEvent | PointerEvent) => {
      const resolved = resolveOptionRecord(e);
      if (!resolved) return;

      const behavior = this._getDisabledOptionBehavior();
      if (resolved.record.disabled && !behavior.selectable) {
        e.preventDefault();
        if (behavior.closeOnClick) this._handleClose('disabled-option-click');
        return;
      }

      this._selectOption(resolved.record.index, {
        shiftKey: (e as MouseEvent).shiftKey,
        toggleKey: (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey,
      });
    };

    bindings.push({ target: this._optionsContainer, type: 'click', listener: handleOptionEvent });
    
    // Keyboard navigation
    bindings.push({ target: this._input, type: 'keydown', listener: (e: KeyboardEvent) => this._handleKeydown(e) });

    this._interactiveEvents.bind(bindings);
  }

  private _initializeObservers(): void {
    // Disconnect existing observer if any
    if (this._intersectionObserver) {
      this._intersectionObserver.disconnect();
      this._intersectionObserver = undefined;
    }

    if (this._dataLoadingConfig.protocol === 'acknowledged'
      && (!this._dataRequestCoordinator || !this._acknowledgedReady)) return;

    // Intersection observer for infinite scroll
    if (this._config.infiniteScroll.enabled) {
      const acknowledged = Boolean(
        this._dataRequestCoordinator && this._dataLoadingConfig.protocol === 'acknowledged',
      );
      if (acknowledged && typeof IntersectionObserver === 'undefined') return;

      let observer: IntersectionObserver;
      try {
        observer = new IntersectionObserver(
          (entries) => {
            if (this._intersectionObserver !== observer) return;
            entries.forEach((entry) => {
              if (acknowledged) {
                if (!this._acknowledgedReady || !this.isConnected || entry.target !== this._loadMoreTrigger) return;
                if (!entry.isIntersecting) {
                  this._dataRequestCoordinator?.setSentinelIntersecting(false);
                  return;
                }
                if (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling) return;
                const actions = this._dataRequestCoordinator?.setSentinelIntersecting(true) ?? [];
                this._dispatchAcknowledgedActions(actions);
                return;
              }

              if (entry.isIntersecting && !this._state.isBusy) {
                this._loadMoreItems();
              }
            });
          },
          acknowledged
            ? { root: this._optionsContainer, threshold: 0.1 }
            : { threshold: 0.1 },
        );
        this._intersectionObserver = observer;
      } catch (error) {
        this._intersectionObserver = undefined;
        if (!acknowledged) throw error;
      }
    }
  }

  private async _loadInitialSelectedItems(): Promise<void> {
    if (!this._config.serverSide.fetchSelectedItems || !this._config.serverSide.initialSelectedValues) {
      return;
    }
    // Display-only resolution: no render/emit/scroll (the connect path renders
    // after all initial loads settle).
    await this._selectedResolver.resolve(this._config.serverSide.initialSelectedValues, {
      context: 'initial selected items',
      render: false,
      updateInputDisplay: true,
      emitChange: false,
      scrollToSelected: false,
    });
  }

  /**
   * Materialize fetched selected items into the registry and request selection
   * replacement (which performs the SelectedRecordCache retention ordering).
   * Called by the resolver so this collaborator doesn't depend on registry
   * internals; the resolver only sequences the lifecycle around it.
   */
  private _buildSelectedRegistryAndReplace(items: unknown[], context: string): void {
    const fetchedRegistry = createItemRegistry(items, this._itemAdapter, {
      duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
    });
    this._requestSelectionReplacement(fetchedRegistry.records, 'external-value-sync', context);
  }

  private _runEngineEffects(effects: ReturnType<SelectEngineBridge['dispatch']>): void {
    this._effectRunner.run(effects, {
      focusTrigger: () => {
        this._applyFocusIntent('input', 'engine-focus-trigger');
      },
      syncAria: () => {
        this._syncPopupAria();
      },
    });
  }

  private _syncPopupAria(): void {
    if (!this._input) return;
    this._syncComboboxAccessibility();
  }

  private _syncComboboxAccessibility(): void {
    if (!this._input || !this._engine || !this._state) return;

    const accessibilityState = deriveAccessibilityState(this._engine.state, {
      searchable: this._config.searchable,
      readonly: !this._config.searchable,
      invalid: this._hasError,
      label: {
        ariaLabel: this.getAttribute('aria-label')?.trim() || null,
        ariaDescription: this.getAttribute('aria-description')?.trim() || null,
      },
      errorMessage: this._errorMessage,
      errorDescriptionId: this._hasError && this._errorMessage ? this._errorDescription?.id ?? null : null,
    });
    const effects = computeAccessibilityEffects(accessibilityState, {
      controlsId: this._dropdown?.id || null,
      optionKeys: [],
    }).filter((effect) => effect.type === 'SYNC_COMBOBOX_ARIA');

    applyAccessibilityEffects(effects, {
      combobox: this._input,
      getOptionByKey: (key) => {
        if (!this._state.isOpen) return null;
        const index = this._itemRegistry.keyToIndex.get(key);
        return index === undefined ? null : this._getOptionElementByIndex(index);
      },
    });
    this._chipPresenter.refreshMeasurements();
  }

  private _getSelectedLabelForTrigger(trigger: HTMLElement): string | null {
    const entries = this._getSelectedEntries();
    if (trigger === this._input) {
      if (this._config.selection.mode !== 'single') return null;
      const item = entries[0]?.item;
      if (item === undefined) return null;
      const label = this._getItemLabel(item);
      return this._input.value === label ? label : null;
    }

    if (!trigger.classList.contains('selection-badge-label')) return null;
    const key = this._selectedLabelKeys.get(trigger);
    if (key === undefined) return null;
    const entry = entries.find((candidate) => candidate.key === key);
    if (!entry) return null;
    const label = this._getItemLabel(entry.item);
    return trigger.textContent === label ? label : null;
  }

  private _isSelectedLabelTruncated(trigger: HTMLElement): boolean {
    if (!trigger.isConnected) return false;
    return trigger.clientWidth > 0 && trigger.scrollWidth > trigger.clientWidth + 1;
  }

  private _getSelectedLabelTooltipContent(trigger: HTMLElement): SelectedLabelTooltipContent | null {
    if (trigger === this._input && this._config.searchable) {
      const visibleText = this._input.value;
      const pendingQuery = this._acknowledgedPendingSearchQuery;
      const committedQuery = this._state.searchQuery;
      const isPendingQuery = pendingQuery !== null && pendingQuery.length > 0 && visibleText === pendingQuery;
      const isCommittedQuery = committedQuery.length > 0 && visibleText === committedQuery;
      if (visibleText.length > 0 && (isPendingQuery || isCommittedQuery)) {
        return { kind: 'search-query', text: visibleText };
      }
    }

    const selectedLabel = this._getSelectedLabelForTrigger(trigger);
    return selectedLabel === null ? null : { kind: 'selected-label', text: selectedLabel };
  }

  private _isSelectedLabelTooltipContentTruncated(
    trigger: HTMLElement,
    content: SelectedLabelTooltipContent,
  ): boolean {
    if (trigger !== this._input) return this._isSelectedLabelTruncated(trigger);
    if (!trigger.isConnected || !content.text) return false;

    const style = getComputedStyle(this._input);
    const measure = this._selectedLabelTooltipTextMeasure;
    measure.textContent = content.text;
    const mirroredProperties = [
      'font',
      'font-family',
      'font-size',
      'font-style',
      'font-weight',
      'font-stretch',
      'font-variant',
      'font-kerning',
      'font-feature-settings',
      'font-variation-settings',
      'letter-spacing',
      'word-spacing',
      'text-transform',
      'direction',
      'unicode-bidi',
    ];
    for (const property of mirroredProperties) {
      const value = style.getPropertyValue(property);
      if (value) measure.style.setProperty(property, value);
    }

    const contentWidth = measure.getBoundingClientRect().width;
    const inputStyle = style;
    const horizontalPadding = Number.parseFloat(inputStyle.paddingLeft) + Number.parseFloat(inputStyle.paddingRight);
    const textIndent = Number.parseFloat(inputStyle.textIndent) || 0;
    const availableWidth = this._input.clientWidth - (Number.isFinite(horizontalPadding) ? horizontalPadding : 0) - textIndent;
    return availableWidth > 0 && contentWidth > availableWidth + 1;
  }

  private _isSelectedLabelVisibleInViewport(trigger: HTMLElement): boolean {
    if (!trigger.classList.contains('selection-badge-label')) return true;
    const viewport = this._inputContent;
    const triggerRect = trigger.getBoundingClientRect();
    const viewportRect = viewport.getBoundingClientRect();
    // DOM-only test environments do not calculate layout rectangles. Leave
    // visibility indeterminate there; browser measurement handles real layout.
    if (triggerRect.width === 0 && triggerRect.height === 0
      && viewportRect.width === 0 && viewportRect.height === 0) return true;
    const left = viewportRect.left + viewport.clientLeft;
    const top = viewportRect.top + viewport.clientTop;
    const right = left + viewport.clientWidth;
    const bottom = top + viewport.clientHeight;
    return triggerRect.right > left && triggerRect.left < right
      && triggerRect.bottom > top && triggerRect.top < bottom;
  }


  // W1-R12A: whether the input is a tooltip observation target. Faithful to the
  // former `_observeSelectedLabelTooltipTargets` predicate.
  private _shouldObserveSelectedLabelTooltipInput(): boolean {
    const hasSingleSelection = this._config.selection.mode === 'single'
      && this._getSelectedEntries().length > 0;
    const inputContent = this._getSelectedLabelTooltipContent(this._input);
    return hasSingleSelection || inputContent?.kind === 'search-query';
  }

  private _syncListboxAccessibility(): void {
    if (!this._dropdown || !this._engine || !this._state) return;

    const derivedState = deriveAccessibilityState(this._engine.state, {
      label: { ariaLabel: this.getAttribute('aria-label')?.trim() || null },
    });
    const accessibilityState = {
      ...derivedState,
      // The component's existing busy lifecycle is not yet mirrored to engine dataStatus.
      // Host presentation busy is additive only for the accepted acknowledged
      // protocol; legacy host attributes remain inert for listbox semantics.
      busy: this._state.isBusy || (
        this._dataLoadingConfig.protocol === 'acknowledged'
        && this.getAttribute('aria-busy') === 'true'
      ),
    };
    const effects = computeAccessibilityEffects(accessibilityState, {
      controlsId: this._dropdown.id || null,
      optionKeys: [],
    }).filter((effect) => effect.type === 'SYNC_LISTBOX_ARIA');

    applyAccessibilityEffects(effects, { listbox: this._dropdown });
  }

  /**
   * Sync option ARIA (`role`/`aria-selected`/`aria-disabled`) for rendered rows.
   *
   * SM-202 B2 — when `targets` is supplied, only those rows are scanned and
   * synced (used by the chunked render path to sync just the chunk it appended).
   * Without `targets` the whole options container is scanned, as before.
   */
  private _syncRenderedOptionAccessibility(targets?: ArrayLike<Element>): void {
    if (!this._optionsContainer || !this._engine || !this._state) return;

    const optionTargets = new Map<SelectKey, HTMLElement>();
    const collect = (option: Element): void => {
      if (!(option instanceof HTMLElement)) return;
      if (!option.hasAttribute('data-index')) return;
      const index = Number(option.getAttribute('data-index'));
      if (!Number.isFinite(index)) return;
      const key = this._itemRegistry.indexToKey.get(index);
      if (key !== undefined) optionTargets.set(key, option);
    };
    if (targets) {
      Array.from(targets).forEach(collect);
    } else {
      this._optionsContainer.querySelectorAll<HTMLElement>('[data-index]').forEach(collect);
    }
    if (optionTargets.size === 0) return;

    const effects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
      controlsId: this._dropdown?.id || null,
      optionKeys: [...optionTargets.keys()],
    }).filter((effect) => effect.type === 'SYNC_OPTION_ARIA');

    applyAccessibilityEffects(effects, {
      getOptionByKey: (key) => optionTargets.get(key) ?? null,
    });
  }

  private _applyFocusIntent(
    target: 'input' | 'clear-button' | 'active-option' | 'none',
    reason: string,
    focusTarget?: HTMLElement | null,
  ): void {
    const effects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
      optionKeys: [],
      focusIntents: [{ target, reason }],
    }).filter((effect) => effect.type === 'FOCUS_INTENT');

    applyAccessibilityEffects(effects, {
      focusTargets: {
        input: target === 'input' ? this._input : null,
        clearButton: target === 'clear-button' ? this._clearControl : null,
        getActiveOption: () => target === 'active-option' ? focusTarget ?? null : null,
      },
    }, { applyFocus: true });
  }

  private _handleOpen(intent: 'pointer' | 'default' = 'default'): void {
    if (!this._config.enabled) {
      this._runEngineEffects(this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: true }));
      return;
    }
    if (this._state.isOpen) return;

    // close any other open selects before proceeding
    EnhancedSelect._instances.forEach(inst => {
      if (inst !== this) inst._handleClose();
    });

    const effects = this._engine.dispatch({ type: 'OPEN_REQUEST' });
    if (!effects.some((effect) => effect.type === 'POPUP_OPENED')) return;
    this._runEngineEffects(effects);

    // Reopening during exit cancels the old finish callback and restores interactivity.
    this._popupPresentation.presentOpen();
    this._markOpenStart();
    this._scrollToSelectedConfigAtOpen = { ...this._config.scrollToSelected };
    this._openOptionsViewportAnchor = this._scrollToSelectedConfigAtOpen.onOpen === 'preserve'
      ? (this._closedOptionsViewportAnchor ?? this._captureOptionsViewportAnchor())
      : null;
    this._closedOptionsViewportAnchor = null;
    this._selectedOptionsConfigAtOpen = { ...this._config.selectedOptions };
    this._selectedOptionsSelectionAtOpen = this._config.selectedOptions.placement === 'selected-first'
      ? new Set(this._engine.state.selectedKeys)
      : null;
    this.setAttribute('data-open', 'true');
    this._liftStackingAncestors();
    this._updateArrowRotation();

    // Pointer opening must not turn the previous selection or stale active key
    // into a synthetic hover-like highlight. Clear engine identity before the
    // options are rendered so built-in and custom renderers share the same state.
    if (intent === 'pointer') {
      this._dispatchActiveKey(null, 'open', 'pointer dropdown open');
    }

    // Render options when opening
    this._renderOptions();
    this._syncDropdownPlacement();
    if (intent !== 'pointer') this._setInitialActiveOption();

    this._emit('open', {});
    this._config.callbacks.onOpen?.();
    this._announce('Options expanded');

    this._scheduleOpenSelectedScroll();
  }

  private _handleClose(reason: CloseReason = 'programmatic'): void {
    if (this._state.isOpen) {
      this._closedOptionsViewportAnchor = this._captureOptionsViewportAnchor();
    }
    const effects = this._engine.dispatch({ type: 'CLOSE_REQUEST', reason });
    if (!effects.some((effect) => effect.type === 'POPUP_CLOSED')) return;

    this._cancelOpenSelectedScroll();
    this._selectedOptionsSelectionAtOpen = null;

    this.removeAttribute('data-open');
    this._restoreLiftedAncestors();
    this._popupGeometry.applyPlacementAttribute();
    this._updateArrowRotation();
    // Engine + ARIA close immediately. Only the visual panel waits for exit.
    this._runEngineEffects(effects);
    this._popupPresentation.beginExit(reason === 'disconnect' || !this.isConnected);

    this._emit('close', {});
    this._config.callbacks.onClose?.();
    this._announce('Options collapsed');
  }

  /**
   * Defer the one automatic selected-option positioning operation until the
   * dropdown's own entrance geometry has settled. Logical active/ARIA state
   * remains synchronous in _setInitialActiveOption().
   *
   * W1-R11A: the deferred operation lifecycle (generation, entrance-settling
   * scheduling, user-interaction/scroll cancellation, bounded cleanup) is owned
   * by the OpenSelectedScrollController. This method only supplies the current
   * opening config and delegates.
   */
  private _scheduleOpenSelectedScroll(): void {
    this._openSelectedScroll.schedule({
      enabled: this._scrollToSelectedConfigAtOpen.enabled,
      onOpen: this._scrollToSelectedConfigAtOpen.onOpen,
    });
  }

  private _cancelOpenSelectedScroll(): void {
    this._openSelectedScroll.cancel();
  }

  /** Executes the deferred scroll target in the current open-selected operation. */
  private _runOpenSelectedScroll(onOpen: ScrollToSelectedConfig['onOpen']): void {
    if (onOpen === 'preserve') {
      this._restorePreservedOptionsViewport();
    } else {
      this._scrollToSelected({
        onlyIfNeeded: onOpen === 'reveal',
        setActive: false,
        config: this._scrollToSelectedConfigAtOpen,
      });
    }
  }

  private _captureOptionsViewportAnchor(): OptionsViewportAnchor {
    const scroller = this._optionsContainer;
    const scrollTop = scroller.scrollTop;
    const order = this._renderPlan.filteredKeys.slice();
    const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
    const viewportBottom = viewportTop + scroller.clientHeight;
    const visible = Array.from(scroller.querySelectorAll<HTMLElement>('[data-sm-selectable], [data-selectable]'))
      .map((option) => ({ option, rect: option.getBoundingClientRect() }))
      .filter(({ rect }) => rect.height > 0 && rect.bottom > viewportTop && rect.top < viewportBottom)
      .sort((left, right) => left.rect.top - right.rect.top)[0];

    if (visible) {
      const sourceIndex = Number(visible.option.getAttribute('data-sm-index') ?? visible.option.getAttribute('data-index'));
      const key = Number.isInteger(sourceIndex) ? this._itemRegistry.indexToKey.get(sourceIndex) ?? null : null;
      if (key !== null) {
        return { key, offset: visible.rect.top - viewportTop, scrollTop, order };
      }
    }

    const anchorVirtualizer = this._guarded.virtualizerInstance;
    if (anchorVirtualizer && order.length > 0
      && typeof anchorVirtualizer.computeWindow === 'function') {
      const viewportHeight = this._resolveGuardedViewportHeight();
      const index = anchorVirtualizer.computeWindow(scrollTop, viewportHeight).startIndex;
      const key = order[index] ?? null;
      if (key !== null) {
        return {
          key,
          offset: anchorVirtualizer.cumulativeOffset(index) - scrollTop,
          scrollTop,
          order,
        };
      }
    }

    return { key: null, offset: 0, scrollTop, order };
  }

  /** Restore the previous visible option only when this opening changed order. */
  private _restorePreservedOptionsViewport(): void {
    const anchor = this._openOptionsViewportAnchor;
    this._openOptionsViewportAnchor = null;
    if (!anchor) return;

    const nextOrder = this._renderPlan.filteredKeys;
    const nextPositionByKey = new Map(nextOrder.map((key, index) => [key, index]));
    const orderChanged = anchor.order.some((key, oldIndex) => {
      const nextIndex = nextPositionByKey.get(key);
      return nextIndex !== undefined && nextIndex !== oldIndex;
    });
    if (!orderChanged) return;

    const scroller = this._optionsContainer;
    const viewportHeight = this._resolveGuardedViewportHeight() || scroller.clientHeight;
    let targetScrollTop: number | null = null;
    if (anchor.key !== null) {
      const displayIndex = this._renderPlan.displayIndexByKey.get(anchor.key);
      if (displayIndex !== undefined) {
        const sourceIndex = this._renderPlan.sourceIndexByKey.get(anchor.key);
        const option = sourceIndex === undefined ? null : this._getOptionElementByIndex(sourceIndex);
        const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
        const optionTop = option?.getBoundingClientRect().top;
        if (option && option.getBoundingClientRect().height > 0 && Number.isFinite(optionTop)) {
          targetScrollTop = scroller.scrollTop + optionTop! - viewportTop - anchor.offset;
        } else if (this._guarded.virtualizerInstance) {
          targetScrollTop = this._guarded.virtualizerInstance.cumulativeOffset(displayIndex) - anchor.offset;
        }
      }
    }

    if (targetScrollTop === null) targetScrollTop = anchor.scrollTop;
    let maxScrollTop = Number.POSITIVE_INFINITY;
    if (this._guarded.virtualizerInstance) {
      maxScrollTop = Math.max(0,
        this._guarded.virtualizerInstance.cumulativeOffset(nextOrder.length) - viewportHeight);
    } else if (scroller.scrollHeight > 0 && scroller.clientHeight > 0) {
      maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    }
    targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
    if (Math.abs(targetScrollTop - scroller.scrollTop) < 1) return;

    // The coordinator owns this single restoration write. The virtualizer may
    // update its mounted window in response, but it must not issue a second
    // physical positioning correction for this transaction.
    this._guarded.setScrollTop(targetScrollTop);
    scroller.scrollTop = targetScrollTop;
  }

  /** Used only when Element.getAnimations() is unavailable. */
  private _getDropdownEntranceFallbackDurationMs(): number {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
    const style = getComputedStyle(this._dropdown);
    const parseTime = (value: string): number => {
      const trimmed = value.trim();
      const parsed = Number.parseFloat(trimmed);
      if (!Number.isFinite(parsed)) return 0;
      return trimmed.endsWith('ms') ? parsed : trimmed.endsWith('s') ? parsed * 1000 : 0;
    };
    const animationDurations = style.animationDuration.split(',');
    const animationDelays = style.animationDelay.split(',');
    const animationIterations = style.animationIterationCount.split(',');
    const maxAnimation = Math.max(0, ...animationDurations.map((duration, index) => {
      const count = Number.parseFloat(animationIterations[index % animationIterations.length] ?? '1');
      if (!Number.isFinite(count)) return 0;
      return parseTime(duration)
        * Math.max(0, count)
        + parseTime(animationDelays[index % animationDelays.length] ?? '0s');
    }));
    const transitionDurations = style.transitionDuration.split(',');
    const transitionDelays = style.transitionDelay.split(',');
    const maxTransition = Math.max(0, ...transitionDurations.map((duration, index) =>
      parseTime(duration) + parseTime(transitionDelays[index % transitionDelays.length] ?? '0s')
    ));
    return Math.min(10_000, Math.max(maxAnimation, maxTransition));
  }

  private _updateDropdownVisibility(): void {
    if (this._state.isOpen) {
      this.setAttribute('data-open', 'true');
      this._liftStackingAncestors();
      this._dropdown.style.display = 'block';
      this._syncDropdownPlacement();
    } else {
      this.removeAttribute('data-open');
      this._restoreLiftedAncestors();
      this._dropdown.style.display = 'none';
    }
    this._syncComboboxAccessibility();
  }

  private _liftStackingAncestors(): void {
    // R10C: stacking-context ancestor promotion owned by PopupGeometryCoordinator.
    this._popupGeometry.liftStackingAncestors();
  }

  private _restoreLiftedAncestors(): void {
    this._popupGeometry.restore();
  }

  private _updateArrowRotation(): void {
    if (this._arrowContainer) {
      const arrow = this._arrowContainer.querySelector('.dropdown-arrow');
      if (arrow) {
        if (this._state.isOpen) {
          arrow.classList.add('open');
        } else {
          arrow.classList.remove('open');
        }
      }
    }
  }

  private _isPerfEnabled(): boolean {
    return typeof globalThis !== 'undefined'
      && (globalThis as any).__SMILODON_DEV__ === true
      && typeof performance !== 'undefined'
      && typeof performance.mark === 'function'
      && typeof performance.measure === 'function';
  }

  private _perfMark(name: string): void {
    if (!this._isPerfEnabled()) return;
    performance.mark(name);
  }

  private _perfMeasure(name: string, start: string, end: string): void {
    if (!this._isPerfEnabled()) return;
    performance.measure(name, start, end);
    performance.clearMarks(start);
    performance.clearMarks(end);
    performance.clearMeasures(name);
  }

  private _markOpenStart(): void {
    if (!this._isPerfEnabled()) return;
    this._pendingFirstRenderMark = true;
    this._perfMark('smilodon-dropdown-open-start');
  }

  private _finalizePerfMarks(): void {
    if (!this._isPerfEnabled()) {
      this._pendingFirstRenderMark = false;
      this._pendingSearchRenderMark = false;
      return;
    }

    if (this._pendingFirstRenderMark) {
      this._pendingFirstRenderMark = false;
      this._perfMark('smilodon-first-render-complete');
      this._perfMeasure(
        'smilodon-dropdown-to-first-render',
        'smilodon-dropdown-open-start',
        'smilodon-first-render-complete'
      );
    }

    if (this._pendingSearchRenderMark) {
      this._pendingSearchRenderMark = false;
      this._perfMark('smilodon-search-render-complete');
      this._perfMeasure(
        'smilodon-search-to-render',
        'smilodon-search-input-last',
        'smilodon-search-render-complete'
      );
    }
  }

  /**
   * Filter items by search query (optimized hot path)
   * Uses for-loop with hoisted invariants for better performance
   */
  private _filterItemsByQuery(items: any[], query: string): any[] {
    // Early return for empty query
    if (!query?.trim()) return items;
    
    // PERF: Hoist invariants outside loop
    const lowerQuery = query.toLowerCase().trim();
    const getLabelFn = this._config.serverSide.getLabelFromItem 
      ?? ((item: any) => item?.label ?? item?.text ?? String(item));
    
    const results: any[] = [];
    const len = items.length;
    
    // PERF: for-loop instead of filter (no closure allocation)
    for (let i = 0; i < len; i++) {
      const item = items[i];
      if (item == null) continue;
      
      try {
        const label = getLabelFn(item);
        if (label == null) continue;
        
        const labelStr = String(label).toLowerCase();
        if (labelStr.includes(lowerQuery)) {
          results.push(item);
        }
      } catch (e) {
        // Silent fail for robustness with external data
        continue;
      }
    }
    
    return results;
  }

  private _handleSearch(query: string): void {
    // W1-R6A: acknowledged branches are owned by the request controller, which
    // preserves latest-wins coalescing, deferred re-dispatch and the local
    // acknowledged setQuery path. Legacy/local-only behavior stays below.
    if (this._acknowledged.handleSearchIntent(query)) return;

    const previousQuery = this._state.searchQuery;
    const queryPresenceChanged = Boolean(previousQuery) !== Boolean(query);

    this._state.searchQuery = query;
    this._syncClearControlState();
    if (queryPresenceChanged) this._chipPresenter.observeTargets();
    this._chipPresenter.refreshMeasurements();

    if (this._dataLoadingConfig.protocol === 'acknowledged') {
      // Local acknowledged search has no remote request, but pagination still
      // belongs to the coordinator's current query generation.
      this._acknowledged.dispatchLocalSearchQuery(query);
    }

    if (query.length > 0) {
      this._perfMark('smilodon-search-input-last');
      this._pendingSearchRenderMark = true;
    } else {
      this._pendingSearchRenderMark = false;
    }

    // Clear previous search timeout
    if (this._searchTimeout) {
      clearTimeout(this._searchTimeout);
    }

    // Search immediately - no debouncing for better responsiveness
    // Users expect instant feedback as they type
    this._state.isSearching = false;

    // Ensure dropdown is open when searching
    if (!this._state.isOpen) {
      this._handleOpen();
    } else {
      // Filter and render options immediately
      this._renderOptions();
    }

    // PERF: Use optimized filter function
    const filteredItems = this._filterItemsByQuery(this._state.loadedItems, query);
    const count = filteredItems.length;

    // Announce search results for accessibility
    const trimmedQuery = query.trim();
    if (trimmedQuery) {
      this._announce(`${count} result${count !== 1 ? 's' : ''} found for "${query}"`);
    }

    // Only notify if query or result count changed to prevent infinite loops
    if (query !== this._state.lastNotifiedQuery || count !== this._state.lastNotifiedResultCount) {
      this._state.lastNotifiedQuery = query;
      this._state.lastNotifiedResultCount = count;

      // Use setTimeout to avoid synchronous state updates during render
      this._setLifecycleTimeout(() => {
        this._emit('search', { query, results: filteredItems, count });
        this._config.callbacks.onSearch?.(query);
      }, 0);
    }
  }

  /**
   * True when `node` is a focus target owned by this component. Focus inside
   * the open shadow root is reported on `document.activeElement` as the host
   * (never as a descendant of the shadow root), so `ShadowRoot.contains()`
   * cannot be used to test it; `ShadowRoot.activeElement` reports the actual
   * focused element. `_container.contains` keeps working for light-DOM
   * descendants that render into the container in some adapters.
   */
  private _isFocusWithinComponent(node: Node | null): boolean {
    if (!node) return false;
    return this._shadow.contains(node) || this._container.contains(node);
  }

  private _handleKeydown(e: KeyboardEvent): void {
    const decision = resolveKeyboardIntent({
      key: e.key,
      modifiers: {
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
      },
      enabled: this._config.enabled,
      isOpen: this._state.isOpen,
      searchable: this._config.searchable === true,
      selectionMode: this._config.selection.mode,
      targetIsInput: e.target === this._input,
      tooltipVisible: !this._selectedLabelTooltip.hidden,
    });

    if (decision.stopPropagation) e.stopPropagation();
    if (decision.preventDefault) e.preventDefault();

    const intent = decision.intent;
    if (!intent) return;

    const toggleKey = e.ctrlKey || e.metaKey;
    const shiftKey = e.shiftKey;

    // W1-R11B: intent dispatch is owned by NavigationExecutor; the pre-execution
    // tooltip dismissal stays here (it is not a navigation effect). Native Space
    // is intentionally inert (the keydown was shielded from ancestors above).
    if (intent.type === 'dismiss-tooltip') {
      this._chipPresenter.dismiss();
      return;
    }
    this._navigationExecutor.execute(intent, { shiftKey, toggleKey });
  }

  // W1-R11B: boundary execution (first/last). Restored verbatim from the former
  // inline keydown switch case so navigation semantics are unchanged.
  private _handleBoundaryIntent(
    boundary: 'first' | 'last',
    opts: { shiftKey: boolean; toggleKey: boolean },
  ): void {
    const { shiftKey, toggleKey } = opts;
    if (this._usesSelectedFirstVisualOrder()) {
      this._moveToVisualBoundary(boundary, { shiftKey, toggleKey });
      return;
    }
    const selectableIndices = this._getSelectableOptionIndices();
    const targetIndex = boundary === 'first'
      ? selectableIndices[0]
      : selectableIndices[selectableIndices.length - 1];
    if (targetIndex === undefined) return;
    this._setActive(targetIndex);
    if (this._config.selection.mode === 'multi' && shiftKey) {
      const targetKey = this._itemRegistry.indexToKey.get(targetIndex);
      if (targetKey !== undefined) {
        this._selectKeyboardRange(this._rangeAnchorKey ?? targetKey, targetKey, { clear: !toggleKey });
      }
    }
  }

  // W1-R11B: activation execution. Restored verbatim from the former inline
  // keydown switch case so activation semantics are unchanged.
  private _handleActivateIntent(opts: { shiftKey: boolean; toggleKey: boolean }): void {
    const { shiftKey, toggleKey } = opts;
    const activeKey = this._engine.state.activeKey;
    const currentIndex = activeKey === null ? -1 : this._itemRegistry.keyToIndex.get(activeKey) ?? -1;
    if (currentIndex >= 0) {
      this._selectOption(currentIndex, { shiftKey, toggleKey, reason: 'keyboard' });
    }
  }

  private _moveActive(delta: number, opts?: { shiftKey?: boolean; toggleKey?: boolean }): void {
    if (this._usesSelectedFirstVisualOrder()) {
      const model = this._getVisualNavigationModel();
      if (model.selectableKeys.length === 0) return;
      const activeKey = this._engine.state.activeKey;
      const currentPosition = activeKey === null ? undefined : model.selectablePositionByKey.get(activeKey);
      // Load-more is only requested after movement reaches the actual visual end.
      if (delta === 1 && currentPosition === model.selectableKeys.length - 1 && this._requestKeyboardLoadMore()) return;
      const nextKey = resolveVisualMovement(model, activeKey, delta);
      if (nextKey === null) return;
      this._setActiveForVisualKey(nextKey);
      if (this._config.selection.mode === 'multi' && opts?.shiftKey) {
        const anchorKey = this._rangeAnchorKey ?? activeKey ?? nextKey;
        this._rangeAnchorKey = anchorKey;
        this._selectKeyboardRange(anchorKey, nextKey, { clear: !opts.toggleKey });
      }
      return;
    }

    const selectableIndices = this._getSelectableOptionIndices();
    if (selectableIndices.length === 0) return;

    const activeKey = this._engine.state.activeKey;
    const currentIndex = activeKey === null ? -1 : this._itemRegistry.keyToIndex.get(activeKey) ?? -1;
    const currentPosition = selectableIndices.indexOf(currentIndex);
    const basePosition = currentPosition >= 0
      ? currentPosition
      : delta >= 0
        ? -1
        : selectableIndices.length;
    // The final selectable option is the keyboard pagination boundary.
    // Keep the active option stable while the coordinator requests more data.
    if (
      delta === 1
      && currentPosition === selectableIndices.length - 1
      && this._requestKeyboardLoadMore()
    ) return;

    const nextPosition = Math.max(0, Math.min(selectableIndices.length - 1, basePosition + delta));
    const next = selectableIndices[nextPosition];
    this._setActive(next);

    if (this._config.selection.mode === 'multi' && opts?.shiftKey) {
      const nextKey = this._itemRegistry.indexToKey.get(next);
      if (nextKey === undefined) return;
      const anchorKey = this._rangeAnchorKey ?? (currentIndex >= 0 ? this._itemRegistry.indexToKey.get(currentIndex) : undefined) ?? nextKey;
      this._rangeAnchorKey = anchorKey;
      this._selectKeyboardRange(anchorKey, nextKey, { clear: !opts?.toggleKey });
    }
  }

  private _usesSelectedFirstVisualOrder(): boolean {
    return this._selectedOptionsConfigAtOpen.placement === 'selected-first';
  }

  private _getVisualNavigationModel(): VisualNavigationModel<SelectKey> {
    this._ensureRegistryCurrent();
    return createVisualNavigationModel(this._renderPlan.filteredKeys, (key) => {
      const record = this._itemRegistry.keyToRecord.get(key);
      if (!record || record.disabled) return false;
      const option = this._getOptionElementByIndex(record.index);
      return option?.getAttribute('aria-disabled') !== 'true';
    });
  }

  private _setActiveForVisualKey(
    key: SelectKey,
    reason: ActiveReason = 'keyboard',
    options: { scroll?: boolean } = {},
  ): void {
    const sourceIndex = this._renderPlan.sourceIndexByKey.get(key)
      ?? this._itemRegistry.keyToIndex.get(key);
    if (sourceIndex === undefined) return;
    this._setActive(sourceIndex, reason, options);
  }

  private _moveToVisualBoundary(
    boundary: 'first' | 'last',
    opts?: { shiftKey?: boolean; toggleKey?: boolean },
  ): void {
    const model = this._getVisualNavigationModel();
    const targetKey = resolveVisualBoundary(model, boundary);
    if (targetKey === null) return;
    const currentKey = this._engine.state.activeKey;
    this._setActiveForVisualKey(targetKey);
    if (this._config.selection.mode === 'multi' && opts?.shiftKey) {
      const anchorKey = this._rangeAnchorKey ?? currentKey ?? targetKey;
      this._rangeAnchorKey = anchorKey;
      this._selectKeyboardRange(anchorKey, targetKey, { clear: !opts.toggleKey });
    }
  }

  private _selectKeyboardRange(
    anchorKey: SelectKey,
    targetKey: SelectKey,
    opts?: { clear?: boolean; reason?: SelectionReason },
  ): void {
    if (this._usesSelectedFirstVisualOrder()) {
      const model = this._getVisualNavigationModel();
      const resolvedAnchor = model.selectablePositionByKey.has(anchorKey) ? anchorKey : targetKey;
      this._rangeAnchorKey = resolvedAnchor;
      this._selectVisualRange(resolvedAnchor, targetKey, opts);
      return;
    }
    const start = this._itemRegistry.keyToIndex.get(anchorKey);
    const end = this._itemRegistry.keyToIndex.get(targetKey);
    if (start !== undefined && end !== undefined) this._selectRange(start, end, opts);
  }

  private _selectVisualRange(
    anchorKey: SelectKey,
    targetKey: SelectKey,
    opts?: { clear?: boolean; reason?: SelectionReason },
  ): void {
    if (this._config.selection.mode !== 'multi') return;
    this._ensureRegistryCurrent();
    const model = this._getVisualNavigationModel();
    const rangeKeys = resolveVisualRange(model, anchorKey, targetKey);
    if (rangeKeys.length === 0) return;
    const selectedEntries = this._getSelectedEntries();
    const entries = opts?.clear
      ? selectedEntries.filter((entry) => !this._itemRegistry.keyToRecord.has(entry.key))
      : selectedEntries;
    for (const key of rangeKeys) {
      const record = this._itemRegistry.keyToRecord.get(key);
      if (!record || this._isOptionSelectionBlocked(record.item)) continue;
      entries.push(record);
    }
    this._requestSelectionReplacement(entries, opts?.reason ?? 'keyboard', 'select visual range');
    this._pendingChangeProvenance = { reason: opts?.reason ?? 'keyboard' };
    this._renderOptions();
    this._updateInputDisplay();
    const target = this._itemRegistry.keyToRecord.get(targetKey);
    const selectDetail = target ? this._getSelectEventDetail(target) : null;
    if (selectDetail) this._emit('select', selectDetail);
    this._emitChange();
    this._announce(`${this._state.selectedIndices.size} items selected`);
    if (selectDetail) this._config.callbacks.onSelect?.(selectDetail);
  }

  /** Return true only when boundary navigation is held for an in-flight/new page. */
  private _requestKeyboardLoadMore(): boolean {
    if (
      !this._state.isOpen
      || !this._config.infiniteScroll.enabled
      || this._dataLoadingConfig.protocol !== 'acknowledged'
      || !this._dataRequestCoordinator
      || !this._acknowledgedReady
    ) return false;

    if (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling) return true;
    const snapshot = this._dataRequestCoordinator.getSnapshot();
    if (!snapshot.connected) return false;
    if (snapshot.busy) return true;
    if (
      !snapshot.hasMore
      || snapshot.error !== null
      || snapshot.resourceLimit !== null
      || (snapshot.status !== 'succeeded' && snapshot.status !== 'empty')
    ) return false;

    // Delegate identity, pagination, and in-flight protection to the coordinator.
    const actions = this._dataRequestCoordinator.requestLoadMore('manual');
    if (actions.length === 0) return false;
    this._dispatchAcknowledgedActions(actions);
    return true;
  }

  private _setActive(
    index: number,
    reason: ActiveReason = 'keyboard',
    options: { scroll?: boolean } = {},
  ): void {
    this._ensureRegistryCurrent();
    const record = this._getRecordByIndex(index);
    let option = this._getOptionElementByIndex(index);
    if (!option && record && this._guarded.hasVirtualizer) {
      this._materializeGuardedVirtualKey(record.key);
      option = this._getOptionElementByIndex(index);
    }
    if (!record || record.disabled || !option || option.getAttribute('aria-disabled') === 'true') {
      return;
    }

    if (reason === 'keyboard' || reason === 'search') {
      this._keyboardActiveChangeGeneration += 1;
      this._cancelOpenSelectedScroll();
    }

    const previousIndex = this._state.activeIndex;
    this._dispatchActiveKey(record.key, reason, 'set active');
    if (this._state.activeIndex !== index) return;

    // Clear previous active state
    if (previousIndex >= 0 && previousIndex !== index) {
      const prevOption = this._getOptionElementByIndex(previousIndex);
      if (prevOption) {
        // Check if it's a custom SelectOption or a lightweight DOM element
        if ('setActive' in prevOption && typeof (prevOption as any).setActive === 'function') {
          (prevOption as SelectOption).setActive(false);
        } else {
          this._syncCustomOptionActiveClasses(prevOption, false);
        }
      }
    }
    
    // Set new active state
    if (option) {
      // Check if it's a custom SelectOption or a lightweight DOM element
      if ('setActive' in option && typeof (option as any).setActive === 'function') {
        (option as SelectOption).setActive(true);
      } else {
        this._syncCustomOptionActiveClasses(option, true);
      }
      
      if (options.scroll !== false && typeof option.scrollIntoView === 'function') {
        option.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      
      // Announce position for screen readers
      const total = this._state.loadedItems.length;
      this._announce(`Item ${index + 1} of ${total}`);
      
      // Update aria-activedescendant using the actual option id when available
      this._syncLegacyActiveAria();
    }
  }

  private _getOptionElementByIndex(index: number): HTMLElement | null {
    return this._optionsContainer.querySelector(`[data-index="${index}"]`) as HTMLElement | null;
  }

  private _getSelectableOptions(): HTMLElement[] {
    // Filter out group headers and other non-selectable elements
    // Only return elements with data-index or data-sm-selectable attributes
    return Array.from(this._optionsContainer.children).filter((child) => {
      return (child.hasAttribute('data-index') || child.hasAttribute('data-sm-selectable'))
        && child.getAttribute('aria-disabled') !== 'true';
    }) as HTMLElement[];
  }

  private _getSelectableOptionIndices(): number[] {
    if (this._guarded.hasVirtualizer) {
      return this._renderPlan.filteredKeys.flatMap((key) => {
        const record = this._itemRegistry.keyToRecord.get(key);
        return record && !record.disabled ? [record.index] : [];
      });
    }

    return this._getSelectableOptions()
      .map((option) => Number(option.getAttribute('data-sm-index') ?? option.getAttribute('data-index')))
      .filter((index) => Number.isFinite(index));
  }

  private _buildRendererHelpers(): RendererHelpers {
    return {
      onSelect: (_item: unknown, index: number) => this._selectOption(index),
      getIndex: (node: Element | null) => {
        const el = node?.closest?.('[data-selectable]') as HTMLElement | null;
        if (!el) return null;
        const idx = Number(el.dataset.index);
        return Number.isFinite(idx) ? idx : null;
      },
      keyboardFocus: (index: number) => {
        this._setActive(index);
        const el = this._getOptionElementByIndex(index);
        this._applyFocusIntent('active-option', 'renderer-keyboard-focus', el);
      },
    };
  }

  private _handleTypeAhead(char: string): void {
    if (this._typeTimeout) clearTimeout(this._typeTimeout);
    
    this._typeBuffer += char.toLowerCase();
    this._typeTimeout = window.setTimeout(() => {
      this._typeBuffer = '';
    }, 500);
    
    // Type-ahead uses the displayed candidate order when a presentation projection is active.
    const getValue = this._config.serverSide.getLabelFromItem || ((item) => (item as any)?.label ?? String(item));
    if (this._usesSelectedFirstVisualOrder()) {
      const model = this._getVisualNavigationModel();
      const matchKey = model.selectableKeys.find((key) => {
        const record = this._itemRegistry.keyToRecord.get(key);
        return record !== undefined && getValue(record.item).toLowerCase().startsWith(this._typeBuffer);
      });
      if (matchKey !== undefined) {
        const sourceIndex = this._renderPlan.sourceIndexByKey.get(matchKey)
          ?? this._itemRegistry.keyToIndex.get(matchKey);
        if (sourceIndex !== undefined) this._setActive(sourceIndex, 'search');
      }
      return;
    }

    const matchIndex = this._state.loadedItems.findIndex((item) =>
      getValue(item).toLowerCase().startsWith(this._typeBuffer)
    );
    
    if (matchIndex >= 0) {
      this._setActive(matchIndex, 'search');
    }
  }

  private _selectAll(): void {
    if (this._config.selection.mode !== 'multi') return;
    this._ensureRegistryCurrent();
    const options = this._getSelectableOptions();
    const entries = this._getSelectedEntries();
    options.forEach((option) => {
      const optionIndex = Number(option.getAttribute('data-sm-index') ?? option.getAttribute('data-index'));
      if (!Number.isFinite(optionIndex)) return;
      const record = this._getRecordByIndex(optionIndex);
      if (record && !this._isOptionSelectionBlocked(record.item)) entries.push(record);
    });
    this._requestSelectionReplacement(entries, 'keyboard', 'select all');
    this._pendingChangeProvenance = { reason: 'keyboard' };
    this._renderOptions();
    this._updateInputDisplay();
    this._emitChange();
    this._announce(`Selected all ${options.length} items`);
  }

  private _selectRange(start: number, end: number, opts?: { clear?: boolean; reason?: SelectionReason }): void {
    if (this._config.selection.mode !== 'multi') return;
    this._ensureRegistryCurrent();
    const [min, max] = start < end ? [start, end] : [end, start];
    const selectedEntries = this._getSelectedEntries();
    const entries = opts?.clear
      ? selectedEntries.filter((entry) => !this._itemRegistry.keyToRecord.has(entry.key))
      : selectedEntries;
    for (let i = min; i <= max; i += 1) {
      const record = this._getRecordByIndex(i);
      const optionEl = this._getOptionElementByIndex(i);
      if (optionEl?.getAttribute('aria-disabled') === 'true' && !optionEl.classList.contains('smilodon-option--disabled-selectable')) continue;
      if (!record || this._isOptionSelectionBlocked(record.item)) continue;
      entries.push(record);
    }
    this._requestSelectionReplacement(entries, opts?.reason ?? 'keyboard', 'select range');
    this._pendingChangeProvenance = { reason: opts?.reason ?? 'keyboard' };
    this._renderOptions();
    this._updateInputDisplay();
    const target = this._getRecordByIndex(end);
    const selectDetail = target ? this._getSelectEventDetail(target) : null;
    if (selectDetail) this._emit('select', selectDetail);
    this._emitChange();
    this._announce(`${this._state.selectedIndices.size} items selected`);
    if (selectDetail) this._config.callbacks.onSelect?.(selectDetail);
  }

  private _getSelectEventDetail(record: ItemRecord<unknown, SelectKey>): SelectEventsDetailMap['select'] {
    const getValue = this._config.serverSide.getValueFromItem || ((item) => (item as any)?.value ?? item);
    const getLabel = this._config.serverSide.getLabelFromItem || ((item) => (item as any)?.label ?? String(item));

    return {
      item: record.item,
      index: record.index,
      value: getValue(record.item),
      label: getLabel(record.item),
      selected: this._engine.state.selectedKeys.has(record.key),
      multi: this._config.selection.mode === 'multi',
    };
  }

  private _setInitialActiveOption(): void {
    if (this._usesSelectedFirstVisualOrder()) {
      const model = this._getVisualNavigationModel();
      const selectedKey = model.selectableKeys.find((key) => this._engine.state.selectedKeys.has(key));
      if (selectedKey === undefined) {
        this._dispatchActiveKey(null, 'open', 'initial active option');
        return;
      }
      // Resolve via stable identity so the open-time projection remains authoritative.
      this._setActiveForVisualKey(selectedKey, 'open', { scroll: false });
      return;
    }

    const selectableIndices = this._getSelectableOptionIndices();
    const selected = Array.from(this._state.selectedIndices).sort((a, b) => a - b);
    // Opening an empty select must not implicitly assign an active descendant.
    // Keyboard navigation and option interaction establish active identity.
    if (selectableIndices.length === 0 || selected.length === 0) {
      this._dispatchActiveKey(null, 'open', 'initial active option');
      return;
    }
    const target = selected.find((index) => selectableIndices.includes(index)) ?? selectableIndices[0];
    // Set logical active state and ARIA immediately. The open-time coordinator
    // owns any physical positioning after the dropdown's entrance settles.
    this._setActive(target, 'open', { scroll: false });
  }

  private _announce(message: string): void {
    const effects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
      optionKeys: [],
      announcements: [{ politeness: 'polite', message }],
    }).filter((effect) => effect.type === 'ANNOUNCE');

    applyAccessibilityEffects(effects, { liveRegion: this._liveRegion });
    if (!this._liveRegion) return;

    this._setLifecycleTimeout(() => {
      const clearEffects = computeAccessibilityEffects(deriveAccessibilityState(this._engine.state), {
        optionKeys: [],
        announcements: [{ politeness: 'polite', message: '' }],
      }).filter((effect) => effect.type === 'ANNOUNCE');
      applyAccessibilityEffects(clearEffects, { liveRegion: this._liveRegion });
    }, 1000);
  }

  private _selectOption(index: number, opts?: { shiftKey?: boolean; toggleKey?: boolean; reason?: SelectionReason }): void {
    // FIX: Do not rely on this._optionsContainer.children[index] because filtering changes the children
    // Instead, use the index to update state directly

    this._ensureRegistryCurrent();
    const record = this._getRecordByIndex(index);
    if (!record) return;
    index = record.index;
    const item = record.item;
    if (this._isOptionSelectionBlocked(item)) {
      return;
    }
    const isCurrentlySelected = this._engine.state.selectedKeys.has(record.key);
    const reason = opts?.reason ?? 'pointer';
    const isMultiSelect = this._config.selection.mode !== 'single';
    // Issue #143: a pointer-driven multi-select selection/deselection must not
    // persist a Core-managed active highlight on the clicked option after the
    // pointer leaves. Keyboard/programmatic activation still establishes the
    // active key so keyboard navigation has a target.
    const pointerMultiSelection = isMultiSelect && reason === 'pointer';

    if (!record.disabled) {
      if (pointerMultiSelection) {
        // Clear the active key through the engine dispatch (no manual class edits).
        // A null active key projects activeIndex=-1 and no aria-activedescendant.
        if (this._engine.state.activeKey !== null) {
          this._dispatchActiveKey(null, 'pointer', 'pointer multi-select selection');
        }
      } else {
        // Keep active/focus styling aligned with the most recently interacted option.
        // Without this, a previously selected item may retain active classes/styles
        // after selecting a different option.
        this._dispatchActiveKey(record.key, reason === 'keyboard' ? 'keyboard' : 'pointer', 'option selection');
      }
    }
    if (this._config.selection.mode === 'single') {
      this._dispatchSelection({
        type: isCurrentlySelected && this._config.selection.allowDeselect ? 'TOGGLE_KEY_REQUEST' : 'SELECT_KEY_REQUEST',
        key: record.key,
        reason,
      }, 'single option selection');
      
      // Re-render to update all option styles
      this._renderOptions();
      
      if (this._config.selection.closeOnSelect) {
        this._handleClose('selection');
      }
    } else {
      const toggleKey = Boolean(opts?.toggleKey);
      const shiftKey = Boolean(opts?.shiftKey);

      if (shiftKey) {
        const targetKey = record.key;
        const anchorKey = this._rangeAnchorKey ?? targetKey;
        this._selectKeyboardRange(anchorKey, targetKey, { clear: !toggleKey, reason });
        this._rangeAnchorKey = anchorKey;
        return;
      }

      // Multi select with toggle
      const maxSelections = this._config.selection.maxSelections || 0;

      if (!isCurrentlySelected && maxSelections > 0 && this._engine.state.selectedKeys.size >= maxSelections) {
        this._announce(`Maximum ${maxSelections} selections allowed`);
        this._renderOptions();
        return;
      }
      this._dispatchSelection({ type: 'TOGGLE_KEY_REQUEST', key: record.key, reason }, 'multi option selection');
      
      // Re-render to update styles (safer than trying to find the element in filtered list)
      this._renderOptions();
    }

    this._rangeAnchorKey = record.key;
    
    this._updateInputDisplay();
    const selectDetail = this._getSelectEventDetail(record);
    this._emit('select', selectDetail);
    this._emitChange({ reason });

    const label = selectDetail.label;
    if (this._config.selection.mode === 'single') {
      this._announce(`Selected ${label}`);
    } else {
      const selectedCount = this._state.selectedIndices.size;
      const action = isCurrentlySelected ? 'Deselected' : 'Selected';
      this._announce(`${action} ${label}. ${selectedCount} selected`);
    }
    
    this._config.callbacks.onSelect?.(selectDetail);
  }

  private _handleOptionRemove(index: number, key?: SelectKey): void {
    this._ensureRegistryCurrent();
    const entry = this._getSelectedEntries().find((selected) => key === undefined
      ? selected.index === index
      : selected.key === key);
    if (!entry) return;
    const item = entry.item;
    const activeElement = this._shadow.activeElement;
    const focusedBadge = activeElement instanceof HTMLButtonElement
      && activeElement.getAttribute('part') === 'chip-remove'
      ? activeElement.closest('.selection-badge')
      : null;
    const hadFocusedChipRemove = focusedBadge !== null;
    const focusedBadgeIndex = focusedBadge
      ? this._getActiveChipBadges().indexOf(focusedBadge as HTMLElement)
      : -1;
    const option = this._itemRegistry.keyToRecord.has(entry.key)
      ? this._getOptionElementByIndex(entry.index)
      : null;

    this._dispatchSelection({ type: 'DESELECT_KEY_REQUEST', key: entry.key, reason: 'pointer' }, 'remove selected item');

    if (option && 'setSelected' in option && typeof (option as SelectOption).setSelected === 'function') {
      (option as SelectOption).setSelected(false);
    } else if (option) {
      option.classList.remove('selected', 'sm-selected', 'smilodon-option--selected');

      const stateTokens = (option.dataset.smState || '')
        .split(' ')
        .map(token => token.trim())
        .filter(token => token && token !== 'selected');

      if (stateTokens.length > 0) {
        option.dataset.smState = stateTokens.join(' ');
      } else {
        delete option.dataset.smState;
      }
    }
    
    this._updateInputDisplay();
    this._renderOptions();
    this._emitChange({ reason: 'pointer' });

    if (hadFocusedChipRemove && this.isConnected) {
      const removeButtons = this._getActiveChipRemoveButtons();
      if (removeButtons.length > 0) {
        const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
        removeButtons[nextFocusIndex].focus();
      } else {
        this._applyFocusIntent('input', 'selected-chip-removed');
      }
    }
    
    const config = option && 'getConfig' in option && typeof (option as SelectOption).getConfig === 'function'
      ? (option as SelectOption).getConfig()
      : undefined;
    this._emit('remove', { item: config?.item ?? item, index: entry.index });
  }

  private _getActiveChipBadges(): HTMLSpanElement[] {
    // R10B: chip DOM realization order/visibility is owned by the presenter.
    return this._chipPresenter.getActiveBadges(this._inputContent);
  }

  private _getActiveChipRemoveButtons(): HTMLButtonElement[] {
    return this._chipPresenter.getActiveRemoveButtons(this._inputContent);
  }

  private _clearChipPresentation(): void {
    // R10B: cancel exit resources + detach chip DOM via the presenter. The
    // tooltip-trigger cleanup and placeholder reconciliation below remain
    // component-owned (selected-label tooltip + placeholder authority).
    const badges = new Set<HTMLSpanElement>();
    for (const key of this._chipPresenter.mountedOrder(this._inputContent)) {
      const badge = this._chipPresenter.getBadge(key);
      if (badge) badges.add(badge);
    }
    if (this._chipPresenter.hasTriggerWithin(badges)) {
      this._chipPresenter.hide(true);
    }
    this._chipPresenter.clear(this._inputContent);
  }

  private _moveFocusOutOfChip(badge: HTMLSpanElement): void {
    const activeElement = this._shadow.activeElement;
    if (!(activeElement instanceof HTMLElement) || !badge.contains(activeElement)) return;
    const badges = this._getActiveChipBadges().filter((candidate) => candidate !== badge);
    const oldIndex = Array.from(this._inputContent.querySelectorAll('.selection-badge')).indexOf(badge);
    const buttons = badges
      .map((candidate) => candidate.querySelector<HTMLButtonElement>('[part="chip-remove"]'))
      .filter((button): button is HTMLButtonElement => button !== null && !button.disabled);
    const next = buttons[Math.min(Math.max(oldIndex, 0), buttons.length - 1)];
    if (next) next.focus({ preventScroll: true });
    else this._input.focus({ preventScroll: true });
  }

  private _renderSelectedChips(entries: { key: SelectKey; index: number; item: unknown }[]): void {
    // R10B: mount/update/exit/reorder of chip DOM lives in the presenter. The
    // projected entries are supplied here; the presenter invokes the injected
    // effects (label/class/remove/icon/label-key registration) and reconciles
    // the placeholder on completion. Scroll generation stays component-owned
    // and is handled by _updateInputDisplay around this call.
    this._chipPresenter.render(this._inputContent, this._input, entries);
  }

  private _syncMultiSelectPlaceholderVisibility(): void {
    if (this._config.selection.mode !== 'multi') return;

    const hasLogicalSelection = this._getSelectedEntries().length > 0;
    const hasMountedChipPresentation = this._inputContent.querySelector('.selection-badge') !== null;
    const isEmpty = !hasLogicalSelection && !hasMountedChipPresentation;

    this._input.placeholder = isEmpty
      ? (this._config.placeholder || 'Select an option...')
      : '';

    if (
      isEmpty
      && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal'
    ) {
      this._inputContent.scrollLeft = 0;
    }
  }

  private _updateInputDisplay(): void {
    const selectedEntries = this._getSelectedEntries();
    const focusedElement = this._shadow.activeElement as HTMLElement | null;
    const focusedSelectedKey = focusedElement?.classList.contains('selection-badge-label')
      ? this._selectedLabelKeys.get(focusedElement) ?? null
      : null;
    const focusedBadge = focusedElement?.closest('.selection-badge') as HTMLSpanElement | null;
    const focusedChipKey = focusedBadge
      ? this._chipPresenter.keyForBadge(focusedBadge)
      : null;
    const focusedBadgeIndex = focusedBadge ? this._getActiveChipBadges().indexOf(focusedBadge) : -1;
    const selectedItems = selectedEntries.map(({ item }) => item);
    const nextKeys = new Set(selectedEntries.map(({ key }) => key));
    const previousKeys = this._lastRenderedChipKeys;
    let newlyAddedKey: SelectKey | undefined;
    if (previousKeys) {
      for (const key of nextKeys) {
        if (!previousKeys.has(key)) newlyAddedKey = key;
      }
    }
    this._lastRenderedChipKeys = nextKeys;
    const previousChipScrollLeft = this._inputContent.scrollLeft;
    // #142: capture the pre-removal geometry and desired offset BEFORE render
    // mutates chip layout, so a range-reduction correction can animate toward
    // the nearest valid offset instead of letting the browser clamp abruptly.
    let removalScroll: RemovalScrollCapture | null = null;
    if (this._config.selection.mode === 'multi') {
      removalScroll = this._beginRemovalScrollCorrection(previousChipScrollLeft, nextKeys, previousKeys);
    }
    // Only a newly added selected key can initiate auto-scroll.
    this._cancelLatestChipScroll();
    const getLabel = this._config.serverSide.getLabelFromItem || ((item) => (item as any)?.label ?? String(item));

    if (this._config.selection.mode === 'multi') {
      this._input.value = '';
      this._input.placeholder = '';
      this._renderSelectedChips(selectedEntries);
    } else {
      // A mode switch ends visual exits immediately; a single-select has no chip presentation.
      this._clearChipPresentation();
      if (selectedItems.length === 0) {
        this._input.value = '';
        this._input.placeholder = this._config.placeholder || 'Select an option...';
      } else {
        this._input.value = getLabel(selectedItems[0]);
      }
    }

    // A query typed during an accepted-snapshot projection is a pending user
    // intent, not part of the committed projection state. Keep it visible even
    // when selection/display synchronization runs during that transaction.
    if (this._acknowledgedPendingSearchQuery !== null) {
      this._input.value = this._acknowledgedPendingSearchQuery;
    }
    // Preserve manual scrolling. Only a newly selected key can request auto-scroll.
    if (this._config.selection.mode === 'multi') {
      const hasMountedChipPresentation = this._inputContent.querySelector('.selection-badge') !== null;
      this._inputContent.scrollLeft = selectedEntries.length === 0 && !hasMountedChipPresentation
        ? 0
        : previousChipScrollLeft;
      if (newlyAddedKey !== undefined) this._scheduleLatestChipScroll(newlyAddedKey);
    }
    // #142: kick any active correction after the DOM update. An animated exit
    // reserves + kicks later from `_beforeChipRemoved`; an instant removal has
    // already detached during `render()`, so flush it on the next frame.
    if (removalScroll) this._scheduleRemovalScrollCorrection(removalScroll);
    this._syncClearControlState();
    this._chipPresenter.observeTargets();
    this._chipPresenter.refreshMeasurements();

    if (focusedChipKey !== null && !nextKeys.has(focusedChipKey)) {
      const removeButtons = this._getActiveChipRemoveButtons();
      if (removeButtons.length > 0) {
        const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
        removeButtons[nextFocusIndex].focus({ preventScroll: true });
      } else {
        this._input.focus({ preventScroll: true });
      }
    } else if (focusedChipKey !== null && focusedElement && !focusedElement.isConnected) {
      const badge = this._chipPresenter.getBadge(focusedChipKey);
      const removeButton = badge?.querySelector<HTMLButtonElement>('[part="chip-remove"]');
      if (removeButton && !removeButton.disabled) removeButton.focus({ preventScroll: true });
      else this._input.focus({ preventScroll: true });
    } else if (focusedSelectedKey !== null) {
      const replacement = this._getActiveChipBadges()
        .map((badge) => badge.querySelector<HTMLElement>('.selection-badge-label'))
        .find((label) => label && this._selectedLabelKeys.get(label) === focusedSelectedKey);
      if (!replacement) {
        const removeButtons = this._getActiveChipRemoveButtons();
        if (removeButtons.length > 0) {
          const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
          removeButtons[nextFocusIndex].focus({ preventScroll: true });
        } else {
          this._input.focus({ preventScroll: true });
        }
      } else if (this._isSelectedLabelTruncated(replacement)) {
        // The measurement pass assigns the tab stop before focus restoration.
        replacement.tabIndex = 0;
        replacement.focus({ preventScroll: true });
      } else {
        this._input.focus({ preventScroll: true });
      }
    }
    this._chipPresenter.showIfInputTrigger();
  }

  // ---- #142: horizontal range-reduction scroll correction ----------------
  //
  // Removing chips shrinks the chip viewport's scrollable width. If the current
  // `scrollLeft` exceeds the new maximum, the browser clamps it abruptly in one
  // frame. The correction runs *at the moment the range shrinks* (when the
  // exiting chip's DOM node is detached), so it works identically for instant
  // removals and animated exits:
  //   1. `_beginRemovalScrollCorrection` predicts the post-removal range from
  //      pre-removal geometry (before render) and remembers it when a deficit
  //      will occur;
  //   2. when the presenter is about to detach an exiting chip, the component
  //      inserts a temporary noninteractive spacer reserving that chip's width,
  //      so the range does not shrink in the removal frame;
  //   3. after the removal, it animates `scrollLeft` from the still-valid offset
  //      to the future maximum (smooth, or instant for `'auto'` / reduced
  //      motion), then releases the reservation in the same frame it reaches the
  //      new offset — so releasing the width never exposes a second jump.
  //
  // At most one correction is active per component; a newer intent (manual
  // scroll, an addition, a later removal, disconnect, config/mode change)
  // supersedes it and releases all resources.

  /** #142: true when the range-reduction correction applies at all. */
  private _removalScrollCorrectionEnabled(): boolean {
    return this.isConnected
      && this._config.selection.mode === 'multi'
      && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal'
      && (this._config.multiSelectDisplay?.overflowX ?? 'hidden') !== 'hidden';
  }

  /** Inline-end offset magnitude of the scroll host (always >= 0). */
  private _scrollRange(host: HTMLElement): number {
    return Math.max(0, host.scrollWidth - host.clientWidth);
  }

  /**
   * #142: true when the current offset is a browser clamp of the removed range
   * rather than a manual scroll. A clamp lands exactly on the current maximum
   * (magnitude `_scrollRange(host)`) and always reduces the offset magnitude
   * toward the inline start; both hold only while a removal correction is
   * pending or animating. Used to avoid treating that clamp's scroll event as
   * user intent, which would cancel the correction before it starts.
   */
  private _isNativeRemovalClamp(removal: ChipRemovalScroll): boolean {
    const host = this._inputContent;
    const current = host.scrollLeft;
    const range = this._scrollRange(host);
    if (Math.abs(Math.abs(current) - range) > 1.5) return false;
    return Math.abs(current) < Math.abs(removal.expectedOffset) - 0.5;
  }

  /** Signed inline-start sign: +1 LTR, -1 RTL. */
  private _inlineSign(): 1 | -1 {
    return (this._config.direction ?? 'ltr') === 'rtl' ? -1 : 1;
  }

  /**
   * #142: capture pre-removal geometry (BEFORE the chip DOM is re-rendered) and
   * decide whether the range will shrink below the current offset. Stores the
   * pending capture on the active correction; no DOM is mutated here (the
   * reservation is inserted at detach time in `_beforeChipRemoved`).
   */
  private _beginRemovalScrollCorrection(
    origin: number,
    nextKeys: Set<SelectKey>,
    previousKeys: Set<SelectKey> | null,
  ): RemovalScrollCapture | null {
    if (!this._removalScrollCorrectionEnabled() || !previousKeys) return null;
    let removalCount = 0;
    const removedWidth = this._measureRemovingChipWidth(nextKeys, previousKeys, (n) => { removalCount = n; });
    if (removalCount === 0) return null;

    const host = this._inputContent;
    const preScrollWidth = host.scrollWidth;
    const clientWidth = host.clientWidth;
    const postScrollWidth = preScrollWidth - removedWidth;
    const offsetFromEnd = Math.abs(origin) - Math.max(0, postScrollWidth - clientWidth);
    const willDeficit = offsetFromEnd > 0.5;

    // A new removal supersedes any previous correction.
    this._cancelChipRemovalScroll();

    const capture: RemovalScrollCapture = {
      origin,
      preScrollWidth,
      clientWidth,
      postScrollWidth,
      willDeficit,
      preActiveCount: this._getActiveChipBadges().length,
    };
    // Stash the prediction so `_beforeChipRemoved` can reserve the right amount
    // when the exiting node is actually detached (which may be later, for an
    // animated exit, or synchronously, for an instant removal).
    this._pendingRemovalCapture = willDeficit ? capture : null;
    return capture;
  }

  /** Layout width (not animated transform) of every chip about to exit. */
  private _measureRemovingChipWidth(
    nextKeys: Set<SelectKey>,
    previousKeys: Set<SelectKey>,
    onCount?: (count: number) => void,
  ): number {
    const content = this._inputContent;
    let width = 0;
    let count = 0;
    for (const key of previousKeys) {
      if (nextKeys.has(key)) continue;
      count += 1;
      const badge = this._chipPresenter.getBadge(key);
      if (badge && badge.isConnected) width += badge.offsetWidth;
    }
    onCount?.(count);
    return width;
  }

  /**
   * #142: invoked synchronously by the presenter immediately before detaching an
   * exiting chip. Insert a temporary spacer reserving the chip's width so the
   * scroll range does not shrink (and clamp the offset) in the removal frame.
   * If no correction was predicted, this is a no-op.
   */
  private _beforeChipRemoved(badge: HTMLSpanElement): void {
    if (!this._removalScrollCorrectionEnabled()) return;
    const pending = this._pendingRemovalCapture;
    if (!pending || !pending.willDeficit) return;

    // Reserve the chip's width *plus* the flex gap it occupies, so the row's
    // scrollable width is fully preserved until the animation completes.
    const width = badge.offsetWidth + this._chipRowGap();
    if (width <= 0) return;

    let state = this._chipRemovalScroll;
    if (state === null) {
      const host = this._inputContent;
      const reservation = this._createReservation(width);
      host.insertBefore(reservation, host.querySelector('input'));
      state = {
        origin: pending.origin,
        frame: null,
        resizeObserver: null,
        tweenTimer: null,
        expectedOffset: pending.origin,
        animating: false,
        reservation,
        reservedWidth: width,
      };
      this._chipRemovalScroll = state;
      if (typeof ResizeObserver !== 'undefined') {
        state.resizeObserver = new ResizeObserver(() => this._flushChipRemovalScroll());
        state.resizeObserver.observe(host);
      }
    } else {
      // Grow the existing reservation by the newly removed chip's width.
      state.reservedWidth += width;
      if (state.reservation) {
        state.reservation.style.flex = `0 0 ${state.reservedWidth}px`;
        state.reservation.style.width = `${state.reservedWidth}px`;
      }
    }
    // Detach-time kick: (re)schedule the flush on the next frame. This covers
    // both the instant path (called synchronously inside render()) and the
    // animated path (called from the presenter's finishExit).
    this._kickChipRemovalScroll();
  }

  /** #142: (re)schedule the deferred correction flush on the next frame. */
  private _kickChipRemovalScroll(): void {
    const state = this._chipRemovalScroll;
    if (state === null) return;
    if (state.frame !== null) cancelAnimationFrame(state.frame);
    state.frame = this._requestLifecycleFrame(() => {
      state.frame = null;
      this._flushChipRemovalScroll();
    });
  }

  /** #142: the flex gap between chips in horizontal mode (px). */
  private _chipRowGap(): number {
    try {
      const cs = getComputedStyle(this._inputContent);
      const gap = parseFloat(cs.columnGap || cs.gap || '0');
      return Number.isFinite(gap) ? gap : 0;
    } catch {
      return 0;
    }
  }

  private _createReservation(width: number): HTMLElement {
    const reservation = document.createElement('span');
    reservation.setAttribute('aria-hidden', 'true');
    reservation.setAttribute('data-chip-removal-reservation', '');
    reservation.style.cssText = [
      `flex: 0 0 ${width}px`,
      `width: ${width}px`,
      'pointer-events: none',
      'visibility: hidden',
      'align-self: stretch',
    ].join(';');
    return reservation;
  }

  /**
   * #142: after the chip DOM update, start the correction if one was predicted.
   * Keeps the still-valid origin, then animates toward the future maximum on
   * the next frame. Runs once per update even when multiple chips exit.
   */
  private _scheduleRemovalScrollCorrection(capture: RemovalScrollCapture): void {
    // The correction is driven from `_beforeChipRemoved` at detach time; this
    // hook exists so callers can flush an already-active correction after a DOM
    // update (e.g. an instant removal that detached during render()).
    if (!capture.willDeficit) return;
    if (this._chipRemovalScroll !== null) this._kickChipRemovalScroll();
  }

  /**
   * #142: evaluate and execute the correction. The reservation keeps the range
   * wide; the desired offset is the future maximum (current range minus the
   * reserved width). Animate origin -> desired (smooth/instant), then release.
   */
  private _flushChipRemovalScroll(): void {
    const state = this._chipRemovalScroll;
    if (!state) return;
    // A running tween owns the offset; ignore ResizeObserver/frame re-entrancy.
    if (state.animating) return;
    if (!this.isConnected) { this._cancelChipRemovalScroll(); return; }
    if (this._chipRemovalScrollUserInteracting) { this._cancelChipRemovalScroll(); return; }
    if (state.reservation === null) { this._finishChipRemovalScroll(state); return; }

    const host = this._inputContent;
    const sign = this._inlineSign();
    const currentRange = this._scrollRange(host);
    const futureRange = Math.max(0, currentRange - state.reservedWidth);
    const desired = sign * futureRange;
    const current = host.scrollLeft;
    // Any native shift already caused by the removal (or a scroll event still in
    // flight for it) is not user intent; adopt the current offset as expected so
    // the scroll-intent listener does not mistake it for a manual scroll.
    state.expectedOffset = current;

    if (Math.abs(current - desired) <= 0.5) {
      this._finishChipRemovalScroll(state);
      return;
    }
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const behavior = reducedMotion || (this._config.multiSelectDisplay?.scrollOnChipRemovalBehavior ?? 'smooth') === 'auto'
      ? 'auto'
      : 'smooth';
    if (behavior === 'auto') {
      host.scrollLeft = desired;
      state.expectedOffset = desired;
      this._finishChipRemovalScroll(state);
      return;
    }
    this._animateChipRemovalScroll(state, current, desired);
  }

  /**
   * #142: animate `scrollLeft` from `from` to `to` over ~220ms with an explicit
   * rAF tween (observable intermediate frames on every engine). The reservation
   * keeps the range wide throughout, so no intermediate value is clamped.
   */
  private _animateChipRemovalScroll(state: ChipRemovalScroll, from: number, to: number): void {
    const host = this._inputContent;
    state.animating = true;
    state.resizeObserver?.disconnect();
    state.resizeObserver = null;
    // Wall-clock tween driven by ``setTimeout`` (not chained rAF). Headless
    // engines without a vsync clock coalesce chained rAF callbacks into one
    // frame, collapsing the whole tween to a single jump. A timer advances on
    // the real event loop, so every step emits an observable intermediate
    // offset in both headed and headless environments. ~12 steps @16ms ~ 200ms.
    const steps = 12;
    const stepMs = 16;
    const duration = steps * stepMs;
    const startedAt = Date.now();
    let step = 0;
    const tick = () => {
      if (this._chipRemovalScroll !== state || !this.isConnected) return;
      if (this._chipRemovalScrollUserInteracting) { this._cancelChipRemovalScroll(); return; }
      const elapsed = Date.now() - startedAt;
      // Always advance by at least one step so slow timers still terminate.
      step = Math.max(step + 1, Math.min(steps, Math.round((elapsed / duration) * steps)));
      const progress = Math.min(1, step / steps);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = from + (to - from) * eased;
      // The reservation keeps the live range wide, so clamp only against that
      // live range (and never below `to`) — no intermediate value is clamped
      // until the reservation is released at completion.
      const liveRange = this._scrollRange(host);
      const capRange = Math.sign(value) * Math.max(Math.abs(to), liveRange);
      const clamped = Math.sign(value) * Math.min(Math.abs(value), Math.abs(capRange));
      host.scrollLeft = clamped;
      state.expectedOffset = clamped;
      if (progress < 1) { state.tweenTimer = this._setLifecycleTimeout(tick, stepMs); return; }
      host.scrollLeft = to;
      state.expectedOffset = to;
      this._finishChipRemovalScroll(state);
    };
    state.tweenTimer = this._setLifecycleTimeout(tick, stepMs);
  }

  private _finishChipRemovalScroll(state: ChipRemovalScroll | null): void {
    if (state === null) return;
    if (this._chipRemovalScroll !== state) { this._releaseReservation(state); this._releaseChipRemovalScrollResources(state); return; }
    const host = this._inputContent;
    const sign = this._inlineSign();
    this._releaseReservation(state);
    // Post-release, clamp the offset to the (now final) range so releasing the
    // reserved width never exposes a native clamp.
    const newRange = this._scrollRange(host);
    const desired = sign * Math.min(Math.abs(host.scrollLeft), newRange);
    if (Math.abs(host.scrollLeft - desired) > 0.5) host.scrollLeft = desired;
    this._releaseChipRemovalScrollResources(state);
    this._chipRemovalScroll = null;
  }

  private _releaseReservation(state: ChipRemovalScroll): void {
    // Remove even from a detached subtree: on disconnect the host is no longer
    // `isConnected`, but the temporary node must still be released.
    if (state.reservation && state.reservation.parentNode) {
      state.reservation.parentNode.removeChild(state.reservation);
    }
    state.reservation = null;
  }

  private _releaseChipRemovalScrollResources(state: ChipRemovalScroll): void {
    if (state.frame !== null) { cancelAnimationFrame(state.frame); state.frame = null; }
    if (state.tweenTimer !== null) {
      clearTimeout(state.tweenTimer);
      this._lifecycleTimers.delete(state.tweenTimer);
      state.tweenTimer = null;
    }
    state.resizeObserver?.disconnect();
    state.resizeObserver = null;
  }

  /** Supersede/tear down the active correction; releases the reservation. */
  private _cancelChipRemovalScroll(): void {
    const state = this._chipRemovalScroll;
    this._pendingRemovalCapture = null;
    if (!state) return;
    this._releaseReservation(state);
    this._releaseChipRemovalScrollResources(state);
    this._chipRemovalScroll = null;
  }

  /**
   * #142: mark a genuine user scroll gesture. A newer manual intent supersedes
   * a pending smooth correction so the user's offset is never overwritten.
   */
  private _noteChipRemovalScrollUserIntent(): void {
    if (this._chipRemovalScroll === null) return;
    this._chipRemovalScrollUserInteracting = true;
    this._cancelChipRemovalScroll();
    this._requestLifecycleFrame(() => { this._chipRemovalScrollUserInteracting = false; });
  }


  private _cancelLatestChipScroll(): void {
    this._latestChipScrollGeneration += 1;
    if (this._latestChipScrollFrame !== null) {
      cancelAnimationFrame(this._latestChipScrollFrame);
      this._latestChipScrollFrame = null;
    }
  }

  // #142 note: an addition (latest-chip scroll) is a newer scroll intent than a
  // pending removal correction, so `_scheduleLatestChipScroll` intentionally
  // supersedes it via `_cancelChipRemovalScroll()` before scrolling to the new
  // chip.

  private _scheduleLatestChipScroll(key: SelectKey): void {
    if (
      !this.isConnected
      || this._config.selection.mode !== 'multi'
      || this._config.multiSelectDisplay.mode !== 'horizontal'
      || this._config.multiSelectDisplay.scrollToLatestChip !== true
      || this._config.multiSelectDisplay.overflowX === 'hidden'
    ) return;

    const generation = this._latestChipScrollGeneration;
    this._latestChipScrollFrame = requestAnimationFrame(() => {
      this._latestChipScrollFrame = null;
      if (
        generation !== this._latestChipScrollGeneration
        || !this.isConnected
        || this._multiScrollDrag.active
        || this._config.selection.mode !== 'multi'
        || this._config.multiSelectDisplay.mode !== 'horizontal'
        || this._config.multiSelectDisplay.scrollToLatestChip !== true
      ) return;

      // Match the canonical selected-key sequence, not option indices:
      // selected items may be reordered or detached from the loaded page.
      const entries = this._getSelectedEntries();
      const index = entries.findIndex((entry) => entry.key === key);
      if (index < 0) return;
      const chip = this._getActiveChipBadges()[index];
      if (!chip) return;
      const hostBounds = this._inputContent.getBoundingClientRect();
      const chipBounds = chip.getBoundingClientRect();
      const leftEdge = hostBounds.left + this._inputContent.clientLeft;
      const rightEdge = leftEdge + this._inputContent.clientWidth;
      let delta: number;
      if (chip.parentElement === this._inputContent && chip.offsetWidth > 0) {
        // getBoundingClientRect() includes the chip's entry animation transform.
        // Use layout dimensions so the scroll target remains correct while the
        // chip scales into its final size. In RTL layouts, offsetLeft and
        // scrollLeft are both negative relative to the inline-start origin, so
        // the same subtraction maps the chip into the viewport's coordinates.
        const chipLeft = chip.offsetLeft - this._inputContent.scrollLeft;
        const chipRight = chipLeft + chip.offsetWidth;
        delta = chipRight > this._inputContent.clientWidth
          ? chipRight - this._inputContent.clientWidth
          : chipLeft < 0
            ? chipLeft
            : 0;
      } else {
        // DOM test environments without layout use the measurable rectangle.
        delta = chipBounds.right > rightEdge
          ? chipBounds.right - rightEdge
          : chipBounds.left < leftEdge
            ? chipBounds.left - leftEdge
            : 0;
      }
      if (Math.abs(delta) < 0.5) return;

      // #142: an addition scroll is a newer intent than any pending removal
      // correction; supersede it so the two never fight over `scrollLeft`.
      this._cancelChipRemovalScroll();
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const behavior = reducedMotion ? 'auto' : (this._config.multiSelectDisplay.scrollToLatestChipBehavior ?? 'smooth');
      if (typeof this._inputContent.scrollBy === 'function') {
        this._inputContent.scrollBy({ left: delta, behavior });
      } else {
        this._inputContent.scrollLeft += delta;
      }
    });
  }

  private _isActivelyEditingSearchInput(): boolean {
    return this._config.searchable === true
      && this._state.isOpen
      && this._shadow.activeElement === this._input;
  }

  private _renderOptionsWithAnimation(): void {
    // Add fade-out animation
    this._optionsContainer.style.opacity = '0';
    this._optionsContainer.style.transition = 'opacity 0.15s ease-out';
    
    this._setLifecycleTimeout(() => {
      this._renderOptions();
      // Fade back in
      this._optionsContainer.style.opacity = '1';
      this._optionsContainer.style.transition = 'opacity 0.2s ease-in';
    }, 150);
  }

  private _scrollToSelected(options: {
    onlyIfNeeded?: boolean;
    setActive?: boolean;
    config?: ScrollToSelectedConfig;
  } = {}): void {
    const config = options.config ?? this._config.scrollToSelected;
    if (!config.enabled) return;
    const targetKey = resolveSelectedTargetKey(
      this._renderPlan.filteredKeys,
      this._engine.state.selectedKeys,
      config.multiSelectTarget,
    );
    if (targetKey === null) return;

    const targetIndex = this._renderPlan.sourceIndexByKey.get(targetKey)
      ?? this._itemRegistry.keyToIndex.get(targetKey);
    if (targetIndex === undefined) return;

    // Resolve against the current eligible render plan first. A selected key
    // outside the filtered projection must never trigger materialization.
    let option = this._getOptionElementByIndex(targetIndex);
    if (!option && this._guarded.hasVirtualizer) {
      this._materializeGuardedVirtualKey(targetKey);
      option = this._getOptionElementByIndex(targetIndex);
    }
    
    if (option) {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      this._scrollOptionWithinOptionsContainer(
        option,
        config.block || 'nearest',
        reducedMotion && config.behavior === 'smooth' ? 'auto' : (config.behavior || 'smooth'),
        options.onlyIfNeeded === true,
      );

      if (options.setActive !== false) {
        // Active/ARIA synchronization must not start a second physical scroll.
        this._setActive(targetIndex, 'programmatic', { scroll: false });
      }
    }
  }

  private _scrollOptionWithinOptionsContainer(
    option: HTMLElement,
    block: ScrollLogicalPosition,
    behavior: ScrollBehavior,
    onlyIfNeeded: boolean,
  ): void {
    const scroller = this._optionsContainer;
    const scrollerRect = scroller.getBoundingClientRect();
    const viewportTop = scrollerRect.top + scroller.clientTop;
    const viewportBottom = viewportTop + scroller.clientHeight;
    const optionRect = option.getBoundingClientRect();

    if (onlyIfNeeded && optionRect.top >= viewportTop && optionRect.bottom <= viewportBottom) return;
    if (scroller.clientHeight <= 0 || optionRect.height <= 0) return;

    let targetScrollTop = scroller.scrollTop;
    if (block === 'start') {
      targetScrollTop += optionRect.top - viewportTop;
    } else if (block === 'center') {
      targetScrollTop += (optionRect.top + optionRect.bottom - viewportTop - viewportBottom) / 2;
    } else if (block === 'end') {
      targetScrollTop += optionRect.bottom - viewportBottom;
    } else if (optionRect.top < viewportTop) {
      targetScrollTop += optionRect.top - viewportTop;
    } else if (optionRect.bottom > viewportBottom) {
      targetScrollTop += optionRect.bottom - viewportBottom;
    } else {
      return;
    }

    const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
    if (Math.abs(targetScrollTop - scroller.scrollTop) < 1) return;
    if (typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ top: targetScrollTop, behavior });
    } else {
      scroller.scrollTop = targetScrollTop;
    }
  }

  private async _loadMoreItems(trigger: 'manual' | 'sentinel' = 'manual'): Promise<void> {
    if (this._dataLoadingConfig.protocol === 'acknowledged') {
      if (
        !this._dataRequestCoordinator
        || !this._acknowledgedReady
        || this._acknowledgedProjectionPending
        || this._acknowledgedProjectionSettling
      ) return;
      const actions = this._dataRequestCoordinator.requestLoadMore(trigger);
      this._dispatchAcknowledgedActions(actions);
      return;
    }

    if (this._dataRequestCoordinator) {
      if (!this._acknowledgedReady || this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling) return;
      const actions = this._dataRequestCoordinator.requestLoadMore(trigger);
      this._dispatchAcknowledgedActions(actions);
      return;
    }

    if (this._state.isBusy) return;
    
    this._setBusy(true);
    
    // Save scroll position before loading
    if (this._dropdown) {
      this._state.lastScrollPosition = this._dropdown.scrollTop;
      this._state.preserveScrollPosition = true;
      
      // Update dropdown to show loading indicator but keep the
      // same scrollTop so the visible items don't move.
      this._renderOptions();
      this._dropdown.scrollTop = this._state.lastScrollPosition;
    }
    
    try {
      // Emit event for parent to handle
      this._state.currentPage++;
      
      this._emit('loadMore', { page: this._state.currentPage, items: [] });
      this._config.callbacks.onLoadMore?.(this._state.currentPage);
      
      // NOTE: We do NOT set isBusy = false here.
      // The parent component MUST call setItems() or similar to clear the busy state.
      // This prevents the sentinel from reappearing before new items are loaded.
    } catch (error) {
      this._handleError(error as Error);
      this._setBusy(false); // Only clear on error
    }
  }

  private _setBusy(busy: boolean): void {
    if (busy) this._busyPresentation.begin();
    this._state.isBusy = busy;
    this._syncListboxAccessibility();
    
    // Trigger re-render to show/hide busy indicator
    // We use _renderOptions to handle the UI update
    this._renderOptions();
  }

  private _handleError(error: Error): void {
    this._emit('error', { message: error.message, cause: error });
    this._config.callbacks.onError?.(error);
  }

  private _emit<K extends SelectEventName>(name: K, detail: SelectEventsDetailMap[K]): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    if (name !== 'diagnostic') {
      this._track('event', String(name), detail);
    }
  }

  private _track(source: 'event' | 'style' | 'limitation', name: string, detail?: unknown): void {
    const cfg = this._config.tracking;
    if (!cfg?.enabled) return;

    if (source === 'event' && !cfg.events) return;
    if (source === 'style' && !cfg.styling) return;
    if (source === 'limitation' && !cfg.limitations) return;

    const entry: TrackingEntry = {
      timestamp: Date.now(),
      source,
      name,
      detail,
    };

    const bucket = source === 'event'
      ? this._tracking.events
      : source === 'style'
        ? this._tracking.styles
        : this._tracking.limitations;

    bucket.push(entry);

    const maxEntries = Math.max(10, cfg.maxEntries || 200);
    if (bucket.length > maxEntries) {
      bucket.splice(0, bucket.length - maxEntries);
    }

    if (cfg.emitDiagnostics) {
      this.dispatchEvent(new CustomEvent('diagnostic', {
        detail: entry,
        bubbles: true,
        composed: true,
      }));
    }
  }

  private _getKnownLimitationDefinitions(): Omit<LimitationState, 'mode' | 'status'>[] {
    return [
      {
        id: 'variableItemHeight',
        title: 'Variable item height',
        description: 'Virtualization assumes fixed or estimated item heights; fully dynamic heights are not yet supported.',
        workaround: 'Use consistent item heights or set estimatedItemHeight to your dominant row size.',
      },
      {
        id: 'builtInFetchPaginationApi',
        title: 'Built-in fetch/pagination API',
        description: 'Core does not include a built-in fetchUrl/searchUrl pagination transport.',
        workaround: 'Use onSearch/onLoadMore callbacks and update data via setItems().',
      },
      {
        id: 'virtualizationOverheadSmallLists',
        title: 'Virtualization overhead for small lists',
        description: 'Virtualization can add slight overhead on very small lists.',
        workaround: 'Disable virtualization for tiny datasets when micro-latency is critical.',
      },
      {
        id: 'runtimeModeSwitching',
        title: 'Runtime single/multi mode switching',
        description: 'Switching between single and multi mode can require state reset for consistency.',
        workaround: 'Enable autoMitigateRuntimeModeSwitch or recreate/reset component state when toggling modes.',
      },
      {
        id: 'legacyBrowserSupport',
        title: 'Legacy browser support',
        description: 'Official support targets modern evergreen browsers.',
      },
      {
        id: 'webkitArchLinux',
        title: 'Playwright WebKit on Arch-based Linux',
        description: 'Native WebKit Playwright bundle depends on unavailable legacy system libraries on Arch-based distros.',
        workaround: 'Run WebKit E2E tests via Playwright Docker image.',
      },
    ];
  }

  private _evaluateLimitationStatus(id: KnownLimitationId): 'active' | 'mitigated' | 'suppressed' {
    const policyMode = this._config.limitations?.policies?.[id]?.mode ?? 'default';
    if (policyMode === 'suppress') return 'suppressed';

    if (id === 'runtimeModeSwitching' && this._config.limitations?.autoMitigateRuntimeModeSwitch) {
      return 'mitigated';
    }

    return 'active';
  }

  getKnownLimitations(): LimitationState[] {
    return this._getKnownLimitationDefinitions().map((limitation) => {
      const mode = this._config.limitations?.policies?.[limitation.id]?.mode ?? 'default';
      return {
        ...limitation,
        mode,
        status: this._evaluateLimitationStatus(limitation.id),
      };
    });
  }

  setLimitationPolicies(policies: LimitationPolicyMap): void {
    const next = {
      ...(this._config.limitations?.policies || {}),
      ...policies,
    };

    this.updateConfig({
      limitations: {
        ...(this._config.limitations || { autoMitigateRuntimeModeSwitch: true, policies: {} }),
        policies: next,
      },
    });

    this._track('limitation', 'policiesUpdated', { policies: next });
  }

  getTrackingSnapshot(): TrackingSnapshot {
    return {
      events: [...this._tracking.events],
      styles: [...this._tracking.styles],
      limitations: [...this._tracking.limitations],
    };
  }

  clearTracking(source?: 'event' | 'style' | 'limitation' | 'all'): void {
    if (!source || source === 'all') {
      this._tracking.events = [];
      this._tracking.styles = [];
      this._tracking.limitations = [];
      return;
    }

    if (source === 'event') this._tracking.events = [];
    if (source === 'style') this._tracking.styles = [];
    if (source === 'limitation') this._tracking.limitations = [];
  }

  getCapabilities(): SelectCapabilitiesReport {
    return {
      styling: {
        classMap: true,
        optionRenderer: true,
        groupHeaderRenderer: true,
        emptyStateSlot: true,
        cssCustomProperties: true,
        shadowParts: true,
        globalStyleMirroring: true,
      },
      events: {
        emitted: ['select', 'open', 'close', 'search', 'change', 'loadMore', 'remove', 'clear', 'emptyStateChange', 'error', 'diagnostic'],
        diagnosticEvent: true,
      },
      functionality: {
        multiSelect: true,
        searchable: true,
        infiniteScroll: true,
        loadMore: true,
        clearControl: true,
        groupedItems: true,
        serverSideSelection: true,
        runtimeModeSwitchMitigation: Boolean(this._config.limitations?.autoMitigateRuntimeModeSwitch),
      },
      limitations: this.getKnownLimitations(),
    };
  }

  /** Return a detached immutable snapshot of the currently rendered empty state. */
  getEmptyStateContext(): EmptyStateContext | null {
    const context = this._emptyStateContext;
    return context ? Object.freeze({ query: context.query, reason: context.reason }) : null;
  }

  private _syncEmptyStateContext(context: EmptyStateContext | null): void {
    const current = this._emptyStateContext;
    if (
      current?.query === context?.query
      && current?.reason === context?.reason
      && Boolean(current) === Boolean(context)
    ) return;

    this._emptyStateContext = context
      ? Object.freeze({ query: context.query, reason: context.reason })
      : null;
    const detail = Object.freeze({ context: this.getEmptyStateContext() });
    this._emit('emptyStateChange', detail);
  }

  private _appendEmptyState(context: EmptyStateContext): void {
    const empty = document.createElement('div');
    empty.setAttribute('part', 'no-results');
    empty.className = 'empty-state';
    const slot = document.createElement('slot');
    slot.name = 'empty-state';
    slot.appendChild(document.createTextNode(
      context.reason === 'no-results'
        ? `No results found for "${context.query}"`
        : 'No options available',
    ));
    empty.appendChild(slot);
    this._optionsContainer.appendChild(empty);
    this._syncEmptyStateContext(context);
  }

  /**
   * Emit the `change` event for the current selection. `provenance` (SM-201)
   * records who produced the change; it is merged over any provenance staged by
   * the caller via `_stageChangeProvenance`. Fields are only attached when
   * defined so untagged emissions keep the legacy payload shape.
   */
  private _emitChange(provenance: ChangeEventProvenance = {}): void {
    const staged = this._pendingChangeProvenance;
    this._pendingChangeProvenance = {};
    const reason = provenance.reason ?? staged.reason;
    const operationId = provenance.operationId ?? staged.operationId;

    const selectedEntries = this._getSelectedEntries();
    const selectedItems = selectedEntries.map(({ item }) => item);
    const getValue = this._config.serverSide.getValueFromItem || ((item) => (item as any)?.value ?? item);
    const selectedValues = selectedItems.map(getValue);
    const selectedIndices = selectedEntries.map(({ index }) => index).filter((index) => index >= 0);

    const detail: ChangeEventDetail = { selectedItems, selectedValues, selectedIndices };
    if (reason !== undefined) detail.reason = reason;
    if (operationId !== undefined) detail.operationId = operationId;

    this._emit('change', detail);
    this._config.callbacks.onChange?.(selectedItems, selectedValues);
  }

  /**
   * Stage provenance for the very next `_emitChange` call (used by the
   * selected-value resolver whose continuation calls `emitChange` directly).
   */
  private _stageChangeProvenance(provenance: ChangeEventProvenance): void {
    this._pendingChangeProvenance = { ...provenance };
  }

  // Public API

  get optionRenderer(): OptionRendererFn | undefined {
    return this._optionRenderer;
  }

  set optionRenderer(renderer: OptionRendererFn | undefined) {
    if (this._optionRenderer === renderer) return;

    this._invalidateGuardedMeasurements();
    this._realizedOptionStateKey = null;
    this._optionRenderer = renderer;
    this._setGlobalStylesMirroring(Boolean(renderer || this._classMap || this._groupHeaderRenderer));
    this._track('style', 'optionRendererChanged', { enabled: Boolean(renderer) });
    this._renderOptions();
  }
  
  /**
   * Set items to display in the select
   */
  setItems(items: unknown[]): void {
    this._invalidateGuardedMeasurements();
    this._realizedOptionStateKey = null;
    const previousLength = this._state.loadedItems.length;
    this._rebuildItemRegistry(items);
    this._state.groupedItems = this._groupItemsByProperty(items);
    if (!this._state.searchQuery && !this._isActivelyEditingSearchInput()) this._updateInputDisplay();
    
    const newLength = this._state.loadedItems.length;

    if (this._dataRequestCoordinator) {
      const acknowledgedBusy = this._dataRequestCoordinator.getSnapshot().busy
        || this._acknowledgedProjectionPending;
      this._state.isSearching = false;
      this._state.isBusy = acknowledgedBusy;

      if (this._state.preserveScrollPosition && this._dropdown) {
        const targetScrollTop = this._state.lastScrollPosition;
        this._renderOptions();
        this._optionsContainer.scrollTop = targetScrollTop;
        this._requestLifecycleFrame(() => {
          if (this._optionsContainer) this._optionsContainer.scrollTop = targetScrollTop;
        });
        if (!acknowledgedBusy) this._state.preserveScrollPosition = false;
      } else {
        this._renderOptions();
      }
      return;
    }
    
    // When infinite scroll is active (preserveScrollPosition = true),
    // we need to maintain scroll position during the update
    if (this._state.preserveScrollPosition && this._dropdown) {
      const targetScrollTop = this._state.lastScrollPosition;
      
      // Only clear loading if we actually got more items
      if (newLength > previousLength) {
        this._state.isBusy = false;
      }
      
      this._renderOptions();
      
      // Restore the exact scrollTop we had before loading
      // so the previously visible items stay in place and
      // new ones simply appear below.
      this._dropdown.scrollTop = targetScrollTop;
      
      // Ensure it sticks after layout
      this._requestLifecycleFrame(() => {
        if (this._dropdown) {
          this._dropdown.scrollTop = targetScrollTop;
        }
      });
      
      // Only clear preserveScrollPosition if we got new items
      if (newLength > previousLength) {
        this._state.preserveScrollPosition = false;
      }
    } else {
      // Normal update - just render normally
      this._state.isBusy = false;
      this._renderOptions();
    }
    
  }

  private _groupItemsByProperty(items: unknown[]): GroupedItem[] {
    const hasGroupData = items.some((item, index) =>
      this._itemAdapter.getGroupKey?.(item, index) !== null
    );

    if (!hasGroupData) {
      return [];
    }

    const groups = new Map<string, unknown[]>();
    items.forEach((item, index) => {
      const rawGroup = this._itemAdapter.getGroupKey?.(item, index);
      const label = rawGroup == null ? 'Ungrouped' : String(rawGroup);
      const options = groups.get(label);
      if (options) {
        options.push(item);
      } else {
        groups.set(label, [item]);
      }
    });

    return Array.from(groups.entries()).map(([label, options]) => ({ label, options }));
  }

  /**
   * Set grouped items
   */
  setGroupedItems(groupedItems: GroupedItem[]): void {
    this._destroyGuardedVirtualizer();
    this._rebuildItemRegistry(groupedItems.flatMap(group => group.options));
    this._state.groupedItems = groupedItems;
    this._renderOptions();
    if (!this._state.searchQuery && !this._isActivelyEditingSearchInput()) this._updateInputDisplay();
  }

  /**
   * Get currently selected items
   */
  getSelectedItems(): unknown[] {
    this._ensureRegistryCurrent();
    return this._getSelectedEntries().map((entry) => entry.item);
  }

  /**
   * Get all loaded items
   */
  get loadedItems(): unknown[] {
    return this._state.loadedItems;
  }

  /**
   * Get currently selected values
   */
  getSelectedValues(): unknown[] {
    return this.getSelectedItems().map((item) => this._getItemValue(item));
  }

  /**
   * Set selected items by value.
   *
   * `options.operationId` (SM-201) tags the emitted `change` event so a host can
   * attribute that event to this exact call — even when it completes
   * asynchronously after server-side lookup. A superseded operation (a newer
   * write or a disconnect) never emits, so a successfully emitted `change`
   * always completes a known operation.
   */
  async setSelectedValues(values: unknown[], options?: SetSelectedValuesOptions): Promise<void> {
    const operationId = options?.operationId;
    if (this._config.serverSide.enabled && this._config.serverSide.fetchSelectedItems) {
      await this._loadSelectedItemsByValues(values, operationId);
    } else {
      this._ensureRegistryCurrent();

      const selected = this._itemRegistry.records
        .filter((record) => arrayIncludesValue(values, record.value) && !this._isOptionSelectionBlocked(record.item));
      this._requestSelectionReplacement(selected, 'external-value-sync', 'setSelectedValues');
      
      this._renderOptions();
      this._updateInputDisplay();
      this._emitChange({ reason: 'external-value-sync', ...(operationId !== undefined ? { operationId } : {}) });
    }
  }

  /**
   * Load and select items by their values (for infinite scroll scenario)
   */
  private async _loadSelectedItemsByValues(values: unknown[], operationId?: string): Promise<void> {
    if (!this._config.serverSide.fetchSelectedItems) return;
    // Full resolution: render + input display + emit, and scroll when configured.
    // The resolver calls `emitChange` in its own await continuation, so the
    // provenance is staged (not passed) to survive that suspension safely.
    await this._selectedResolver.resolve(values, {
      context: 'fetched selected items',
      render: true,
      updateInputDisplay: true,
      emitChange: true,
      scrollToSelected: this._config.scrollToSelected.enabled,
      changeProvenance: { reason: 'external-value-sync', ...(operationId !== undefined ? { operationId } : {}) },
    });
  }

  /**
   * Clear all selections
   */
  clear(): void {
    this._ensureRegistryCurrent();
    this._dispatchSelection({ type: 'CLEAR_SELECTION_REQUEST', reason: 'programmatic' }, 'clear');
    this._renderOptions();
    this._updateInputDisplay();
    this._emitChange({ reason: 'programmatic' });
    this._syncClearControlState();
  }

  /**
   * Clear search query and restore full option list
   */
  clearSearch(): void {
    if (this._dataLoadingConfig.protocol === 'acknowledged') {
      if (this._acknowledged.acknowledgedSearchMode === 'local') {
        // Local-page acknowledged clear (Issue #191): synchronize the
        // coordinator query through the existing local dispatch path so its
        // generation advances and a cleared query's in-flight completion becomes
        // `stale`, WITHOUT routing through `_handleSearch('')`. `_handleSearch`
        // opens the popup when closed and emits `onSearch`, which the previous
        // local clear never did; this preserves both interaction boundaries. A
        // pending projection defers the clear through the existing settlement
        // mechanism (no separate state machine).
        this._acknowledged.handleLocalSearchClear();
        return;
      }
      if (this._dataRequestCoordinator) {
        // Remote/hybrid acknowledged search: route through the canonical search
        // path (owned by the acknowledged controller); it restores the retained
        // browse snapshot and never falls through to the popup-opening path.
        this._input.value = '';
        this._handleSearch('');
        return;
      }
    }
    this._state.searchQuery = '';
    if (this._config.searchable) {
      this._input.value = '';
      if (this._state.selectedIndices.size > 0) {
        this._updateInputDisplay();
      }
    }
    this._renderOptions();
    this._syncClearControlState();
    this._chipPresenter.observeTargets();
    this._chipPresenter.refreshMeasurements();
  }

  /**
   * Open dropdown
   */
  open(): void {
    this._handleOpen();
  }

  /**
   * Close dropdown
   */
  close(): void {
    this._handleClose();
  }

  /**
   * Update component configuration
   */
  // W1-R9C configuration reconciliation steps (bodies preserved from the former
  // inline block in updateConfig; orchestration now lives in the coordinator).
  private _reconcileInputState(): void {
    if (this._input) {
      this._input.readOnly = !this._config.searchable;
      this._syncComboboxAccessibility();
      if (this._config.selection.mode === 'multi') {
        this._syncMultiSelectPlaceholderVisibility();
      } else if (this._state.selectedIndices.size === 0) {
        this._input.placeholder = this._config.placeholder || 'Select an option...';
      }
    }
  }

  private _reconcileClearControlAria(): void {
    if (this._clearControl) {
      this._clearControl.setAttribute('aria-label', this._config.clearControl.ariaLabel || 'Clear selection and search');
    }
  }

  private _reconcileClearControlIcon(): void {
    if (this._clearControlIcon) {
      // Use config icon if provided, otherwise default SVG
      if (this._config.clearControl.icon) {
        this._clearControlIcon.textContent = this._config.clearControl.icon;
      } else {
        this._clearControlIcon.innerHTML = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      }
    }
  }

  private _reconcileInputDisplay(): void {
    if (!this._isActivelyEditingSearchInput()) this._updateInputDisplay();
  }

  updateConfig(config: SelectInstanceConfig): void {
    this._invalidateGuardedMeasurements();
    this._realizedOptionStateKey = null;
    const previousMode = this._config.selection.mode;
    const previousEnabled = this._config.enabled;
    const previousOpenScrollEnabled = this._config.scrollToSelected.enabled;
    const previousDataLoadingConfig = this._dataLoadingConfig;
    let searchEligibilityBecameInactive = false;

    const { dataLoading, callbacks, selectedOptions, scrollToSelected, ...legacyConfig } = config;
    const legacyUpdate = { ...legacyConfig } as Partial<GlobalSelectConfig>;
    if (selectedOptions !== undefined) {
      const validation = validateSelectedOptionsConfig(selectedOptions);
      if (validation.valid) legacyUpdate.selectedOptions = validation.value as SelectedOptionsConfig;
    }
    if (scrollToSelected !== undefined) {
      const validation = validateScrollToSelectedConfig(scrollToSelected);
      if (validation.valid) legacyUpdate.scrollToSelected = validation.value as NonNullable<typeof legacyUpdate.scrollToSelected>;
    }
    let configErrorDetail: DataLoadingConfigErrorDetail | undefined;

    if (callbacks !== undefined && callbacks !== null) {
      const callbackInput = callbacks as typeof callbacks & {
        onDataLoadingConfigError?: ((detail: DataLoadingConfigErrorDetail) => void) | undefined;
      };
      if (Object.prototype.hasOwnProperty.call(callbackInput, 'onDataLoadingConfigError')) {
        this._dataLoadingConfigErrorCallback = callbackInput.onDataLoadingConfigError;
      }
      if (Object.prototype.hasOwnProperty.call(callbackInput, 'onDataRequestCancel')) {
        this._dataRequestCancelCallback = callbackInput.onDataRequestCancel;
      }
      if (Object.prototype.hasOwnProperty.call(callbackInput, 'onDataProjection')) {
        this._dataProjectionCallback = callbackInput.onDataProjection;
      }
      const legacyCallbacks = { ...callbackInput };
      delete legacyCallbacks.onDataLoadingConfigError;
      delete legacyCallbacks.onDataRequestCancel;
      delete legacyCallbacks.onDataProjection;
      legacyUpdate.callbacks = legacyCallbacks as Partial<CallbackConfig>;
    }

    this._config = this._mergeConfig(this._config, legacyUpdate);
    if (previousOpenScrollEnabled && !this._config.scrollToSelected.enabled) {
      this._openOptionsViewportAnchor = null;
      this._cancelOpenSelectedScroll();
    }

    if (dataLoading !== undefined) {
      const dataLoadingPrototype = dataLoading !== null && typeof dataLoading === 'object'
        ? Object.getPrototypeOf(dataLoading)
        : undefined;
      const candidate = dataLoadingPrototype === Object.prototype || dataLoadingPrototype === null
        ? { ...this._dataLoadingConfig, ...dataLoading }
        : dataLoading;
      const validation = validateDataLoadingConfig(candidate);

      if (validation.valid) {
        const wasRemoteEligible = previousDataLoadingConfig.protocol === 'acknowledged'
          && (previousDataLoadingConfig.searchMode === 'remote' || previousDataLoadingConfig.searchMode === 'hybrid')
          && Array.from(this._state.searchQuery.trim()).length >= previousDataLoadingConfig.minSearchCharacters;
        const becomesRemoteEligible = validation.value.protocol === 'acknowledged'
          && (validation.value.searchMode === 'remote' || validation.value.searchMode === 'hybrid')
          && Array.from(this._state.searchQuery.trim()).length >= validation.value.minSearchCharacters;
        searchEligibilityBecameInactive = wasRemoteEligible && !becomesRemoteEligible;
        this._dataLoadingConfig = validation.value;
        this._hasLastInvalidDataLoadingCandidate = false;
        this._lastInvalidDataLoadingCandidate = undefined;
      } else {
        const candidateSignature = createInvalidDataLoadingCandidateSignature(candidate, validation.issues);
        if (
          !this._hasLastInvalidDataLoadingCandidate ||
          !this._lastInvalidDataLoadingCandidate ||
          !invalidDataLoadingSignaturesEqual(this._lastInvalidDataLoadingCandidate, candidateSignature)
        ) {
          this._hasLastInvalidDataLoadingCandidate = true;
          this._lastInvalidDataLoadingCandidate = candidateSignature;
          configErrorDetail = { issues: validation.issues };
        }
      }
    }

    this._rebuildItemRegistry();
    if (previousEnabled !== this._config.enabled) {
      this._input.disabled = !this._config.enabled;
      if (!this._config.enabled && this._state.isOpen) {
        this._handleClose('disabled');
      }
      this._runEngineEffects(this._engine.dispatch({ type: 'DISABLED_CHANGED', disabled: !this._config.enabled }));
    }

    if (
      previousMode !== this._config.selection.mode &&
      this._config.limitations?.autoMitigateRuntimeModeSwitch
    ) {
      this.clear();
      this._track('limitation', 'runtimeModeSwitchMitigated', {
        from: previousMode,
        to: this._config.selection.mode,
      });
    } else if (previousMode !== this._config.selection.mode) {
      this._track('limitation', 'runtimeModeSwitchDetected', {
        from: previousMode,
        to: this._config.selection.mode,
      });
    }
    
    this._configurationLifecycle.reconcileConfiguration();

    this._acknowledged.onConfigUpdated(previousDataLoadingConfig, searchEligibilityBecameInactive);

    this._chipPresenter.observeTargets();
    this._chipPresenter.refreshMeasurements();

    if (configErrorDetail) {
      this._emit('dataLoadingConfigError', configErrorDetail);
      try {
        this._dataLoadingConfigErrorCallback?.(configErrorDetail);
      } catch (error) {
        this._handleError(error as Error);
      }
    }
  }

  /** Open the acknowledged request lifecycle after the host has installed listeners. */
  startDataLoading(): void {
    this._acknowledged.start();
  }

  /** Return detached coordinator state without exposing its canonical item storage. */
  getDataLoadingState(): DataLoadingStateSnapshot {
    return this._acknowledged.getDataLoadingState();
  }

  /** Synchronously accept/classify a host completion; DOM projection proceeds asynchronously. */
  completeDataRequest(completion: DataRequestCompletion): DataRequestCompletionResult {
    return this._acknowledged.completeDataRequest(completion);
  }

  /**
   * SM-144 — Refresh the localized presentation (labels, etc.) of the currently
   * accepted dataset without changing identity, order, pagination or selection.
   * Routes through the coordinator (the sole authority over accepted items),
   * never a bare registry rebuild, so cumulative acknowledged pages are
   * preserved and detached selected records refresh in place.
   *
   * Resolves once the requested revision's projection has settled (`applied`),
   * or reports `stale` / `invalid` / `unsupported` / `failed` honestly.
   */
  async refreshItemPresentation(
    resolve: ItemPresentationResolver,
    options: PresentationRefreshOptions,
  ): Promise<PresentationRefreshResult> {
    const result = await this._acknowledged.refreshItemPresentation(resolve, options);
    if (result.status === 'applied') {
      // _syncLegacySelectionFromEngine (reconcileAndProject) refreshes retained
      // detached-selected records whose key is now present in the refreshed
      // registry, then re-renders selected presentation.
      this._syncLegacySelectionFromEngine();
      if (!this._state.searchQuery && !this._isActivelyEditingSearchInput()) this._updateInputDisplay();
    }
    return result;
  }

  /**
   * SM-144 — Atomically replace the accepted dataset (acknowledged local-page
   * only) with an explicit page seed and `hasMore`, resetting pagination and
   * invalidating in-flight requests/projections. Selection is retained per the
   * documented identity contract.
   */
  async replaceDataSet(dataset: DatasetReplacement): Promise<DatasetReplacementResult> {
    const result = await this._acknowledged.replaceDataSet(dataset);
    if (result.status === 'applied') {
      // Reconcile retained selected records against the new registry.
      this._syncLegacySelectionFromEngine();
      if (!this._state.searchQuery && !this._isActivelyEditingSearchInput()) this._updateInputDisplay();
    }
    return result;
  }

  private _createCoordinatorConfig(): DataCoordinatorConfig {
    return {
      dataLoading: { ...this._dataLoadingConfig },
      infiniteScroll: {
        pageSize: this._config.infiniteScroll.pageSize,
        initialPage: this._config.infiniteScroll.initialPage,
      },
    };
  }

  private _ensureDataRequestCoordinator(): ReturnType<AcknowledgedRequestController['ensureCoordinator']> {
    return this._acknowledged.ensureCoordinator();
  }

  private async _startAcknowledgedDataLoading(): Promise<void> {
    return this._acknowledged.runStartTask();
  }

  private _mergeConfig<T extends Record<string, any>>(target: T, source: Partial<T>): T {
    const result: any = { ...target };

    // PERF: Avoid for...in, use Object.keys for predictable iteration
    const keys = Object.keys(source);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (!Object.prototype.hasOwnProperty.call(source, key)) continue;

      const sourceValue = (source as any)[key];
      if (sourceValue === undefined) continue;

      const targetValue = result[key];

      // Optional adapter props are commonly forwarded as undefined. Preserve
      // the existing/default config in that case instead of erasing a section.
      if (sourceValue === undefined) continue;

      if (sourceValue && typeof sourceValue === 'object' && !Array.isArray(sourceValue)) {
        result[key] = this._mergeConfig(
          targetValue && typeof targetValue === 'object' ? targetValue : {},
          sourceValue
        );
      } else {
        result[key] = sourceValue;
      }
    }

    return result as T;
  }

  private _handleClearControlClick(): void {
    const shouldClearSelection = this._config.clearControl.clearSelection !== false;
    const shouldClearSearch = this._config.clearControl.clearSearch !== false;

    const hadSelection = this._state.selectedIndices.size > 0;
    const hadSearch = this._state.searchQuery.length > 0;

    if (shouldClearSelection && hadSelection) {
      this.clear();
    }

    if (shouldClearSearch && hadSearch) {
      this.clearSearch();
    }

    this._emit('clear', {
      clearedSelection: shouldClearSelection && hadSelection,
      clearedSearch: shouldClearSearch && hadSearch,
    });

    this._config.callbacks.onClear?.({
      clearedSelection: shouldClearSelection && hadSelection,
      clearedSearch: shouldClearSearch && hadSearch,
    });

    this._applyFocusIntent('input', 'clear-control-complete');
  }

  private _syncClearControlState(): void {
    if (!this._clearControl || !this._inputContainer || !this._arrowContainer) return;

    const enabled = this._config.clearControl.enabled === true;
    const hasSelection = this._state.selectedIndices.size > 0;
    const visibleSearchQuery = this._acknowledgedPendingSearchQuery ?? this._state.searchQuery;
    const hasSearch = visibleSearchQuery.length > 0;
    const clearSelection = this._config.clearControl.clearSelection !== false;
    const clearSearch = this._config.clearControl.clearSearch !== false;
    const hasSomethingToClear = (clearSelection && hasSelection) || (clearSearch && hasSearch);
    const hideWhenEmpty = this._config.clearControl.hideWhenEmpty !== false;
    const visible = enabled && (!hideWhenEmpty || hasSomethingToClear);

    // Reserve the action area only while the clear control is actually visible.
    this._inputContainer.classList.toggle('has-clear-control', visible);
    this._arrowContainer.classList.toggle('with-clear-control', visible);
    this._clearControl.hidden = !visible;
    this._clearControl.disabled = !hasSomethingToClear;
    this._clearControl.setAttribute('aria-hidden', String(!visible));
  }

  /**
   * Set error state
   */
  setError(message: string): void {
    this._hasError = true;
    this._errorMessage = message;
    if (this._errorDescription) this._errorDescription.textContent = message;
    this._syncComboboxAccessibility();
    this._announce(`Error: ${message}`);
  }

  /**
   * Clear error state
   */
  clearError(): void {
    this._hasError = false;
    this._errorMessage = '';
    if (this._errorDescription) this._errorDescription.textContent = '';
    this._syncComboboxAccessibility();
  }

  /**
   * Set required state
   */
  setRequired(required: boolean): void {
    if (required) {
      this._input.setAttribute('required', '');
    } else {
      this._input.removeAttribute('required');
    }
    this._syncEngineSelectionConfig();
    this._syncComboboxAccessibility();
  }

  /**
   * Validate selection (for required fields)
   */
  validate(): boolean {
    const isRequired = this._input.hasAttribute('required');
    if (isRequired && this._state.selectedIndices.size === 0) {
      this.setError('Selection is required');
      return false;
    }
    this.clearError();
    return true;
  }

  /**
   * Render options based on current state
   */
  private _deriveVirtualizationScope(filteredIndices: readonly number[]): VirtualizationScope<SelectKey> {
    const keyForIndex = (index: number): SelectKey | undefined => this._itemRegistry.indexToKey.get(index);
    const filteredKeys = filteredIndices
      .map(keyForIndex)
      .filter((key): key is SelectKey => key !== undefined);
    return {
      dataKeys: this._itemRegistry.records.map((record) => record.key),
      filteredKeys,
      registeredKeys: Array.from(this._engine.state.registeredKeys),
      // The current chunked path schedules all filtered items for rendering;
      // this scaffold records that target set until bounded windows are wired.
      windowKeys: this._renderPlan.intendedRenderKeys.slice(),
      mountedKeys: this._getMountedVirtualizationKeys(this._optionsContainer.children),
      selectedKeys: new Set(this._engine.state.selectedKeys),
      activeKey: this._engine.state.activeKey,
    };
  }

  private _getMountedVirtualizationKeys(targets: ArrayLike<Element>): SelectKey[] {
    const keyForIndex = (index: number): SelectKey | undefined => this._itemRegistry.indexToKey.get(index);
    return Array.from(targets)
      .filter((target): target is HTMLElement => target instanceof HTMLElement
        && (target.hasAttribute('data-sm-selectable') || target.hasAttribute('data-selectable')))
      .map((target) => Number(target.getAttribute('data-sm-index') ?? target.getAttribute('data-index')))
      .filter(Number.isInteger)
      .map(keyForIndex)
      .filter((key): key is SelectKey => key !== undefined);
  }

  private _refreshMountedVirtualizationScope(): void {
    this._virtualizationScope = {
      ...this._virtualizationScope,
      mountedKeys: this._getMountedVirtualizationKeys(this._optionsContainer.children),
      registeredKeys: Array.from(this._engine.state.registeredKeys),
      selectedKeys: new Set(this._engine.state.selectedKeys),
      activeKey: this._engine.state.activeKey,
    };
  }

  private _appendMountedVirtualizationTargets(targets: ArrayLike<Element>): void {
    const mountedKeys = this._getMountedVirtualizationKeys(targets);
    this._virtualizationScope = {
      ...this._virtualizationScope,
      mountedKeys: [...new Set([...this._virtualizationScope.mountedKeys, ...mountedKeys])],
      registeredKeys: Array.from(this._engine.state.registeredKeys),
      selectedKeys: new Set(this._engine.state.selectedKeys),
      activeKey: this._engine.state.activeKey,
    };
  }

  private _createLegacyRenderPlan(
    filteredIndices: readonly number[],
    groupedPresentation: EnhancedSelectRenderPlan['groupedPresentation'] = [],
  ): EnhancedSelectRenderPlan {
    return buildLegacyRenderPlan({
      filteredIndices,
      groupedPresentation,
      indexToKey: this._itemRegistry.indexToKey,
      keyToIndex: this._itemRegistry.keyToIndex,
      selectedKeys: this._selectedOptionsSelectionAtOpen ?? this._engine.state.selectedKeys,
      projectSelectedFirst: this._usesSelectedFirstVisualOrder(),
    });
  }

  private _createVirtualRenderPlan(startIndex: number, endIndex: number): EnhancedSelectRenderPlan {
    return buildVirtualRenderPlan(this._renderPlan, startIndex, endIndex, this._itemRegistry.keyToIndex);
  }
  private _ensureGuardedVirtualizer(_filteredKeys: readonly SelectKey[]): ReturnType<GuardedVirtualizationController['ensureVirtualizer']> {
    return this._guarded.ensureVirtualizer();
  }

  private _resolveGuardedEstimatedItemHeight(): number {
    return this._guarded.resolveEstimatedItemHeight();
  }

  private _resolveGuardedViewportHeight(): number {
    return this._guarded.resolveViewportHeight();
  }

  private _clampGuardedScrollPosition(itemCount: number, viewportHeight: number): number {
    return this._guarded.clampScrollPosition(itemCount, viewportHeight);
  }

  private _appendGuardedTopSpacer(): void {
    this._guarded.appendTopSpacer();
  }

  private _appendGuardedBottomSpacer(): void {
    this._guarded.appendBottomSpacer();
  }

  private _applyGuardedWindowUpdate(
    update: { window: { startIndex: number; endIndex: number; windowSize: number }; scrollTop: number; viewportHeight: number },
    overscan = 0,
  ): boolean {
    return this._guarded.applyWindowUpdate(update, overscan);
  }

  private _scheduleGuardedVirtualWindowUpdate(): void {
    this._guarded.scheduleWindowUpdate();
  }

  private _cancelGuardedVirtualWindowUpdate(): void {
    this._guarded.cancelWindowUpdate();
  }

  private _applyGuardedScrollResult(result: Parameters<GuardedVirtualizationController['applyScrollResult']>[0]): boolean {
    return this._guarded.applyScrollResult(result);
  }

  /** Test-only activation seam; deliberately absent from public config/types. */
  private _enableAcknowledgedDataLoadingForTest(
    config: DataCoordinatorConfig,
    options: { hasMore?: boolean } = {},
  ): void {
    if (this._dataRequestCoordinator) {
      throw new Error('Acknowledged data loading is already enabled for this test instance');
    }
    const dataLoading = config.dataLoading;
    this._dataLoadingConfig = {
      protocol: dataLoading?.protocol ?? 'acknowledged',
      searchMode: dataLoading?.searchMode ?? 'local',
      paginationMode: dataLoading?.paginationMode ?? 'page',
      firstPage: dataLoading?.firstPage ?? 1,
      minSearchCharacters: dataLoading?.minSearchCharacters ?? 0,
      ...(dataLoading?.fetchLimit === undefined ? {} : { fetchLimit: dataLoading.fetchLimit }),
    };
    this._acknowledged.enableForTest(config, options);
  }

  /** Listener installation must precede this private test-only readiness gate. */
  private async _setAcknowledgedDataLoadingReadyForTest(): Promise<void> {
    return this._acknowledged.setReadyForTest();
  }

  private _dispatchAcknowledgedActions(actions: readonly DataCoordinatorAction[]): void {
    this._acknowledged.dispatchAcknowledgedActions(actions);
  }

  private _dispatchAcknowledgedEvent(name: string, detail: unknown): void {
    this._acknowledged.dispatchAcknowledgedEvent(name, detail);
  }

  /** Test-only completion seam; accepted snapshots are projected from coordinator state. */
  private async _completeDataRequestForTest(completion: unknown): Promise<string> {
    return this._acknowledged.completeForTest(completion);
  }

  /** Test-only NON-awaited completion seam (leaves the projection in flight). */
  private _acceptDataRequestForTest(completion: unknown): string {
    return this._acknowledged.acceptForTest(completion);
  }

  private _waitForAcknowledgedProjectionForTest(): Promise<void> {
    return this._acknowledged.waitForProjectionForTest();
  }

  private _failNextAcknowledgedProjectionForTest(stage: 'before-publish' | 'after-publish' = 'before-publish'): void {
    this._acknowledged.failNextProjection(stage);
  }

  /** Retries only from the canonical accepted coordinator snapshot, never a host payload. */
  private _retryAcknowledgedProjectionForTest(): Promise<void> {
    return this._acknowledged.retryProjectionForTest();
  }

  private _retryAcknowledgedProjection(): Promise<void> {
    return this._acknowledged.retryAcknowledgedProjection();
  }

  private _acknowledgedSnapshotDiffersFromLoadedItems(snapshot: DataCoordinatorSnapshot): boolean {
    return this._acknowledged.acknowledgedSnapshotDiffersFromLoadedItems(snapshot);
  }

  private _reconcileAcknowledgedSnapshot(snapshot: DataCoordinatorSnapshot): void {
    this._acknowledged.reconcileAcknowledgedSnapshot(snapshot);
  }

  private _projectAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
  ): Promise<void> {
    return this._acknowledged.projectAcknowledgedSnapshot(snapshot, request, commitPosition);
  }

  private _applyAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
    items: unknown[],
    stagedRegistry: import('../engine/item-registry.js').ItemRegistry<unknown, SelectKey>,
    groupedItems: GroupedItem[],
  ): Promise<void> {
    return this._acknowledged.applyAcknowledgedSnapshot(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
  }

  private _recordAcknowledgedProjectionFailure(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    error: unknown,
  ): void {
    this._acknowledged.recordAcknowledgedProjectionFailure(snapshot, request, error);
  }

  private _dispatchDataProjectionNotification(detail: DataProjectionEventDetail): void {
    this._acknowledged.dispatchDataProjectionNotification(detail);
  }

  private _dispatchPendingAcknowledgedSearchIntent(): void {
    this._acknowledged.dispatchPendingAcknowledgedSearchIntent();
  }

  /** Apply config/query changes coalesced while an accepted snapshot projected. */
  private _finishAcknowledgedProjectionSettlement(): void {
    this._acknowledged.finishAcknowledgedProjectionSettlement();
  }

  private _updateGuardedVirtualWindow(scrollTop: number, viewportHeight: number): boolean {
    return this._guarded.updateWindow(scrollTop, viewportHeight);
  }

  private _destroyGuardedVirtualizer(preserveRequestedMode = false): void {
    this._guarded.destroy(preserveRequestedMode);
  }

  private _invalidateGuardedMeasurements(): void {
    this._guarded.invalidateMeasurements();
  }

  private _syncGuardedOptionResizeTargets(): void {
    this._guarded.syncOptionResizeTargets();
  }

  private _materializeGuardedVirtualKey(key: SelectKey): boolean {
    return this._guarded.materializeKey(key);
  }

  private _refreshVirtualizationScope(filteredIndices: readonly number[]): void {
    this._virtualizationScope = this._deriveVirtualizationScope(filteredIndices);
  }

  private _clearBusyBucketContentObserver(): void {
    this._busyBucketContentObserver?.disconnect();
    this._busyBucketContentObserver = undefined;
  }

  private _hasAccessibleBusyContent(nodes: readonly Node[]): boolean {
    return nodes.some((node) => {
      if (node.nodeType === Node.TEXT_NODE) return Boolean(node.textContent?.trim());
      if (!(node instanceof Element)) return false;
      if (
        node.hasAttribute('hidden')
        || node.hasAttribute('inert')
        || node.getAttribute('aria-hidden')?.toLowerCase() === 'true'
      ) return false;
      if (['aria-label', 'aria-labelledby', 'alt', 'title'].some((name) => Boolean(node.getAttribute(name)?.trim()))) {
        return true;
      }
      return this._hasAccessibleBusyContent(Array.from(node.childNodes));
    });
  }

  private _syncBusyBucketContent(bucket: HTMLElement): void {
    if (bucket !== this._busyBucket) return;
    const contentSlot = bucket.querySelector<HTMLSlotElement>('slot[name="loading-content"]');
    const iconSlot = bucket.querySelector<HTMLSlotElement>('slot[name="loading-icon"]');
    if (!contentSlot || !iconSlot) return;
    const contentNodes = contentSlot.assignedNodes({ flatten: true });
    const iconNodes = iconSlot.assignedNodes({ flatten: true });
    const hasContent = contentNodes.length > 0;
    const hasAccessibleContent = this._hasAccessibleBusyContent(contentNodes);
    const icon = bucket.querySelector<HTMLElement>('.busy-icon');
    icon?.toggleAttribute(
      'hidden',
      this._config.busyBucket.showSpinner === false && iconNodes.length === 0,
    );
    const content = bucket.querySelector<HTMLElement>('.busy-content');
    content?.toggleAttribute('hidden', !hasContent);
    bucket.classList.toggle(
      'busy-bucket--replace',
      this._config.busyBucket.contentMode === 'replace' && hasAccessibleContent,
    );
    const message = bucket.querySelector<HTMLElement>('.busy-message');
    if (message) {
      const needsAccessibleFallback = this._config.busyBucket.contentMode === 'replace' && !hasAccessibleContent;
      message.toggleAttribute('hidden', this._config.busyBucket.showMessage === false && !needsAccessibleFallback);
      if (needsAccessibleFallback && !message.textContent?.trim()) {
        message.textContent = this._config.busyBucket.message || 'Loading...';
      }
    }
  }

  private _createBusyBucket(): HTMLElement {
    const bucket = document.createElement('div');
    bucket.setAttribute('part', 'loading');
    bucket.setAttribute('role', 'status');
    bucket.setAttribute('aria-live', 'polite');
    bucket.setAttribute('aria-atomic', 'true');
    bucket.className = 'busy-bucket';
    this._busyBucket = bucket;
    this._syncLoaderClassNames();

    const icon = document.createElement('div');
    icon.className = 'busy-icon';
    icon.setAttribute('part', 'loading-icon');
    icon.setAttribute('aria-hidden', 'true');
    const iconSlot = document.createElement('slot');
    iconSlot.name = 'loading-icon';
    if (this._config.busyBucket.showSpinner !== false) {
      const spinner = document.createElement('div');
      spinner.className = 'spinner';
      spinner.setAttribute('part', 'loading-spinner');
      spinner.setAttribute('aria-hidden', 'true');
      iconSlot.appendChild(spinner);
    }
    icon.appendChild(iconSlot);
    bucket.appendChild(icon);

    const message = document.createElement('div');
    message.className = 'busy-message';
    message.setAttribute('part', 'loading-message');
    message.textContent = this._config.busyBucket.message ?? 'Loading...';
    message.toggleAttribute('hidden', this._config.busyBucket.showMessage === false);
    bucket.appendChild(message);

    const content = document.createElement('div');
    content.className = 'busy-content';
    content.setAttribute('part', 'loading-content');
    const contentSlot = document.createElement('slot');
    contentSlot.name = 'loading-content';
    content.appendChild(contentSlot);
    bucket.appendChild(content);

    const syncContent = () => this._syncBusyBucketContent(bucket);
    contentSlot.addEventListener('slotchange', syncContent);
    iconSlot.addEventListener('slotchange', syncContent);
    syncContent();
    if (typeof MutationObserver !== 'undefined') {
      this._clearBusyBucketContentObserver();
      this._busyBucketContentObserver = new MutationObserver(syncContent);
      this._busyBucketContentObserver.observe(this, { childList: true, subtree: true, characterData: true });
    }

    return bucket;
  }

  private _appendBusyBucket(): HTMLElement {
    const bucket = this._createBusyBucket();
    this._optionsContainer.appendChild(bucket);
    this._syncBusyBucketContent(bucket);
    return bucket;
  }

  private _createSearchingState(): HTMLDivElement {
    const searching = document.createElement('div');
    searching.className = 'searching-state';
    searching.setAttribute('part', 'loading searching');
    searching.setAttribute('role', 'status');
    searching.setAttribute('aria-live', 'polite');
    searching.setAttribute('aria-atomic', 'true');

    const spinner = document.createElement('span');
    spinner.className = 'searching-spinner';
    spinner.setAttribute('part', 'searching-spinner');
    spinner.setAttribute('aria-hidden', 'true');

    const message = document.createElement('span');
    message.className = 'searching-message';
    message.setAttribute('part', 'searching-message');
    message.textContent = this._config.searchingMessage ?? 'Searching...';

    searching.append(spinner, message);
    this._syncLoaderClassNames(searching);
    return searching;
  }

  /**
   * SM-202 B1 — semantic fingerprint of the option DOM that the current render
   * would produce. Captures every input that can change a realized row (source
   * items + order, filter query, grouped presentation, selected-first
   * snapshot, selection/active indices, disabled state, renderer/config
   * identity and direction).
   *
   * Returns `null` when the realization cannot be safely proven reusable: a
   * busy/loading state, guarded virtualization, a grouped list, etc.
   */
  private _computeRealizedOptionStateKey(
    filteredIndices: readonly number[],
    groupedCount: number,
    query: string,
    direction: 'ltr' | 'rtl',
    getValue: (item: any) => any = this._config.serverSide.getValueFromItem || ((item: any) => item?.value ?? item),
    getLabel: (item: any) => string = this._config.serverSide.getLabelFromItem || ((item: any) => item?.label ?? String(item)),
  ): string | null {
    if (this._state.isBusy || this._guarded.hasVirtualizer) return null;
    // Load-more / infinite-scroll triggers and busy buckets are realized as
    // siblings of the option rows; their lifecycle (IntersectionObserver
    // targets, sentinels) is owned by the render path, so reuse is limited to
    // lists that do not render them.
    if (this._config.loadMore.enabled || this._config.infiniteScroll.enabled) return null;
    if (this._shouldRenderLoadMoreTrigger()) return null;
    const items = this._state.loadedItems;
    const parts: string[] = [];
    parts.push(`q:${query}`);
    parts.push(`g:${groupedCount}`);
    parts.push(`dir:${direction}`);
    parts.push(`renderer:${this._optionRenderer ? 'custom' : 'builtin'}`);
    parts.push(`mode:${this._config.selection.mode}`);
    parts.push(`max:${this._config.selection.maxSelections ?? 0}`);
    parts.push(`remove:${this._config.selection.showRemoveButton ? 1 : 0}`);
    parts.push(`removeIcon:${this._config.selection.removeButtonIcon ?? ''}`);
    parts.push(`classMap:${JSON.stringify(this._classMap ?? null)}`);
    parts.push(`classNames:${JSON.stringify(this._config.styles.classNames ?? null)}`);
    parts.push(`selectedFirst:${this._usesSelectedFirstVisualOrder() ? 1 : 0}`);
    parts.push(`filtered:${filteredIndices.length}`);
    for (const index of filteredIndices) {
      const item = items[index] as any;
      if (item === undefined || item === null) {
        parts.push(`${index}::`);
        continue;
      }
      let valueText = '';
      let labelText = '';
      try { valueText = String(getValue(item)); } catch { valueText = '\u0000'; }
      try { labelText = String(getLabel(item)); } catch { labelText = '\u0000'; }
      parts.push(`${index}:${valueText}\u0001${labelText}\u0001${item.disabled ? 1 : 0}`);
    }
    parts.push(`selected:${Array.from(this._state.selectedIndices).sort((a, b) => a - b).join(',')}`);
    parts.push(`active:${this._state.activeIndex}`);
    return parts.join('|');
  }

  private _renderOptions(): void {
    this._busyPresentation.sync();
    this._clearBusyBucketContentObserver();
    this._busyBucket = undefined;
    this._ensureRegistryCurrent();
    const scrollTopBeforeRender = this._optionsContainer.scrollTop;
    const { id: renderCycleId } = this._renderScheduler.begin();
    this._guarded.captureScrollTop(this._optionsContainer.scrollTop);
    // SM-202 B1 — reuse the already-realized option DOM when this render's
    // semantic inputs are identical to those the DOM was built from.
    const reuseDirection = this._config.direction ?? 'ltr';
    const reuseQuery = this._acknowledgedSearchMode === 'remote'
      ? ''
      : this._state.searchQuery.toLowerCase().trim();
    const reuseGetValue = this._config.serverSide.getValueFromItem || ((item: any) => item?.value ?? item);
    const reuseGetLabel = this._config.serverSide.getLabelFromItem || ((item: any) => item?.label ?? String(item));
    // Only compute the fingerprint when a realized DOM exists to compare against;
    // cold renders fall straight through to the rebuild path and record the key
    // at completion for a future reopen.
    let reuseCandidate: { filteredIndices: number[]; groupedCount: number } | null = null;
    let reuseKey: string | null = null;
    if (
      this._realizedOptionStateKey !== null
      && this._optionsContainer.children.length > 0
      && !this._state.isSearching
      && !this._guarded.isActive
      && this._state.groupedItems.length === 0
    ) {
      const indices: number[] = [];
      this._state.loadedItems.forEach((item, index) => {
        if (reuseQuery) {
          try {
            const label = String(reuseGetLabel(item)).toLowerCase();
            if (!label.includes(reuseQuery)) return;
          } catch (_e) {
            return;
          }
        }
        indices.push(index);
      });
      reuseCandidate = { filteredIndices: indices, groupedCount: 0 };
      reuseKey = this._computeRealizedOptionStateKey(
        reuseCandidate.filteredIndices,
        0,
        reuseQuery,
        reuseDirection,
        reuseGetValue,
        reuseGetLabel,
      );
    }
    if (
      reuseKey !== null
      && this._realizedOptionStateKey === reuseKey
      && this._optionsContainer.children.length > 0
      && reuseCandidate !== null
    ) {
      const filteredIndicesForScope = reuseCandidate.filteredIndices;
      this._renderPlan = this._createLegacyRenderPlan(filteredIndicesForScope);
      this._registerShadowItems(this._renderPlan.filteredIndices);
      this._refreshVirtualizationScope(this._renderPlan.filteredIndices);
      this._refreshMountedVirtualizationScope();
      if (this._state.isOpen && this._dropdown.style.display === 'none') {
        this._dropdown.style.display = 'block';
      }
      this._syncEmptyStateContext(null);
      this._syncRenderedOptionAccessibility();
      this._syncLegacyActiveAria();
      this._finalizePerfMarks();
      this._resolveRenderCycle(renderCycleId, true);
      return;
    }
    this._realizedOptionStateKey = null;
    
    // Cleanup observer
    if (this._loadMoreTrigger && this._intersectionObserver) {
      this._intersectionObserver.unobserve(this._loadMoreTrigger);
    }
    if (this._dataRequestCoordinator) this._loadMoreTrigger = undefined;
    
    this._unobserveGuardedOptionResizeTargets();
    // Clear options container
    this._optionsContainer.innerHTML = '';
    let filteredIndicesForScope: number[] = [];
    let guardedScrollTopToRestore: number | null = null;
    let renderedEmptyStateContext: EmptyStateContext | null = null;
    
    // Ensure dropdown only contains options container (cleanup legacy direct children)
    // We need to preserve optionsContainer, so we can't just clear dropdown.innerHTML
    // But we can check if there are other children and remove them
    Array.from(this._dropdown.children).forEach(child => {
      if (child !== this._optionsContainer) {
        this._dropdown.removeChild(child);
      }
    });
    
    // Ensure dropdown is visible if we are rendering options
    if (this._state.isOpen && this._dropdown.style.display === 'none') {
      this._dropdown.style.display = 'block';
    }
    
    // Show searching state (exclusive state)
    if (this._state.isSearching) {
      this._realizedOptionStateKey = null;
      this._registerShadowItems([]);
      this._renderPlan = this._createLegacyRenderPlan([]);
      this._refreshVirtualizationScope(filteredIndicesForScope);
      this._syncLegacyActiveAria();
      const searching = this._createSearchingState();
      this._optionsContainer.appendChild(searching);
      this._syncEmptyStateContext(null);
      this._resolveRenderCycle(renderCycleId, true);
      return;
    }
    
    const getValue = this._config.serverSide.getValueFromItem || ((item) => (item as any)?.value ?? item);
    const getLabel = this._config.serverSide.getLabelFromItem || ((item) => (item as any)?.label ?? String(item));
    
    // Filter items by search query. Trim to match the search/notification
    // lifecycle (_filterItemsByQuery and the minSearchCharacters gate both trim).
    // Without the trim, a query carrying leading/trailing whitespace (common when
    // pasting clipboard text) passes _handleSearch's trimmed filter and notifies a
    // non-zero count, but the render filter below matches on the untrimmed string
    // and renders an empty popup. See SM-1.25.1-CLIPBOARD-01.
    const query = this._acknowledgedSearchMode === 'remote'
      ? ''
      : this._state.searchQuery.toLowerCase().trim();
    if (this._guarded.measurementQuery !== null && this._guarded.measurementQuery !== query) {
      this._invalidateGuardedMeasurements();
      this._realizedOptionStateKey = null;
    }
    this._guarded.setMeasurementQuery(query);
    
    // Handle Grouped Items Rendering (when no search query)
    if (this._state.groupedItems.length > 0 && !query) {
      this._realizedOptionStateKey = null;
      this._destroyGuardedVirtualizer();
      const groupedPresentation = buildGroupedSource(
        this._state.groupedItems,
        this._state.loadedItems,
        this._itemRegistry.indexToKey,
        this._selectedOptionsSelectionAtOpen ?? this._engine.state.selectedKeys,
        this._usesSelectedFirstVisualOrder(),
      );
      const groupedIndices = groupedPresentation.flatMap(({ orderedKeys }) => orderedKeys
        .map((key) => this._itemRegistry.keyToIndex.get(key))
        .filter((index): index is number => index !== undefined));
      this._renderPlan = this._createLegacyRenderPlan(groupedIndices, groupedPresentation);
      filteredIndicesForScope = this._renderPlan.filteredIndices;
      this._registerShadowItems(filteredIndicesForScope);
      this._refreshVirtualizationScope(filteredIndicesForScope);
      this._renderPlan.groupedPresentation.forEach(({ group, groupIndex, orderedKeys }) => {
        const header = buildGroupHeader(group, groupIndex, {
          renderer: this.groupHeaderRenderer,
          customClassName: this._config.styles.classNames?.groupHeader,
        });
        this._optionsContainer.appendChild(header);

        orderedKeys.forEach((key) => {
          const index = this._itemRegistry.keyToIndex.get(key);
          if (index !== undefined) {
            const item = this._state.loadedItems[index];
            this._renderSingleOption(item, index, getValue, getLabel);
          }
        });
      });
    } else {
      // Normal rendering (flat list or filtered)
      const computedFilteredIndices: number[] = [];
      this._state.loadedItems.forEach((item, index) => {
        if (query) {
          try {
            const label = String(getLabel(item)).toLowerCase();
            if (!label.includes(query)) return;
          } catch (_e) {
            return;
          }
        }

        computedFilteredIndices.push(index);
      });
      this._renderPlan = this._createLegacyRenderPlan(computedFilteredIndices);
      filteredIndicesForScope = this._renderPlan.filteredIndices;
      this._registerShadowItems(filteredIndicesForScope);
      if (this._guarded.isActive && !this._guarded.hasVirtualizer) {
        this._ensureGuardedVirtualizer(this._renderPlan.filteredKeys);
        this._guarded.setViewportHeight(this._resolveGuardedViewportHeight());
        // A data reorder/filter may have invalidated the old virtualizer, but
        // the physical position is still available before the DOM is cleared.
        this._guarded.setScrollTop(scrollTopBeforeRender);
      }
      const guardedVirtualizer = this._guarded.virtualizerInstance;
      if (guardedVirtualizer) {
        const measuredViewportHeight = this._resolveGuardedViewportHeight();
        if (measuredViewportHeight > 0) {
          this._guarded.setViewportHeight(measuredViewportHeight);
        }
        const scrollTop = this._clampGuardedScrollPosition(
          this._renderPlan.filteredKeys.length,
          this._guarded.virtualViewportHeight,
        );
        guardedScrollTopToRestore = scrollTop;
        const update = guardedVirtualizer.updateWindow(
          scrollTop,
          this._guarded.virtualViewportHeight,
        );
        if (update) {
          this._applyGuardedWindowUpdate(update, this._guarded.currentOverscan);
        } else {
          this._guarded.clearWindow();
        }
      }
      const guardedWindow = this._guarded.currentWindow;
      if (guardedWindow) {
        this._renderPlan = this._createVirtualRenderPlan(
          guardedWindow.startIndex,
          guardedWindow.endIndex,
        );
      }
      const filteredIndices = this._renderPlan.filteredIndices;
      this._refreshVirtualizationScope(filteredIndicesForScope);
      this._appendGuardedTopSpacer();

      if (this._renderPlan.filteredKeys.length === 0 && !this._state.isBusy) {
        renderedEmptyStateContext = this._state.searchQuery
          ? { query: this._state.searchQuery, reason: 'no-results' }
          : { query: '', reason: 'no-options' };
        this._appendEmptyState(renderedEmptyStateContext);
      } else {
        const shouldIncrementalRender =
          !this._guarded.hasVirtualizer
          && this._config.virtualize !== false
          && this._state.groupedItems.length === 0
          && filteredIndices.length > 300;

        if (shouldIncrementalRender) {
          this._realizedOptionStateKey = null;
          const chunkSize = 80;
          let cursor = 0;
          let maxRenderTarget = 0;

          if (
            this._state.isOpen
            && this._config.scrollToSelected.enabled
            && this._scrollToSelectedConfigAtOpen.enabled
            && this._scrollToSelectedConfigAtOpen.onOpen !== 'preserve'
          ) {
            const targetKey = resolveSelectedTargetKey(
              this._renderPlan.filteredKeys,
              this._engine.state.selectedKeys,
              this._scrollToSelectedConfigAtOpen.multiSelectTarget,
            );
            const targetPosition = targetKey === null
              ? undefined
              : this._renderPlan.displayIndexByKey.get(targetKey);
            if (targetPosition !== undefined) maxRenderTarget = targetPosition + 20;
          }

          const renderChunk = () => {
            if (!this._renderScheduler.isCurrent(renderCycleId)) {
              this._resolveRenderCycle(renderCycleId, false);
              return;
            }

            const fragment = document.createDocumentFragment();
            const chunkEnd = Math.min(Math.max(cursor + chunkSize, maxRenderTarget), filteredIndices.length);
            maxRenderTarget = 0; // Reset after fast-forwarding

            for (; cursor < chunkEnd; cursor += 1) {
              const itemIndex = filteredIndices[cursor];
              const item = this._state.loadedItems[itemIndex];
              this._renderSingleOption(item, itemIndex, getValue, getLabel, fragment);
            }

            const renderedTargets = Array.from(fragment.children);
            const existingBusyBucket = this._optionsContainer.querySelector('.busy-bucket');
            if (existingBusyBucket) this._optionsContainer.insertBefore(fragment, existingBusyBucket);
            else this._optionsContainer.appendChild(fragment);
            this._appendMountedVirtualizationTargets(renderedTargets);
            // SM-202 B2 — sync ARIA only for the rows this chunk appended. The
            // previous code re-scanned and re-synced every mounted row on each
            // chunk (O(N^2/chunk)); each row is still synced as soon as it is
            // mounted, so mid-chunk observation and the final state are unchanged.
            this._syncRenderedOptionAccessibility(renderedTargets);
            this._syncLegacyActiveAria();

            if (cursor < filteredIndices.length) {
              if (
                this._busyPresentation.visible
                && this._config.busyBucket.enabled
                && !this._optionsContainer.querySelector('.busy-bucket')
              ) {
                this._appendBusyBucket();
              }
              this._requestLifecycleFrame(renderChunk);
            } else {
              if (!this._renderScheduler.isCurrent(renderCycleId)) {
                this._resolveRenderCycle(renderCycleId, false);
                return;
              }

              if (!this._state.isBusy && this._shouldRenderLoadMoreTrigger()) {
                this._addLoadMoreTrigger();
              }

              this._finalizePerfMarks();
              this._realizedOptionStateKey = this._state.groupedItems.length === 0 && !this._state.isSearching
                ? this._computeRealizedOptionStateKey(
                  filteredIndices,
                  0,
                  reuseQuery,
                  reuseDirection,
                  reuseGetValue,
                  reuseGetLabel,
                )
                : null;
              this._resolveRenderCycle(renderCycleId, true);
            }
          };

          renderChunk();
          this._syncEmptyStateContext(null);
          return;
        }

        filteredIndices.forEach((itemIndex) => {
          const item = this._state.loadedItems[itemIndex];
          this._renderSingleOption(item, itemIndex, getValue, getLabel);
        });
        // SM-202 B1: record the semantic fingerprint of the fully appended rows
        // so an unchanged later render (e.g. close+reopen) can reuse them.
        this._realizedOptionStateKey = this._state.groupedItems.length === 0 && !this._state.isSearching
          ? this._computeRealizedOptionStateKey(
            filteredIndices,
            0,
            reuseQuery,
            reuseDirection,
            reuseGetValue,
            reuseGetLabel,
          )
          : null;
      }
      this._appendGuardedBottomSpacer();
    }
    
    this._refreshMountedVirtualizationScope();
    if (this._busyPresentation.visible && this._config.busyBucket.enabled) {
      this._appendBusyBucket();
    }
    // The load-more trigger follows logical busy state, not any optional
    // visual minimum-display hold after a request has already completed.
    if ((!this._dataRequestCoordinator || !this._state.isBusy) && this._shouldRenderLoadMoreTrigger()) {
      this._addLoadMoreTrigger();
    }

    // Rebuilding the list temporarily removes its spacer geometry. Browsers
    // clamp scrollTop during that interval, so restore the logical position
    // only after the new top/bottom spacers and mounted rows are present.
    if (guardedScrollTopToRestore !== null) {
      this._optionsContainer.scrollTop = guardedScrollTopToRestore;
    }

    this._syncEmptyStateContext(renderedEmptyStateContext);
    this._syncRenderedOptionAccessibility();
    this._syncLegacyActiveAria();
    this._syncGuardedOptionResizeTargets();
    this._finalizePerfMarks();
    this._resolveRenderCycle(renderCycleId, true);
    
  }

  private _waitForRenderCycle(renderCycleId: number): Promise<boolean> {
    return this._renderScheduler.waitFor(renderCycleId);
  }

  private _resolveRenderCycle(renderCycleId: number, completed: boolean): void {
    this._renderScheduler.complete(renderCycleId, completed);
  }

  private _resolvePendingRenderCycles(completed: boolean, beforeCycleId = Number.POSITIVE_INFINITY): void {
    this._renderScheduler.resolvePending(completed, beforeCycleId);
  }
  private _unobserveGuardedOptionResizeTargets(): void {
    this._guarded.unobserveOptionResizeTargets();
  }

  private _renderSingleOption(
    item: any,
    index: number,
    getValue: (item: any) => any,
    getLabel: (item: any) => string,
    targetContainer: Node = this._optionsContainer,
  ) {
    this._optionRealizer.renderSingle({ item, index, getValue, getLabel }, targetContainer);
  }

  /** Keep custom option active classes aligned with the engine, including previous class maps. */
  private _syncCustomOptionActiveClasses(option: HTMLElement, active: boolean): void {
    this._customOptions.syncActiveClasses(option, active);
  }

  private _normalizeCustomOptionElement(element: HTMLElement | null | undefined, meta: CustomOptionMeta): HTMLElement {
    return this._customOptions.normalizeElement(element, meta);
  }

  private _addLoadMoreTrigger(): void {
    const container = document.createElement('div');
    container.className = 'load-more-container';
    container.setAttribute('part', 'load-more-container');

    if (this._dataRequestCoordinator) {
      const shouldObserve = this._config.infiniteScroll.enabled
        && Boolean(this._intersectionObserver)
        && this._acknowledgedReady;
      let sentinel: HTMLElement | undefined;

      if (shouldObserve) {
        sentinel = this._acknowledgedSentinel ?? document.createElement('div');
        sentinel.className = 'infinite-scroll-sentinel';
        sentinel.style.height = '10px';
        sentinel.style.width = '100%';
        sentinel.style.opacity = '0';
        sentinel.setAttribute('aria-hidden', 'true');
        this._acknowledgedSentinel = sentinel as HTMLDivElement;
        this._loadMoreTrigger = sentinel;
        container.appendChild(sentinel);
      }

      // Keep an explicit keyboard-accessible path even when automatic
      // observation is enabled, and use it as the fallback if IO is absent.
      if (this._config.loadMore.enabled || this._config.infiniteScroll.enabled) {
        const button = document.createElement('button');
        button.className = 'load-more-button';
        button.setAttribute('part', 'load-more-button');
        button.textContent = this._config.loadMore.label ?? `Load ${this._config.loadMore.itemsPerLoad} more`;
        button.addEventListener('click', () => this._loadMoreItems('manual'));
        container.appendChild(button);
        if (!sentinel) this._loadMoreTrigger = button;
      }

      this._optionsContainer.appendChild(container);

      if (sentinel && this._intersectionObserver) {
        try {
          this._intersectionObserver.observe(sentinel);
        } catch (_error) {
          this._intersectionObserver.disconnect();
          this._intersectionObserver = undefined;
          sentinel.remove();
          this._loadMoreTrigger = container.querySelector<HTMLElement>('.load-more-button') ?? undefined;
        }
      }
      return;
    }
    
    if (this._config.infiniteScroll.enabled) {
      // Infinite Scroll: Render an invisible sentinel
      // It must have some height to be intersected
      const sentinel = document.createElement('div');
      sentinel.className = 'infinite-scroll-sentinel';
      sentinel.style.height = '10px';
      sentinel.style.width = '100%';
      sentinel.style.opacity = '0'; // Invisible
      sentinel.setAttribute('aria-hidden', 'true');
      
      this._loadMoreTrigger = sentinel;
      container.appendChild(sentinel);
    } else {
      // Manual Load More: Render a button
      const button = document.createElement('button');
      button.className = 'load-more-button';
      button.setAttribute('part', 'load-more-button');
      button.textContent = this._config.loadMore.label ?? `Load ${this._config.loadMore.itemsPerLoad} more`;
      button.addEventListener('click', () => this._loadMoreItems());
      
      this._loadMoreTrigger = button;
      container.appendChild(button);
    }
    
    this._optionsContainer.appendChild(container);
    
    // Setup intersection observer for auto-load
    if (this._intersectionObserver && this._loadMoreTrigger) {
      this._intersectionObserver.observe(this._loadMoreTrigger);
    }
  }

  private _shouldRenderLoadMoreTrigger(): boolean {
    if (!this._config.loadMore.enabled && !this._config.infiniteScroll.enabled) return false;
    if (this._dataLoadingConfig.protocol === 'acknowledged'
      && (!this._dataRequestCoordinator || !this._acknowledgedReady)) return false;
    if (!this._dataRequestCoordinator) return this._state.loadedItems.length > 0;
    const snapshot = this._dataRequestCoordinator.getSnapshot();
    if (snapshot.status === 'resource-limited') return false;
    return snapshot.hasMore
      || snapshot.error !== null
      || snapshot.status === 'empty'
      || snapshot.status === 'failed'
      || snapshot.status === 'cancelled';
  }
}

// Register custom element
if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}
