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
import { SelectOption } from './select-option.js';
import { arrayIncludesValue } from '../utils/value-equality.js';
import {
  createVisualNavigationModel,
  resolveVisualBoundary,
  resolveVisualMovement,
  resolveVisualRange,
  type VisualNavigationModel,
} from '../utils/visual-navigation.js';
import { Virtualizer, type VirtualizerScrollResult } from '../utils/virtualizer.js';
import { projectSelectedOptionGroups, projectSelectedOptionKeys } from '../utils/selected-options-projection.js';
import { resolveSelectedTargetKey } from '../utils/selected-target-resolver.js';
import {
  DataRequestCoordinator,
  type DataCoordinatorAction,
  type DataCoordinatorConfig,
  type DataCoordinatorSnapshot,
  type DataRequest,
  type DataSearchMode,
} from '../data-loading/request-coordinator.js';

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

interface LegacySelectedEntry {
  key: SelectKey;
  index: number;
  item: unknown;
}

type SelectedLabelTooltipContent = {
  kind: 'selected-label' | 'search-query';
  text: string;
};

interface EnhancedSelectRenderPlan {
  mode: 'legacy-full' | 'virtual-window';
  /** Source indices in displayed order; values remain source identities. */
  filteredIndices: number[];
  /** Stable keys in the order presented to rendering and virtualization. */
  filteredKeys: SelectKey[];
  intendedRenderKeys: SelectKey[];
  /** Position in filteredKeys, independent from the registry source index. */
  displayIndexByKey: ReadonlyMap<SelectKey, number>;
  /** Original registry index for each stable key. */
  sourceIndexByKey: ReadonlyMap<SelectKey, number>;
  /** @deprecated Internal compatibility alias for displayIndexByKey. */
  filteredIndexByKey: ReadonlyMap<SelectKey, number>;
  /** Group headers stay structural; each entry carries its own ordered option keys. */
  groupedPresentation: Array<{ group: GroupedItem; groupIndex: number; orderedKeys: readonly SelectKey[] }>;
}

interface OptionsViewportAnchor {
  key: SelectKey | null;
  /** Option top relative to the options viewport's top edge. */
  offset: number;
  scrollTop: number;
  order: readonly SelectKey[];
}

interface AcknowledgedProjectionDiagnostic {
  requestId: string;
  queryGeneration: number;
  message: string;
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

export class EnhancedSelect extends HTMLElement implements EnhancedSelectAcknowledgedSurface {
  static get observedAttributes(): string[] {
    return ['aria-label', 'aria-description', 'aria-busy', 'style', 'class', 'dir'];
  }

  /** live set of all connected instances; used to auto-close siblings */
  private static _instances: Set<EnhancedSelect> = new Set();
  private static readonly _MIRRORED_STYLES_SCOPE_CLASS = 'smilodon-mirrored-styles-scope';
  private static readonly _MIRRORED_STYLESHEET_CACHE_LIMIT = 32;
  private static readonly _mirroredStylesheetTextCache = new Map<string, {
    promise: Promise<string | null>;
    lastUsed: number;
  }>();

  private _config: GlobalSelectConfig;
  private _dataLoadingConfig: ResolvedDataLoadingConfig = { ...LEGACY_DATA_LOADING_CONFIG };
  private _dataLoadingConfigErrorCallback?: (detail: DataLoadingConfigErrorDetail) => void;
  private _dataRequestCancelCallback?: (detail: DataRequestCancelNotification) => void;
  private _dataProjectionCallback?: (detail: DataProjectionEventDetail) => void;
  private _hasLastInvalidDataLoadingCandidate = false;
  private _lastInvalidDataLoadingCandidate?: InvalidDataLoadingCandidateSignature;
  private _shadow: ShadowRoot;
  private _container: HTMLElement;
  private _inputContainer: HTMLElement;
  private _inputContent: HTMLElement;
  private _input: HTMLInputElement;
  private _selectedLabelTooltip: HTMLDivElement;
  private _selectedLabelTooltipTextMeasure: HTMLSpanElement;
  private _selectedLabelTooltipTrigger: HTMLElement | null = null;
  private _selectedLabelTooltipPointerTrigger: HTMLElement | null = null;
  private _selectedLabelTooltipFocusTrigger: HTMLElement | null = null;
  private _selectedLabelTooltipPointerInside = false;
  private _selectedLabelTooltipDismissedTrigger: HTMLElement | null = null;
  private _selectedLabelTooltipHideTimer: number | null = null;
  private _selectedLabelTooltipResizeObserver: ResizeObserver | null = null;
  private _selectedLabelTooltipMeasureFrame: number | null = null;
  private _selectedLabelKeys = new WeakMap<HTMLElement, SelectKey>();
  private _dropdown: HTMLElement;
  private _dropdownConfigInlineStyles = new Map<string, DropdownInlineStyleOwnership>();
  private _optionsContainer: HTMLElement;
  private _loadMoreTrigger?: HTMLElement;
  private _acknowledgedSentinel?: HTMLDivElement;
  private _busyBucket?: HTMLElement;
  private _managedLoaderClasses = new Set<string>();
  private _busyBucketContentObserver?: MutationObserver;
  private _busyPresentationVisible = false;
  private _busyPresentationStartedAt: number | null = null;
  private _busyPresentationGeneration = 0;
  private _busyPresentationHideTimer: number | null = null;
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
  // Null keeps the public/default renderer on its legacy full path. This
  // private state is only used by guarded virtualization integration.
  private _guardedVirtualWindow: { startIndex: number; endIndex: number } | null = null;
  private _guardedVirtualizer: Virtualizer | null = null;
  private _guardedVirtualizationRequested = false;
  private _guardedVirtualizerKeys: SelectKey[] = [];
  private _guardedMeasurementQuery: string | null = null;
  private _guardedOptionResizeObserver: ResizeObserver | null = null;
  private _guardedObservedOptions = new Set<HTMLElement>();
  private _guardedObserverSeenOptions = new WeakSet<HTMLElement>();
  private _guardedOptionMeasurements = new WeakMap<HTMLElement, { key: SelectKey; index: number; generation: number }>();
  private _guardedMeasurementGeneration = 0;
  private _guardedVirtualScrollTop = 0;
  private _guardedVirtualViewportHeight = 0;
  private _guardedVirtualOverscan = 0;
  private _guardedVirtualWindowRafId: number | null = null;
  private _guardedScrollListenerAttached = false;
  private _onGuardedVirtualScroll = (): void => this._scheduleGuardedVirtualWindowUpdate();
  private _effectRunner = new DefaultSelectEffectRunner();
  private _itemAdapter: ItemAdapter<unknown, SelectKey> = this._createEngineItemAdapter();
  private _itemRegistry: ItemRegistry<unknown, SelectKey> = createItemRegistry([], this._itemAdapter);
  // Engine selectedKeys owns identity. The registry resolves current records;
  // this cache keeps the last known record available while a selected key is detached.
  private _selectedRecordsByKey = new Map<SelectKey, ItemRecord<unknown, SelectKey>>();
  private _registryItemsRef: unknown[] = [];
  private _pageCache: PageCache = {};
  // One coordinator owns both acknowledged and legacy-adjacent lifecycle state;
  // the public protocol remains explicitly opt-in and legacy remains default.
  private _dataRequestCoordinator: DataRequestCoordinator | null = null;
  private _acknowledgedSearchMode: DataSearchMode | null = null;
  private _acknowledgedReady = false;
  private _acknowledgedDeferredStart = false;
  private _hasEverConnected = false;
  private _acknowledgedStartTask: Promise<void> | null = null;
  private _clearAcknowledgedCoordinatorAfterProjection = false;
  private _acknowledgedConfigUpdatePending = false;
  private _acknowledgedDeferredModeChange = false;
  private _acknowledgedProjectionPending = false;
  private _acknowledgedProjectionSettling = false;
  private _acknowledgedPendingSearchQuery: string | null = null;
  private _acknowledgedProjectionFailureStageForTest: 'before-publish' | 'after-publish' | null = null;
  private _acknowledgedProjectionRunning = false;
  private _acknowledgedProjectionTask: Promise<void> | null = null;
  private _acknowledgedProjectionScrollTop = 0;
  private _acknowledgedLastRequest: DataRequest | null = null;
  private _acknowledgedProjectionCommitsPosition = false;
  private _acknowledgedProjectionRequest: DataRequest | null = null;
  private _acknowledgedProjectionAttempt = 0;
  private _acknowledgedProjectionDiagnostic: AcknowledgedProjectionDiagnostic | null = null;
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
  /** Stable presentation nodes keyed by the engine's selected-item identity. */
  private _chipElements = new Map<SelectKey, HTMLSpanElement>();
  private _chipExitStates = new Map<SelectKey, {
    badge: HTMLSpanElement;
    animations: Animation[];
    timer: number;
  }>();
  private _latestChipScrollGeneration = 0;
  private _latestChipScrollFrame: number | null = null;
  private _optionRenderer?: OptionRendererFn;
  private _groupHeaderRenderer?: import('../types.js').GroupHeaderRenderer;
  private _classMap?: ClassMap;
  private _rendererHelpers: RendererHelpers;
  private _customOptionBoundElements = new WeakSet<HTMLElement>();
  private _customOptionManagedActiveClasses = new WeakMap<HTMLElement, string[]>();
  private _customOptionNormalizedIds = new WeakMap<HTMLElement, string>();
  private _customOptionNormalizedLabels = new WeakMap<HTMLElement, string>();
  private _mirrorGlobalStylesForCustomOptions = false;
  private _globalStylesObserver: MutationObserver | null = null;
  private _globalStylesContainer: HTMLElement | null = null;
  private _themeContextObserver: MutationObserver | null = null;
  private _globalStylesSyncToken = 0;
  private _connectionController?: AbortController;
  private _asyncGeneration = 0;
  private _lifecycleTimers = new Set<number>();
  private _lifecycleRafs = new Set<number>();
  private _keyboardActiveChangeGeneration = 0;
  /** Invalidates selected-option positioning scheduled by an earlier opening. */
  private _openSelectedScrollGeneration = 0;
  private _openSelectedScrollCleanup: (() => void) | null = null;
  private _tracking: TrackingSnapshot = { events: [], styles: [], limitations: [] };
  private _suppressBlurClose = false;
  private _renderCycleId = 0;
  private _completedRenderCycleId = 0;
  private _renderCycleWaiters = new Map<number, (completed: boolean) => void>();
  private _renderCycleWaiterTimeouts = new Map<number, number>();
  private _suppressNextOpenClick = false;
  private _resolvedDropdownPlacement: 'bottom' | 'top' = 'bottom';
  // Presentation only: the popup engine is already closed while the exit runs.
  private _dropdownExitTimer: number | null = null;
  private _onDropdownExitAnimationEnd = (event: AnimationEvent): void => {
    if (event.target !== this._dropdown || this._state.isOpen) return;
    if (this._dropdown.getAttribute('data-motion') !== 'closing') return;
    // A composite consumer animation must finish all timelines, not just the first.
    const names = getComputedStyle(this._dropdown).animationName
      .split(',').map((name) => name.trim()).filter((name) => name && name !== 'none');
    if (names.length > 1) return; // bounded timeout waits for the longest timeline
    if (event.animationName && names[0] && event.animationName !== names[0]) return;
    this._finishDropdownExit();
  };
  private _multiScrollDrag = {
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startScrollLeft: 0,
  };
  private _liftedAncestors: Array<{
    element: HTMLElement;
    position: string;
    zIndex: string;
    hadMarker: boolean;
  }> = [];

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
    
    // Create DOM structure
    this._container = this._createContainer();
    this._inputContainer = this._createInputContainer();
    this._inputContent = this._createInputContent();
    this._input = this._createInput();
    this._selectedLabelTooltip = this._createSelectedLabelTooltip();
    this._selectedLabelTooltipTextMeasure = this._createSelectedLabelTooltipTextMeasure();
    this._arrowContainer = this._createArrowContainer();
    this._clearControl = this._createClearControl();
    this._dropdown = this._createDropdown();
    this._syncDropdownConfigInlineStyles();
    this._optionsContainer = this._createOptionsContainer();
    this._liveRegion = this._createLiveRegion();
    this._errorDescription = this._createErrorDescription();
    
    // Initialize styles BEFORE assembling DOM (order matters in shadow DOM)
    this._initializeStyles();
    this._syncStyleConfigVariables();
    // NOTE: _syncDirectionConfig moved to connectedCallback to comply with Web Components spec
    // (cannot call setAttribute on host element in constructor)
    this._assembleDOM();
    this._attachEventListeners();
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
    this._connectionController?.abort();
    this._connectionController = new AbortController();
    this._observeSelectedLabelTooltipTargets();
    this._inputContent.addEventListener('scroll', this._scheduleSelectedLabelTooltipMeasure, { passive: true });
    document.addEventListener('pointerdown', this._onDocumentPointerDown, {
      signal: this._connectionController.signal,
    });
    window.addEventListener('resize', this._scheduleSelectedLabelTooltipMeasure, {
      signal: this._connectionController.signal,
      passive: true,
    });
    window.addEventListener('scroll', this._scheduleSelectedLabelTooltipMeasure, {
      signal: this._connectionController.signal,
      passive: true,
      capture: true,
    });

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

    if (this._acknowledgedDeferredStart) {
      this._acknowledgedDeferredStart = false;
      this.startDataLoading();
    }
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) return;
    if (name === 'style' || name === 'class' || name === 'dir') {
      if (this.isConnected) this._syncArrowContainerFlowState();
      return;
    }
    if (name === 'aria-busy') {
      this._syncListboxAccessibility();
      return;
    }
    if (name !== 'aria-label' && name !== 'aria-description') return;
    this._syncComboboxAccessibility();
    if (name === 'aria-label') this._syncListboxAccessibility();
  }

  disconnectedCallback(): void {
    this._arrowPositionAncestorObserver?.disconnect();
    this._arrowPositionAncestorObserver = null;
    this.removeAttribute('data-smilodon-arrow-in-flow');
    this._cancelOpenSelectedScroll();
    this._cancelLatestChipScroll();
    this._clearChipPresentation();
    this._cancelBusyPresentation();
    if (this._dataRequestCoordinator) {
      const actions = this._dataRequestCoordinator.disconnect();
      this._acknowledgedReady = false;
      this._dispatchAcknowledgedActions(actions);
      this._state.isBusy = false;
      this._state.isSearching = false;
      this._state.preserveScrollPosition = false;
    }

    // A disconnected popup must not retain a visual exit or a live timer.
    this._cancelDropdownExit();
    this._dropdown.style.display = 'none';
    this._dropdown.setAttribute('inert', '');
    this._dropdown.setAttribute('aria-hidden', 'true');

    // unregister instance
    EnhancedSelect._instances.delete(this);
    if (this._state.isOpen) {
      this._handleClose('disconnect');
    }
    this._runEngineEffects(this._engine.dispatch({ type: 'DISCONNECT' }));
    this._inputContent.removeEventListener('scroll', this._scheduleSelectedLabelTooltipMeasure);
    this._connectionController?.abort();
    this._connectionController = undefined;
    this._hideSelectedLabelTooltip(true);
    this._selectedLabelTooltipResizeObserver?.disconnect();
    this._selectedLabelTooltipResizeObserver = null;
    if (this._selectedLabelTooltipMeasureFrame !== null) {
      cancelAnimationFrame(this._selectedLabelTooltipMeasureFrame);
      this._selectedLabelTooltipMeasureFrame = null;
    }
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
    
    // Cleanup arrow click listener
    if (this._boundArrowClick && this._arrowContainer) {
      this._arrowContainer.removeEventListener('click', this._boundArrowClick);
    }

    this._renderCycleId += 1;
    this._resolvePendingRenderCycles(false);

    this._teardownGlobalStylesMirroring();
  }

  private _setGlobalStylesMirroring(enabled: boolean): void {
    if (this._mirrorGlobalStylesForCustomOptions === enabled) {
      if (enabled && this.isConnected && !this._globalStylesObserver) {
        this._setupGlobalStylesMirroring();
      }
      return;
    }

    this._mirrorGlobalStylesForCustomOptions = enabled;
    this._track('style', 'globalStylesMirroringChanged', { enabled });

    if (enabled) {
      this._setupGlobalStylesMirroring();
    } else {
      this._teardownGlobalStylesMirroring();
    }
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

  private _setupGlobalStylesMirroring(): void {
    if (typeof document === 'undefined') return;
    if (!this._mirrorGlobalStylesForCustomOptions) return;

    this._setupThemeContextMirroring();
    this._mirrorDocumentStylesIntoShadow();

    if (this._globalStylesObserver) return;

    this._globalStylesObserver = new MutationObserver(() => {
      this._mirrorDocumentStylesIntoShadow();
    });

    this._globalStylesObserver.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
  }

  private _teardownGlobalStylesMirroring(): void {
    if (this._globalStylesObserver) {
      this._globalStylesObserver.disconnect();
      this._globalStylesObserver = null;
    }

    if (this._themeContextObserver) {
      this._themeContextObserver.disconnect();
      this._themeContextObserver = null;
    }

    if (this._globalStylesContainer) {
      this._globalStylesContainer.remove();
      this._globalStylesContainer = null;
    }
  }

  private _mirrorDocumentStylesIntoShadow(): void {
    if (typeof document === 'undefined') return;
    if (!this._mirrorGlobalStylesForCustomOptions) return;

    if (!this._globalStylesContainer) {
      this._globalStylesContainer = document.createElement('div');
      this._globalStylesContainer.setAttribute('data-smilodon-global-styles', '');
      this._shadow.appendChild(this._globalStylesContainer);
    }

    const container = this._globalStylesContainer;
    const syncToken = ++this._globalStylesSyncToken;
    const styleNodes = Array.from(document.querySelectorAll('style,link[rel="stylesheet"]'));

    void Promise.all(styleNodes.map((node, index) => this._createScopedGlobalStyleNode(node, index))).then((mirroredNodes) => {
      if (!this._globalStylesContainer || syncToken !== this._globalStylesSyncToken) return;
      container.replaceChildren(...mirroredNodes.filter((node): node is Node => Boolean(node)));
      this._syncMirroredThemeContext();
    });
  }

  private _setupThemeContextMirroring(): void {
    if (typeof document === 'undefined') return;

    this._syncMirroredThemeContext();

    if (this._themeContextObserver) return;

    this._themeContextObserver = new MutationObserver(() => {
      this._syncMirroredThemeContext();
    });

    const targets = new Set<Node>([this, document.documentElement]);
    if (document.body) {
      targets.add(document.body);
    }

    let ancestor: HTMLElement | null = this.parentElement;
    while (ancestor) {
      targets.add(ancestor);
      ancestor = ancestor.parentElement;
    }

    targets.forEach((target) => {
      this._themeContextObserver?.observe(target, {
        attributes: true,
        attributeFilter: ['class', 'dark-mode', 'darkmode', 'data-theme', 'theme'],
      });
    });
  }

  private _syncMirroredThemeContext(): void {
    const scopeTarget = this._optionsContainer;
    if (!scopeTarget) return;

    const darkSelectors = [
      '.dark-mode',
      '.dark',
      '[dark-mode]',
      '[darkmode]',
      '[data-theme="dark"]',
      '[theme="dark"]',
    ];

    const isDark = darkSelectors.some((selector) => this.matches(selector) || Boolean(this.closest(selector)))
      || document.documentElement.matches('.dark-mode, .dark, [dark-mode], [darkmode], [data-theme="dark"], [theme="dark"]')
      || Boolean(document.body?.matches('.dark-mode, .dark, [dark-mode], [darkmode], [data-theme="dark"], [theme="dark"]'));

    scopeTarget.classList.toggle('dark', isDark);
    scopeTarget.classList.toggle('dark-mode', isDark);

    if (isDark) {
      scopeTarget.setAttribute('dark-mode', '');
      scopeTarget.setAttribute('data-theme', 'dark');
      scopeTarget.setAttribute('theme', 'dark');
    } else {
      scopeTarget.removeAttribute('dark-mode');
      scopeTarget.removeAttribute('data-theme');
      scopeTarget.removeAttribute('theme');
    }
  }

  private async _createScopedGlobalStyleNode(node: Element, index: number): Promise<Node | null> {
    if (node instanceof HTMLStyleElement) {
      return this._buildScopedStyleElement(node.textContent || '', String(index));
    }

    if (node instanceof HTMLLinkElement && node.href) {
      const credentials: RequestCredentials = node.crossOrigin === 'use-credentials' ? 'include' : 'same-origin';
      const cacheKey = `${node.href}|${credentials}`;
      let cacheEntry = EnhancedSelect._mirroredStylesheetTextCache.get(cacheKey);

      if (!cacheEntry) {
        cacheEntry = {
          promise: fetch(node.href, {
            credentials,
            mode: 'cors',
          })
            .then((response) => {
              if (!response.ok) return null;
              return response.text();
            })
            .catch(() => null),
          lastUsed: Date.now(),
        };

        EnhancedSelect._mirroredStylesheetTextCache.set(cacheKey, cacheEntry);
        EnhancedSelect._pruneMirroredStylesheetTextCache();
      } else {
        cacheEntry.lastUsed = Date.now();
      }

      const cssText = await cacheEntry.promise;
      if (cssText === null) {
        EnhancedSelect._mirroredStylesheetTextCache.delete(cacheKey);
        return null;
      }

      return this._buildScopedStyleElement(cssText, String(index));
    }

    return null;
  }

  private static _pruneMirroredStylesheetTextCache(): void {
    while (EnhancedSelect._mirroredStylesheetTextCache.size > EnhancedSelect._MIRRORED_STYLESHEET_CACHE_LIMIT) {
      let lruKey: string | undefined;
      let oldest = Infinity;

      for (const [key, entry] of EnhancedSelect._mirroredStylesheetTextCache.entries()) {
        if (entry.lastUsed < oldest) {
          oldest = entry.lastUsed;
          lruKey = key;
        }
      }

      if (!lruKey) return;
      EnhancedSelect._mirroredStylesheetTextCache.delete(lruKey);
    }
  }

  private _areClassMapsEqual(left: ClassMap | undefined, right: ClassMap | undefined): boolean {
    if (left === right) return true;
    if (!left || !right) return false;

    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;

    return leftKeys.every((key) => left[key] === right[key]);
  }

  private _buildScopedStyleElement(cssText: string, id: string): HTMLStyleElement | null {
    const scopedCss = this._scopeMirroredCssText(cssText);
    if (!scopedCss.trim()) return null;

    const style = document.createElement('style');
    style.setAttribute('data-smilodon-global-style', id);
    style.textContent = scopedCss;
    return style;
  }

  private _scopeMirroredCssText(cssText: string): string {
    if (!cssText.trim()) return '';

    try {
      if (typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        return this._serializeScopedCssRules(Array.from(sheet.cssRules));
      }
    } catch (_error) {
      // CSSStyleSheet API failed, use fallback parser for test environments (JSDOM)
      return this._scopeMirroredCssTextFallback(cssText);
    }

    // Fallback for environments without CSSStyleSheet.replaceSync
    return this._scopeMirroredCssTextFallback(cssText);
  }

  /**
   * Fallback CSS parser for environments where CSSStyleSheet API is unavailable (e.g., JSDOM).
   * Performs simple text-based CSS rule scoping.
   */
  private _scopeMirroredCssTextFallback(cssText: string): string {
    if (!cssText.trim()) return '';
    
    const result: string[] = [];
    
    // Match CSS rules with a simple regex (handles basic cases for testing)
    // This won't handle all edge cases but works for common CSS patterns
    const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
    let match;
    
    while ((match = ruleRegex.exec(cssText)) !== null) {
      const selectorText = match[1].trim();
      const declarations = match[2].trim();
      
      // Skip @-rules (media, keyframes, etc.) - would need more complex parsing
      if (selectorText.startsWith('@')) {
        continue;
      }
      
      // Split multiple selectors and scope each one
      const selectors = this._splitSelectorList(selectorText)
        .map((selector) => this._scopeMirroredSelector(selector))
        .filter(Boolean);
      
      if (selectors.length > 0) {
        result.push(`${selectors.join(', ')} { ${declarations} }`);
      }
    }
    
    return result.join('\n');
  }

  private _serializeScopedCssRules(rules: CSSRule[]): string {
    return rules.map((rule) => this._serializeScopedCssRule(rule)).filter(Boolean).join('\n');
  }

  private _serializeScopedCssRule(rule: CSSRule): string {
    if (rule instanceof CSSStyleRule) {
      const selectors = this._splitSelectorList(rule.selectorText)
        .map((selector) => this._scopeMirroredSelector(selector))
        .filter(Boolean);

      if (selectors.length === 0) return '';
      return `${selectors.join(', ')} { ${rule.style.cssText} }`;
    }

    if (rule instanceof CSSMediaRule) {
      const nested = this._serializeScopedCssRules(Array.from(rule.cssRules));
      return nested ? `@media ${rule.conditionText} { ${nested} }` : '';
    }

    if (typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule) {
      const nested = this._serializeScopedCssRules(Array.from(rule.cssRules));
      return nested ? `@supports ${rule.conditionText} { ${nested} }` : '';
    }

    if (rule instanceof CSSFontFaceRule || rule instanceof CSSKeyframesRule) {
      return rule.cssText;
    }

    const nestedRule = rule as CSSRule & { cssRules?: CSSRuleList; name?: string; conditionText?: string };
    if (nestedRule.cssRules) {
      const nested = this._serializeScopedCssRules(Array.from(nestedRule.cssRules));
      if (!nested) return '';

      const ctorName = nestedRule.constructor?.name ?? '';
      if (ctorName.includes('Layer')) {
        return `@layer ${nestedRule.name ?? ''} { ${nested} }`;
      }
      if (ctorName.includes('Container')) {
        return `@container ${nestedRule.conditionText ?? ''} { ${nested} }`;
      }
    }

    return '';
  }

  private _splitSelectorList(selectorText: string): string[] {
    const selectors: string[] = [];
    let current = '';
    let depthRound = 0;
    let depthSquare = 0;

    for (const char of selectorText) {
      if (char === '(') depthRound += 1;
      if (char === ')') depthRound = Math.max(0, depthRound - 1);
      if (char === '[') depthSquare += 1;
      if (char === ']') depthSquare = Math.max(0, depthSquare - 1);

      if (char === ',' && depthRound === 0 && depthSquare === 0) {
        if (current.trim()) selectors.push(current.trim());
        current = '';
        continue;
      }

      current += char;
    }

    if (current.trim()) selectors.push(current.trim());
    return selectors;
  }

  private _scopeMirroredSelector(selector: string): string {
    const scopeClass = `.${EnhancedSelect._MIRRORED_STYLES_SCOPE_CLASS}`;

    let scopedSelector = selector
      .replace(/(^|\s|>|\+|~)(:root|html|body)(?=\b|\s|[.#[:>+~]|$)/g, `$1${scopeClass}`);

    const themePatterns = [
      /\.dark-mode(?![\w-]|\\:)/g,
      /\.dark(?![\w-]|\\:)/g,
      /\[dark-mode\]/g,
      /\[darkmode\]/g,
      /\[data-theme=(?:"dark"|'dark'|dark)\]/g,
      /\[theme=(?:"dark"|'dark'|dark)\]/g,
    ];

    let injectedThemeScope = false;
    themePatterns.forEach((pattern) => {
      scopedSelector = scopedSelector.replace(pattern, (match) => {
        injectedThemeScope = true;
        return `${match}${scopeClass}`;
      });
    });

    if (!scopedSelector.includes(EnhancedSelect._MIRRORED_STYLES_SCOPE_CLASS) && !injectedThemeScope) {
      scopedSelector = `${scopeClass} ${scopedSelector}`;
    }

    return scopedSelector;
  }

  private _normalizeCustomOptionAccessibility(optionEl: HTMLElement, meta: {
    label: string;
    disabled: boolean;
  }): void {
    const previousNormalizedLabel = this._customOptionNormalizedLabels.get(optionEl);
    const currentAriaLabel = optionEl.getAttribute('aria-label');
    const canRefreshNormalizedLabel = previousNormalizedLabel !== undefined
      && currentAriaLabel === previousNormalizedLabel;
    if (!optionEl.hasAttribute('aria-labelledby') && (!currentAriaLabel || canRefreshNormalizedLabel)) {
      optionEl.setAttribute('aria-label', meta.label);
      this._customOptionNormalizedLabels.set(optionEl, meta.label);
    } else {
      this._customOptionNormalizedLabels.delete(optionEl);
    }

    const nestedFocusableSelectors = [
      'a[href]',
      'button',
      'input',
      'select',
      'textarea',
      'summary',
      '[tabindex]',
      '[contenteditable=""]',
      '[contenteditable="true"]',
      '[role="button"]',
      '[role="link"]',
      '[role="checkbox"]',
      '[role="switch"]',
      '[role="radio"]',
      '[role="textbox"]',
    ].join(', ');

    optionEl.querySelectorAll<HTMLElement>(nestedFocusableSelectors).forEach((child) => {
      if (child === optionEl) return;

      child.tabIndex = -1;

      if (!child.hasAttribute('data-smilodon-keep-role')) {
        child.setAttribute('role', 'presentation');
      }

      if ((meta.disabled || child.matches('button, input, select, textarea, summary, a[href]')) && !child.hasAttribute('data-smilodon-keep-aria')) {
        child.setAttribute('aria-hidden', 'true');
      }
    });
  }

  private _createContainer(): HTMLElement {
    const container = document.createElement('div');
    container.className = 'select-container';
    
    if (this._config.styles.classNames?.container) {
      container.className += ' ' + this._config.styles.classNames.container;
    }
    
    if (this._config.styles.container) {
      Object.assign(container.style, this._config.styles.container);
    }
    
    return container;
  }

  private _createInputContainer(): HTMLElement {
    const container = document.createElement('div');
    container.className = 'input-container';
    container.setAttribute('part', 'button');

    const inputStyles = this._config.styles.input;
    if (inputStyles && !this._config.styles.container) {
      const shellStyleKeys = [
        'background',
        'backgroundColor',
        'border',
        'borderColor',
        'borderStyle',
        'borderWidth',
        'borderRadius',
        'boxShadow',
        'padding',
        'height',
        'minHeight',
        'maxHeight',
      ] as const;

      for (const key of shellStyleKeys) {
        const value = (inputStyles as any)[key];
        if (value != null && value !== '') {
          (container.style as any)[key] = value;
        }
      }
    }

    return container;
  }

  private _createInputContent(): HTMLElement {
    const content = document.createElement('div');
    content.className = 'input-content';
    return content;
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
    this._syncLegacySelectionFromEngine();
    this._syncEngineSelectionConfig();
    this._assertSelectionProjection('items registered');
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
    const entries: LegacySelectedEntry[] = [];
    if (!this._state) return entries;
    for (const key of this._engine.state.selectedKeys) {
      const record = this._itemRegistry.keyToRecord.get(key) ?? this._selectedRecordsByKey.get(key);
      if (record) entries.push({ key, index: record.index, item: record.item });
    }
    return entries;
  }

  private _syncLegacySelectionFromEngine(): void {
    const selectedIndices = new Set<number>();
    const selectedItems = new Map<number, unknown>();
    const selectedKeys = this._engine.state.selectedKeys;

    for (const key of [...this._selectedRecordsByKey.keys()]) {
      if (!selectedKeys.has(key)) this._selectedRecordsByKey.delete(key);
    }

    for (const key of selectedKeys) {
      const record = this._itemRegistry.keyToRecord.get(key);
      if (record) this._selectedRecordsByKey.set(key, record);
      if (!record) continue;
      selectedIndices.add(record.index);
      selectedItems.set(record.index, record.item);
    }

    this._state.selectedIndices = selectedIndices;
    this._state.selectedItems = selectedItems;
  }

  private _projectedSelectedKeysSnapshot(): Set<SelectKey> {
    return new Set([...this._state.selectedIndices]
      .map((index) => this._itemRegistry.indexToKey.get(index))
      .filter((key): key is SelectKey => key !== undefined));
  }

  private _assertSelectionProjection(context: string): void {
    if (!this._isPhase2DevRuntime()) return;
    const legacyKeys = this._projectedSelectedKeysSnapshot();
    const engineKeys = this._engine.state.selectedKeys;
    if (
      this._state.selectedItems.size !== this._state.selectedIndices.size
      || [...this._state.selectedIndices].some((index) => !this._state.selectedItems.has(index))
      || [...engineKeys].some((key) => this._itemRegistry.keyToRecord.has(key) && !legacyKeys.has(key))
      || [...legacyKeys].some((key) => !engineKeys.has(key))
    ) {
      throw new Error(`[Smilodon Phase2] Selection projection failed in ${context}: compatibility=${JSON.stringify([...legacyKeys])}, engine=${JSON.stringify([...engineKeys])}`);
    }
  }

  private _projectedActiveKeySnapshot(): SelectKey | null {
    return this._state.activeIndex < 0
      ? null
      : this._itemRegistry.indexToKey.get(this._state.activeIndex) ?? null;
  }

  private _syncLegacyActiveFromEngine(): void {
    const activeKey = this._engine.state.activeKey;
    this._state.activeIndex = activeKey === null
      ? -1
      : this._itemRegistry.keyToIndex.get(activeKey) ?? -1;
    this._syncLegacyActiveAria();
  }

  private _assertActiveProjection(context: string): void {
    if (!this._isPhase2DevRuntime()) return;
    const legacyKey = this._projectedActiveKeySnapshot();
    const engineKey = this._engine.state.activeKey;
    if (legacyKey !== engineKey && !Object.is(legacyKey, engineKey)) {
      throw new Error(`[Smilodon Phase2] Active projection failed in ${context}: compatibility=${String(legacyKey)}, engine=${String(engineKey)}`);
    }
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
      const record = this._itemRegistry.keyToRecord.get(entry.key) ?? this._selectedRecordsByKey.get(entry.key);
      this._selectedRecordsByKey.set(entry.key, record ?? {
        key: entry.key,
        item: entry.item,
        index: entry.index,
        label: this._getItemLabel(entry.item),
        value: this._getItemValue(entry.item),
        disabled: Boolean((entry.item as { disabled?: boolean } | null)?.disabled),
        groupKey: (entry.item as { group?: unknown } | null)?.group == null
          ? null
          : String((entry.item as { group?: unknown }).group),
      });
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

  private _resolveDropdownPlacement(): 'bottom' | 'top' {
    const placementMode = this._config.dropdownPlacement?.mode ?? 'bottom';
    if (placementMode === 'bottom' || placementMode === 'top') {
      return placementMode;
    }

    const hostRect = this._container.getBoundingClientRect();
    const availableBelow = window.innerHeight - hostRect.bottom;
    const computedDropdown = window.getComputedStyle(this._dropdown);
    const maxHeight = Number.parseFloat(computedDropdown.maxHeight || '0');
    const desiredHeight = Number.isFinite(maxHeight) && maxHeight > 0
      ? Math.min(this._dropdown.scrollHeight, maxHeight)
      : this._dropdown.scrollHeight;

    return availableBelow >= desiredHeight ? 'bottom' : 'top';
  }

  private _syncDropdownPlacement(): void {
    if (!this._dropdown) return;

    this._resolvedDropdownPlacement = this._resolveDropdownPlacement();
    this._dropdown.setAttribute('data-placement', this._resolvedDropdownPlacement);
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

  private _createInput(): HTMLInputElement {
    const input = document.createElement('input');
    input.setAttribute('part', 'input');
    input.type = 'text';
    input.className = 'select-input';
    input.id = `${this._uniqueId}-input`;
    input.placeholder = this._config.placeholder || 'Select an option...';
    input.disabled = !this._config.enabled;
    input.readOnly = !this._config.searchable;

    // Apply a direct inline reset so the input is only the writable text layer,
    // while the `.input-container` remains the sole visible control shell.
    input.style.all = 'unset';
    input.style.display = 'block';
    input.style.flex = '1 1 auto';
    input.style.width = '100%';
    input.style.maxWidth = '100%';
    input.style.minWidth = '0';
    input.style.minInlineSize = '0';
    input.style.minHeight = '0';
    input.style.padding = '0';
    input.style.margin = '0';
    input.style.border = '0';
    input.style.background = 'transparent';
    input.style.boxSizing = 'border-box';
    input.style.outline = 'none';
    input.style.font = 'inherit';
    input.style.fontFamily = 'inherit';
    input.style.lineHeight = 'inherit';
    input.style.color = 'inherit';
    input.style.alignSelf = 'center';
    input.style.appearance = 'none';
    input.style.webkitAppearance = 'none';
    input.style.boxShadow = 'none';
    input.style.borderRadius = '0';
    input.style.overflow = 'hidden';
    input.style.textOverflow = 'ellipsis';
    input.style.whiteSpace = 'nowrap';
    input.style.cursor = this._config.searchable ? 'text' : 'default';
    
    // Update readonly when input is focused if searchable
    input.addEventListener('focus', () => {
      if (this._config.searchable) {
        input.readOnly = false;
      }
    });
    
    if (this._config.styles.classNames?.input) {
      input.className += ' ' + this._config.styles.classNames.input;
    }
    
    if (this._config.styles.input) {
      const inputStyles = { ...this._config.styles.input } as Partial<CSSStyleDeclaration> & Record<string, unknown>;

      // Route shell-like styling to .input-container so the control appears as
      // a single styled input instead of two visually separate layers.
      delete inputStyles.background;
      delete inputStyles.backgroundColor;
      delete inputStyles.border;
      delete inputStyles.borderColor;
      delete inputStyles.borderStyle;
      delete inputStyles.borderWidth;
      delete inputStyles.borderRadius;
      delete inputStyles.boxShadow;
      delete inputStyles.padding;
      delete inputStyles.height;
      delete inputStyles.minHeight;
      delete inputStyles.maxHeight;

      Object.assign(input.style, inputStyles);
    }
    
    input.setAttribute('aria-haspopup', 'listbox');
    
    return input;
  }

  private _createSelectedLabelTooltip(): HTMLDivElement {
    const tooltip = document.createElement('div');
    tooltip.id = `${this._uniqueId}-selected-label-tooltip`;
    tooltip.className = 'selected-label-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    return tooltip;
  }

  private _createSelectedLabelTooltipTextMeasure(): HTMLSpanElement {
    const measure = document.createElement('span');
    measure.setAttribute('aria-hidden', 'true');
    measure.dataset.selectInternal = 'tooltip-measure';
    measure.style.cssText = [
      'all: initial',
      'position: fixed',
      'left: -100000px',
      'top: 0',
      'display: inline-block',
      'width: max-content',
      'height: auto',
      'padding: 0',
      'margin: 0',
      'border: 0',
      'white-space: pre',
      'visibility: hidden',
      'pointer-events: none',
    ].join(';');
    return measure;
  }

  private _createDropdown(): HTMLElement {
    const dropdown = document.createElement('div');
    dropdown.className = 'select-dropdown';
    dropdown.setAttribute('part', 'listbox');
    dropdown.style.display = 'none';
    
    if (this._config.styles.classNames?.dropdown) {
      dropdown.className += ' ' + this._config.styles.classNames.dropdown;
    }
    
    return dropdown;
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

  private _createOptionsContainer(): HTMLElement {
    const container = document.createElement('div');
    container.className = `options-container ${EnhancedSelect._MIRRORED_STYLES_SCOPE_CLASS}`;
    return container;
  }

  private _createLiveRegion(): HTMLElement {
    const liveRegion = document.createElement('div');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0;';
    return liveRegion;
  }

  private _createErrorDescription(): HTMLElement {
    const description = document.createElement('div');
    description.id = `${this._uniqueId}-error`;
    description.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0;';
    return description;
  }

  private _createArrowContainer(): HTMLElement {
    const container = document.createElement('div');
    container.className = 'dropdown-arrow-container';
    container.innerHTML = `
      <slot name="arrow">
        <svg class="dropdown-arrow" part="arrow" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </slot>
    `;
    const slot = container.querySelector<HTMLSlotElement>('slot[name="arrow"]');
    slot?.addEventListener('slotchange', () => {
      // Do not flatten: flattening can expose the built-in SVG fallback
      // as an assigned element after the last custom arrow is removed.
      if (slot.assignedElements().length > 0) {
        this.setAttribute('data-custom-arrow', 'true');
      } else {
        this.removeAttribute('data-custom-arrow');
      }
    });
    return container;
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

  private _createClearControl(): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'clear-control-button';
    button.setAttribute('part', 'clear-button');

    const icon = document.createElement('span');
    icon.className = 'clear-control-icon';
    icon.setAttribute('part', 'clear-icon');
    
    // Use config icon if provided, otherwise default SVG
    if (this._config.clearControl.icon) {
      icon.textContent = this._config.clearControl.icon;
    } else {
      icon.innerHTML = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }

    button.setAttribute('aria-label', this._config.clearControl.ariaLabel || 'Clear selection and search');
    button.appendChild(icon);

    this._clearControlIcon = icon;
    return button;
  }

  private _assembleDOM(): void {
    this._inputContent.appendChild(this._input);
    this._inputContainer.appendChild(this._inputContent);

    if (this._clearControl) {
      this._inputContainer.appendChild(this._clearControl);
    }
    
    if (this._arrowContainer) {
      this._inputContainer.appendChild(this._arrowContainer);
    }
    
    this._container.appendChild(this._inputContainer);
    
    this._dropdown.appendChild(this._optionsContainer);
    
    this._container.appendChild(this._dropdown);
    
    this._shadow.appendChild(this._container);
    
    if (this._liveRegion) {
      this._shadow.appendChild(this._liveRegion);
    }
    if (this._errorDescription) {
      this._shadow.appendChild(this._errorDescription);
    }
    this._shadow.appendChild(this._selectedLabelTooltip);
    this._shadow.appendChild(this._selectedLabelTooltipTextMeasure);
    
    
    // Set ARIA relationships
    const listboxId = `${this._uniqueId}-listbox`;
    this._dropdown.id = listboxId;
    this._input.setAttribute('aria-owns', listboxId);

    this._syncInputContainerMode();
    this._syncClearControlState();
  }

  private _initializeStyles(): void {
    const style = document.createElement('style');
    style.textContent = `
      /* ═══════════════════════════════════════════════════════════════════════════
         ELEGANT SELECT COMPONENT — Refined Design System
         Formal aesthetics with sophisticated microinteractions
       ═══════════════════════════════════════════════════════════════════════════ */

      @layer smilodon-input-content-fallback {
        .input-container.input-container--multi:not([data-multi-scroll-mode="horizontal"]) .input-content {
          padding-inline-end: var(--select-multi-input-end-gap, 12px);
        }
      }
      
      :host {
        --select-primary: #1a1a2e;
        --select-primary-light: #16213e;
        --select-accent: #0f3460;
        --select-accent-hover: #e94560;
        --select-surface: #ffffff;
        --select-surface-elevated: rgba(0, 0, 0, 0.04);
        --select-border: #e1e5eb;
        --select-border-focus: #0f3460;
        --select-text: #1a1a2e;
        --select-text-muted: #6b7280;
        --select-text-placeholder: #9ca3af;
        --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
        --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.08);
        --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.12);
        --select-shadow-focus: 0 0 0 3px rgba(15, 52, 96, 0.12);
        --select-radius-sm: 6px;
        --select-radius-md: 10px;
        --select-radius-lg: 14px;
        --select-transition-fast: 150ms cubic-bezier(0.4, 0, 0.2, 1);
        --select-transition-smooth: 250ms cubic-bezier(0.4, 0, 0.2, 1);
        --select-transition-bounce: 350ms cubic-bezier(0.34, 1.56, 0.64, 1);
        --select-badge-animation: badgeEnter 300ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        --select-badge-exit-from-opacity: 1;
        --select-badge-exit-from-transform: scale(1) translateY(0);
        --select-badge-exit-to-opacity: 0;
        --select-badge-exit-to-transform: scale(0.8) translateY(-4px);
        --select-badge-enter-from-opacity: 0;
        --select-badge-enter-from-transform: scale(0.8) translateY(-4px);
        --select-badge-enter-to-opacity: 1;
        --select-badge-enter-to-transform: scale(1) translateY(0);
        --select-badge-active-transform: scale(0.98);
        --select-badge-hover-transform: scale(1.02);
        --select-badge-letter-spacing: 0.01em;
        --select-badge-hover-shadow: var(--select-shadow-md), inset 0 1px 0 rgba(255, 255, 255, 0.15);
        --select-badge-remove-icon-size: 10px;
        --select-badge-remove-icon-color: currentColor;
        --select-badge-remove-icon-font-size: inherit;
        --select-badge-remove-icon-line-height: 1;
        --select-badge-remove-icon-transform: none;
        --select-badge-remove-icon-opacity: 1;
        --select-badge-remove-focus-outline: 2px solid rgba(255, 255, 255, 0.5);
        --select-badge-remove-focus-offset: 1px;
        --select-badge-remove-hover-transform: scale(1.15) rotate(90deg);
        --select-badge-remove-active-transform: scale(0.95) rotate(90deg);
        --select-input-hover-border: var(--select-border-focus);
        --select-input-hover-shadow: var(--select-shadow-sm), 0 0 0 1px rgba(15, 52, 96, 0.05);
        --select-input-font-weight: 450;
        --select-input-letter-spacing: 0.01em;
        --select-input-disabled-opacity: 0.6;
        --select-input-overflow-x: hidden;
        --select-input-align-items: center;
        --select-input-align-content: center;
        --select-input-align-self: center;
        --select-multi-input-max-height: 160px;
        --select-multi-input-overflow-x: hidden;
        --select-multi-input-overflow-y: auto;
        --select-multi-input-flex-wrap: wrap;
        --select-multi-input-align-content: flex-start;
        --select-multi-input-horizontal-height: var(--select-input-min-height, 48px);
        --select-multi-input-horizontal-input-flex: 0 0 var(--select-multi-input-min-width, 96px);
        --select-multi-input-horizontal-cursor: grab;
        --select-multi-input-horizontal-active-cursor: grabbing;
        --select-multi-input-end-gap: 12px;
        --select-multi-separator-inset-block: 10px;
        --select-multi-separator-height: auto;
        --select-multi-action-surface-bg: var(--select-input-bg, var(--select-surface));
        --select-multi-action-divider: 1px solid var(--select-border);
        --select-separator-width: 1px;
        --select-separator-inset-block: 10px;
        --select-separator-height: auto;
        --select-separator-display: block;
        --select-separator-opacity: 0.6;
        --select-separator-active-opacity: 1;
        --select-separator-position: var(--select-arrow-width, 42px);
        --select-separator-position-with-clear: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
        --select-separator-dark-bg: linear-gradient(
          to bottom,
          transparent 0%,
          var(--select-border) 20%,
          var(--select-border) 80%,
          transparent 100%
        );
        --select-arrow-open-transform: rotate(180deg);
        --select-clear-button-hover-transform: translateY(-50%) scale(1.1);
        --select-clear-button-active-transform: translateY(-50%) scale(0.95);
        --select-clear-button-focus-offset: 2px;
        --select-clear-icon-size: 14px;
        --select-dropdown-top: calc(100% + 6px);
        --select-dropdown-bottom: calc(100% + 6px);
        --select-dropdown-animation: dropdownEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
        --select-dropdown-exit-animation: dropdownExit 160ms cubic-bezier(0.4, 0, 1, 1) forwards;
        --select-dropdown-exit-from-opacity: 1;
        --select-dropdown-exit-from-transform: translateY(0) scale(1);
        --select-dropdown-exit-to-opacity: 0;
        --select-dropdown-exit-to-transform: translateY(-8px) scale(0.98);
        --select-dropdown-top-exit-to-transform: translateY(8px) scale(0.98);
        --select-dropdown-enter-from-opacity: 0;
        --select-dropdown-enter-from-transform: translateY(-8px) scale(0.98);
        --select-dropdown-enter-to-opacity: 1;
        --select-dropdown-enter-to-transform: translateY(0) scale(1);
        --select-dropdown-top-transform-origin: bottom center;
        --select-dropdown-top-enter-from-transform: translateY(8px) scale(0.98);
        --select-dropdown-padding: 6px;
        --select-dropdown-scroll-behavior: smooth;
        --select-dropdown-transform-origin: top center;
        --select-scrollbar-width: 6px;
        --select-scrollbar-thumb-radius: 3px;
        --select-option-hover-enabled: 1;
        --select-option-hover-transform: none;
        --select-option-font-weight: 450;
        --select-option-margin: 2px 0;
        --select-input-font-size: inherit;
        --select-input-font-weight: 400;
        --select-multi-container-padding: 6px;
        --select-input-font-size: inherit;
        --select-input-font-weight: 400;
        --select-multi-container-padding: 6px;
        --select-option-disabled-opacity: 0.5;
        --select-option-disabled-cursor: not-allowed;
        --select-option-active-outline: none;
        --select-option-active-outline-offset: -2px;
        --select-option-selected-active-bg: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)));
        --select-option-selected-active-color: var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent)));
        --select-option-selected-active-border: var(--select-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-border, none)));
        --select-option-selected-active-shadow: var(--select-option-active-shadow, none);
        --select-option-selected-active-transform: var(--select-option-active-transform, none);
        --select-option-selected-active-outline: none;
        --select-option-selected-active-outline-offset: -2px;
        --select-option-selected-indicator-display: block;
        --select-option-selected-indicator-width: 3px;
        --select-option-selected-indicator-height: 60%;
        --select-option-selected-indicator-bg: var(--select-accent);
        --select-option-selected-indicator-radius: 0 2px 2px 0;
        --select-option-selected-indicator-left: 0;
        --select-option-selected-indicator-top: 50%;
        --select-option-selected-indicator-transform: translateY(-50%);
        --select-option-selected-indicator-animation: selectedIndicator 200ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        --select-option-selected-indicator-from-height: 0;
        --select-option-selected-indicator-to-height: 60%;
        --select-option-selected-indicator-from-opacity: 0;
        --select-option-selected-indicator-to-opacity: 1;
        --select-option-pressed-transform: none;
        --select-option-selected-pressed-transform: none;
        --select-button-hover-transform: translateY(-1px);
        --select-button-active-transform: translateY(0) scale(0.98);
        --select-button-font-weight: 550;
        --select-button-letter-spacing: 0.02em;
        --select-spinner-animation: spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        --select-searching-spinner-active-color: var(--select-accent);
        --select-badge-remove-margin-left: 2px;
        --select-badge-remove-radius: 50%;
        --select-badge-remove-font-weight: 600;
        --select-empty-gap: 8px;
        --select-searching-gap: 8px;
        --select-searching-spinner-size: 24px;
        --select-searching-spinner-border: 2px solid var(--select-border);
        --select-searching-spinner-animation: var(--select-spinner-animation);
        --select-group-header-separator-margin-top: 0;
        --select-group-header-separator-padding-top: 0;
        --select-group-header-separator-border-top: none;
        --select-reduced-motion-duration: 0.01ms;
        --select-reduced-motion-iteration-count: 1;
        --select-high-contrast-indicator-width: 4px;
        --select-high-contrast-focus-outline-width: 3px;
        --select-high-contrast-focus-outline-color: Highlight;
        --select-touch-target-min-height: 44px;
        --select-badge-dark-bg: linear-gradient(135deg, var(--select-accent) 0%, #4f46e5 100%);
        --select-host-z-index: auto;
        --select-host-open-z-index: var(--select-dropdown-z-index, 1000);
        --select-ancestor-open-z-index: var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000));
        
        display: block;
        position: relative;
        z-index: var(--select-host-z-index, auto);
        width: var(--select-width, 100%);
        height: var(--select-height, auto);
        font-family: var(--select-font-family, inherit);
        font-size: var(--select-font-size, inherit);
        line-height: var(--select-line-height, inherit);
        color: var(--select-color, inherit);
      }

      :host([data-open="true"]) {
        z-index: var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000));
      }

      :host([dir="ltr"]) {
        direction: ltr;
      }

      :host([dir="rtl"]) {
        direction: rtl;
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Selection Badges — Refined pill design with elegant interactions
       ───────────────────────────────────────────────────────────────────────── */
      
      .selection-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--select-badge-gap, 6px);
        flex: 0 1 auto;
        width: var(--select-badge-width, auto);
        min-width: var(--select-badge-min-width, 0);
        height: var(--select-badge-height, auto);
        min-height: var(--select-badge-min-height, 26px);
        padding: var(--select-badge-padding, 4px 10px 4px 12px);
        margin: var(--select-badge-margin, 3px);
        background: var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%));
        color: var(--select-badge-color, #ffffff);
        border: var(--select-badge-border, none);
        border-radius: var(--select-badge-border-radius, 999px);
        box-shadow: var(--select-badge-shadow, var(--select-shadow-sm), inset 0 1px 0 rgba(255, 255, 255, 0.1));
        box-sizing: border-box;
        font-size: var(--select-badge-font-size, 0.8667em);
        font-weight: var(--select-badge-font-weight, 500);
        line-height: var(--select-badge-line-height, 1.2);
        letter-spacing: var(--select-badge-letter-spacing);
        max-width: var(--select-badge-max-width, 100%);
        overflow: hidden;
        transform: scale(1);
        transition: 
          transform var(--select-transition-bounce),
          box-shadow var(--select-transition-fast),
          background var(--select-transition-fast);
        animation: var(--select-badge-enter-animation, var(--select-badge-animation));
      }

      .selection-badge[data-motion="exiting"] {
        animation: var(--select-badge-exit-animation, none);
        pointer-events: none;
        transition: none;
      }
      
      @keyframes badgeEnter {
        0% {
          opacity: var(--select-badge-enter-from-opacity);
          transform: var(--select-badge-enter-from-transform);
        }
        100% {
          opacity: var(--select-badge-enter-to-opacity);
          transform: var(--select-badge-enter-to-transform);
        }
      }

      @keyframes badgeExit {
        0% {
          opacity: var(--select-badge-exit-from-opacity, 1);
          transform: var(--select-badge-exit-from-transform, scale(1) translateY(0));
        }
        100% {
          opacity: var(--select-badge-exit-to-opacity, 0);
          transform: var(--select-badge-exit-to-transform, scale(0.8) translateY(-4px));
        }
      }
      
      .selection-badge:hover {
        background: var(--select-badge-hover-bg, var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%)));
        color: var(--select-badge-hover-color, var(--select-badge-color, #ffffff));
        border: var(--select-badge-hover-border, var(--select-badge-border, none));
        box-shadow: var(--select-badge-hover-shadow);
        transform: var(--select-badge-hover-transform);
      }

      .selection-badge:active {
        background: var(--select-badge-active-bg, var(--select-badge-hover-bg, var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%))));
        color: var(--select-badge-active-color, var(--select-badge-hover-color, var(--select-badge-color, #ffffff)));
        border: var(--select-badge-active-border, var(--select-badge-hover-border, var(--select-badge-border, none)));
        box-shadow: var(--select-badge-active-shadow, var(--select-badge-hover-shadow));
        transform: var(--select-badge-active-transform);
      }

      .selection-badge-label {
        display: block;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--select-badge-label-color, inherit);
        font-size: var(--select-badge-label-font-size, inherit);
        font-weight: var(--select-badge-label-font-weight, inherit);
        line-height: var(--select-badge-label-line-height, var(--select-badge-line-height, 1.2));
        letter-spacing: var(--select-badge-label-letter-spacing, inherit);
        text-align: var(--select-badge-label-text-align, start);
      }

      .badge-remove {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-size, 18px);
        height: var(--select-badge-remove-size, 18px);
        min-width: var(--select-badge-remove-min-width, var(--select-badge-remove-size, 18px));
        min-height: var(--select-badge-remove-min-height, var(--select-badge-remove-size, 18px));
        padding: 0;
        margin-left: var(--select-badge-remove-margin-left);
        background: var(--select-badge-remove-bg, rgba(255, 255, 255, 0.2));
        border: var(--select-badge-remove-border, none);
        border-radius: var(--select-badge-remove-radius);
        color: var(--select-badge-remove-color, #ffffff);
        font-size: var(--select-badge-remove-font-size, 0.7333em);
        font-weight: var(--select-badge-remove-font-weight);
        line-height: 1;
        cursor: pointer;
        flex: 0 0 auto;
        transition: 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          border-color var(--select-transition-fast),
          box-shadow var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }

      .badge-remove-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-icon-size, 10px);
        height: var(--select-badge-remove-icon-size, 10px);
        color: var(--select-badge-remove-icon-color, currentColor);
        font-size: var(--select-badge-remove-icon-font-size, inherit);
        line-height: var(--select-badge-remove-icon-line-height, 1);
        transform: var(--select-badge-remove-icon-transform, none);
        opacity: var(--select-badge-remove-icon-opacity, 1);
        pointer-events: none;
      }

      .badge-remove-icon > [data-smilodon-fallback-icon],
      .badge-remove-icon > [data-smilodon-react-icon-root] {
        display: contents;
      }

      .badge-remove-icon[data-smilodon-icon-owner="react"] > [data-smilodon-fallback-icon] {
        display: none;
      }

      .badge-remove-icon svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      
      .badge-remove:hover {
        background: var(--select-badge-remove-hover-bg, rgba(233, 69, 96, 0.9));
        color: var(--select-badge-remove-hover-color, var(--select-badge-remove-color, #ffffff));
        border: var(--select-badge-remove-hover-border, var(--select-badge-remove-border, none));
        box-shadow: var(--select-badge-remove-hover-shadow, none);
        transform: var(--select-badge-remove-hover-transform);
      }

      .badge-remove:focus-visible {
        outline: var(--select-badge-remove-focus-outline);
        outline-offset: var(--select-badge-remove-focus-offset);
      }
      
      .badge-remove:active {
        background: var(--select-badge-remove-active-bg, var(--select-badge-remove-hover-bg, rgba(233, 69, 96, 0.9)));
        color: var(--select-badge-remove-active-color, var(--select-badge-remove-hover-color, var(--select-badge-remove-color, #ffffff)));
        border: var(--select-badge-remove-active-border, var(--select-badge-remove-hover-border, var(--select-badge-remove-border, none)));
        box-shadow: var(--select-badge-remove-active-shadow, var(--select-badge-remove-hover-shadow, none));
        transform: var(--select-badge-remove-active-transform);
      }

      :host([dir="rtl"]) .badge-remove {
        margin-left: 0;
        margin-right: var(--select-badge-remove-margin-left);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Input Container — Sophisticated control shell
       ───────────��───────────────────────────────────────────────────────────── */
      
      .select-container {
        position: relative;
        width: 100%;
      }

      .selected-label-tooltip {
        position: fixed;
        z-index: 2147483000;
        box-sizing: border-box;
        width: max-content;
        max-width: min(24rem, calc(100vw - 16px));
        padding: 8px 10px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 6px;
        background: #18202e;
        color: #fff;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        font: 500 13px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        white-space: normal;
        overflow-wrap: anywhere;
        pointer-events: auto;
        direction: inherit;
      }

      .selected-label-tooltip[hidden] {
        display: none;
      }
      
      .input-container {
        position: relative;
        width: 100%;
        display: flex;
        align-items: var(--select-input-align-items, center);
        flex-wrap: nowrap;
        justify-content: var(--select-input-justify-content, flex-start);
        gap: var(--select-input-gap, 6px);
        padding: var(--select-input-padding, 10px 52px 10px 14px);
        height: var(--select-input-height, auto);
        min-height: var(--select-input-min-height, 48px);
        max-height: var(--select-input-max-height, 160px);
        overflow: hidden;
        padding: var(--select-multi-container-padding, 6px);
        align-content: var(--select-input-align-content, center);
        text-align: var(--select-input-text-align, start);
        background: var(--select-input-bg, var(--select-surface));
        font-size: var(--select-input-font-size, inherit);
        font-weight: var(--select-input-font-weight, 400);
        font-weight: var(--select-input-font-weight, 400);
        border: var(--select-input-border, 1.5px solid var(--select-border));
        border-radius: var(--select-input-border-radius, var(--select-radius-md));
        box-shadow: var(--select-shadow-sm);
        box-sizing: border-box;
        transition: 
          border-color var(--select-transition-fast),
          box-shadow var(--select-transition-smooth),
          transform var(--select-transition-fast);
      }

      .input-content {
        position: relative;
        display: flex;
        flex: 1 1 auto;
        width: 100%;
        min-width: 0;
        min-height: 0;
        align-self: stretch;
        align-items: var(--select-input-align-items, center);
        align-content: var(--select-input-align-content, center);
        justify-content: var(--select-input-justify-content, flex-start);
        flex-wrap: nowrap;
        gap: var(--select-input-gap, 6px);
        overflow-x: var(--select-input-overflow-x, hidden);
        overflow-y: var(--select-input-overflow-y, hidden);
        scrollbar-width: thin;
        box-sizing: border-box;
        padding: var(--select-input-content-padding, revert-layer);
      }
      
      .input-container:hover {
        border-color: var(--select-input-hover-border);
        box-shadow: var(--select-input-hover-shadow);
      }

      .input-container.input-container--single {
        flex-wrap: nowrap;
        align-content: center;
      }

      .input-container.input-container--multi {
        max-height: var(--select-multi-input-max-height, var(--select-multi-input-max-height-config, var(--select-input-max-height, 160px)));
        --select-multi-action-area-width: var(--select-arrow-width, 42px);
      }

      .input-container.input-container--multi .input-content {
        flex: 1 1 calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        width: calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        max-width: calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        flex-wrap: var(--select-multi-input-flex-wrap, var(--select-multi-input-flex-wrap-config, wrap));
        align-content: var(--select-multi-input-align-content, var(--select-multi-input-align-content-config, flex-start));
        overflow-x: var(--select-multi-input-overflow-x, var(--select-multi-input-overflow-x-config, hidden));
        overflow-y: var(--select-multi-input-overflow-y, var(--select-multi-input-overflow-y-config, auto));
      }

      .input-container.input-container--multi .input-content .selection-badge {
        flex: 0 0 auto;
      }

      .input-container.input-container--multi.has-clear-control .input-content {
        --select-multi-action-area-width: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
      }

      .input-container.input-container--multi::after {
        top: var(--select-multi-separator-inset-block, var(--select-separator-inset-block, 10px));
        bottom: var(--select-multi-separator-inset-block, var(--select-separator-inset-block, 10px));
        height: var(--select-multi-separator-height, auto);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] {
        align-items: stretch;
        height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        min-height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        max-height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        overflow: hidden;
      }

      /* A fixed-height chip row cannot fit its badges if the RTL shell keeps
         the 10px block padding intended for the ordinary input. Keep arrow /
         clear-control inline reservations, but give horizontal badges the
         available block size in both directions. The dedicated token allows
         consumers to opt back into explicit block padding. */
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"],
      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"],
      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].has-clear-control {
        padding-block: var(--select-multi-input-horizontal-padding-block, 0px);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content {
        flex: 1 1 100%;
        width: 100%;
        max-width: 100%;
        min-height: 0;
        height: 100%;
        cursor: var(--select-multi-input-horizontal-cursor, grab);
        align-items: center;
        align-content: center;
        flex-wrap: nowrap;
        overflow-y: hidden;
        overscroll-behavior-x: contain;
        overscroll-behavior-y: none;
        padding: var(--select-input-content-padding, 0);
        scroll-padding-inline-end: var(--select-multi-action-area-width, var(--select-arrow-width, 42px));
      }

      :host([data-smilodon-arrow-in-flow]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content {
        flex: 1 1 auto;
        width: auto;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].has-clear-control .input-content {
        --select-multi-action-area-width: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"]::after {
        display: none;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].is-dragging-scroll .input-content {
        cursor: var(--select-multi-input-horizontal-active-cursor, grabbing);
        user-select: none;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .selection-badge {
        flex: 0 0 auto;
        margin-top: 0;
        margin-bottom: 0;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > .select-input,
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > input.select-input,
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > .select-input[type="text"] {
        flex: var(--select-multi-input-horizontal-input-flex, 0 0 var(--select-multi-input-min-width, 96px));
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container {
        background: var(--select-multi-action-surface-bg, var(--select-input-bg, var(--select-surface)));
        border-left: var(--select-multi-action-divider, 1px solid var(--select-border));
        z-index: 4;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container.with-clear-control {
        right: var(--select-arrow-right-with-clear, 34px);
      }

      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container {
        border-left: none;
        border-right: var(--select-multi-action-divider, 1px solid var(--select-border));
      }

      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container.with-clear-control {
        right: auto;
        left: var(--select-arrow-right-with-clear, 34px);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .clear-control-button {
        background: var(--select-multi-action-surface-bg, var(--select-input-bg, var(--select-surface)));
        z-index: 4;
      }
      
      .input-container:focus-within {
        border-color: var(--select-input-focus-border, var(--select-border-focus));
        box-shadow: var(--select-shadow-focus), var(--select-shadow-sm);
      }
      
      /* Elegant separator line before arrow */
      .input-container::after {
        content: '';
        display: var(--select-separator-display, block);
        position: absolute;
        top: var(--select-separator-inset-block, 10px);
        bottom: var(--select-separator-inset-block, 10px);
        right: var(--select-separator-position, var(--select-arrow-width, 42px));
        width: var(--select-separator-width, 1px);
        height: var(--select-separator-height, auto);
        background: var(--select-separator-bg, linear-gradient(
          to bottom,
          transparent 0%,
          var(--select-border) 20%,
          var(--select-border) 80%,
          transparent 100%
        ));
        pointer-events: none;
        z-index: 1;
        opacity: var(--select-separator-opacity);
        transition: opacity var(--select-transition-fast);
      }
      
      .input-container:hover::after,
      .input-container:focus-within::after {
        opacity: var(--select-separator-active-opacity);
      }

      :host([dir="rtl"]) .input-container::after {
        right: auto;
        left: var(--select-separator-position, var(--select-arrow-width, 42px));
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dropdown Arrow — Smooth rotation with refined styling
       ───────────────────────────────────────────────────────────────────────── */
      
      .dropdown-arrow-container {
        position: var(--select-arrow-container-position, absolute);
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--select-arrow-width, var(--select-arrow-size, 42px));
        height: var(--select-arrow-height, var(--select-arrow-size, auto));
        padding: var(--select-dropdown-arrow-container-padding, 0);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        border-radius: var(--select-arrow-border-radius, 0 var(--select-radius-md) var(--select-radius-md) 0);
        z-index: 2;
        transition: background-color var(--select-transition-fast);
      }

      .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear, 10px 84px 10px 14px);
      }

      .input-container.has-clear-control::after {
        right: var(--select-separator-position-with-clear, calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px)));
      }

      .dropdown-arrow-container.with-clear-control {
        right: var(--select-arrow-right-with-clear, 34px);
      }

      :host([dir="rtl"]) .dropdown-arrow-container {
        right: auto;
        left: 0;
        border-radius: var(--select-arrow-border-radius-rtl, var(--select-radius-md) 0 0 var(--select-radius-md));
      }

      :host([dir="rtl"]) .input-container.has-clear-control::after {
        right: auto;
        left: var(--select-separator-position-with-clear, calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px)));
      }

      :host([dir="rtl"]) .dropdown-arrow-container.with-clear-control {
        right: auto;
        left: var(--select-arrow-right-with-clear, 34px);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Clear Control — Minimal and elegant dismiss button
       ───────────────────────────────────────────────────────────────────────── */

      .clear-control-button {
        position: absolute;
        top: 50%;
        right: var(--select-clear-button-right, 8px);
        transform: translateY(-50%);
        width: var(--select-clear-button-size, 26px);
        height: var(--select-clear-button-size, 26px);
        border: var(--select-clear-button-border, none);
        border-radius: var(--select-clear-button-radius, 50%);
        background: var(--select-clear-button-bg, transparent);
        color: var(--select-clear-button-color, var(--select-text-muted));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 3;
        transition: 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }

      .clear-control-button:hover {
        background: var(--select-clear-button-hover-bg, rgba(233, 69, 96, 0.1));
        color: var(--select-clear-button-hover-color, var(--select-accent-hover));
        transform: var(--select-clear-button-hover-transform);
      }
      
      .clear-control-button:active {
        transform: var(--select-clear-button-active-transform);
      }

      .clear-control-button:focus-visible {
        outline: var(--select-clear-button-focus-outline, 2px solid var(--select-border-focus));
        outline-offset: var(--select-clear-button-focus-offset);
      }

      .clear-control-button[hidden] {
        display: none;
      }

      :host([dir="rtl"]) .clear-control-button {
        right: auto;
        left: var(--select-clear-button-right, 8px);
      }

      .clear-control-icon {
        width: var(--select-clear-icon-size);
        height: var(--select-clear-icon-size);
        pointer-events: none;
      }
      
      .clear-control-icon svg {
        width: 100%;
        height: 100%;
      }
      
      .dropdown-arrow-container:hover {
        background-color: var(--select-arrow-hover-bg, rgba(15, 52, 96, 0.05));
      }

      :host([data-custom-arrow="true"]) .dropdown-arrow-container:hover {
        background-color: var(--select-arrow-hover-bg, transparent);
      }
      
      .dropdown-arrow {
        width: var(--select-arrow-width, var(--select-arrow-size, 16px));
        height: var(--select-arrow-height, var(--select-arrow-size, 16px));
        color: var(--select-arrow-color, var(--select-text-muted));
        transition: 
          transform var(--select-transition-smooth),
          color var(--select-transition-fast);
        transform-origin: center;
      }
      
      .dropdown-arrow path {
        stroke-width: var(--select-arrow-stroke-width, 1.5);
      }
      
      .dropdown-arrow-container:hover .dropdown-arrow {
        color: var(--select-arrow-hover, var(--select-arrow-hover-color, #667eea));
      }
      
      .dropdown-arrow.open {
        transform: var(--select-arrow-open-transform);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Input Field — Clean text entry
       ───────────────────────────────────────────────────────────────────────── */
      
      .input-container > .select-input,
      input.select-input,
      .select-input[type="text"] {
        display: block;
        flex: 1 1 auto;
        width: var(--select-input-width, 100%);
        max-width: 100%;
        min-width: var(--select-input-min-width, 0);
        min-inline-size: 0;
        min-height: 0;
        padding: var(--select-input-field-padding, 0) !important;
        margin: 0 !important;
        border: 0 !important;
        font-size: var(--select-input-font-size, inherit);
        line-height: var(--select-input-line-height, 1.5);
        color: var(--select-input-color, var(--select-text));
        background: transparent !important;
        box-sizing: border-box;
        outline: none !important;
        font-weight: var(--select-input-font-weight);
        letter-spacing: var(--select-input-letter-spacing);
        font-family: var(--select-input-font-family, inherit);
        font-style: var(--select-input-font-style, normal);
        align-self: var(--select-input-align-self, center);
        appearance: none !important;
        -webkit-appearance: none !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: var(--select-input-text-align, inherit);
        white-space: nowrap;
      }
      
      .select-input::placeholder {
        color: var(--select-input-placeholder-color, var(--select-text-placeholder));
        font-weight: 400;
      }

      :host([dir="rtl"]) .input-container {
        padding: var(--select-input-padding-rtl, 10px 14px 10px 52px);
      }

      :host([dir="rtl"]) .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear-rtl, 10px 14px 10px 84px);
      }

      /* The RTL padding above reserves the absolute arrow action area. When the
         public position token moves the arrow into flex flow, the arrow itself
         occupies that area and the reservation must shrink to the content gap. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container {
        padding: var(--select-input-padding-rtl-flow, var(--select-input-padding-rtl, 10px 14px 10px 10px));
      }

      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear-rtl-flow, var(--select-input-padding-with-clear-rtl, 10px 14px 10px 14px));
      }

      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.has-clear-control::after {
        left: var(--select-separator-position-with-clear, calc(var(--select-clear-button-right, 8px) + var(--select-clear-button-size, 26px) + 8px + var(--select-arrow-width, 42px)));
      }

      /* Clear remains overlay-positioned. Reserve its physical RTL action
         width in the single-select flex flow so a static/relative arrow sits
         beside it instead of overlapping it. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.input-container--single.has-clear-control .dropdown-arrow-container.with-clear-control {
        margin-left: calc(var(--select-clear-button-size, 26px) + var(--select-clear-button-right, 8px));
      }

      /* The with-clear offset is for an absolute arrow. In flow, flex placement
         and the reserved action area already position it beside the clear button. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .dropdown-arrow-container.with-clear-control {
        left: 0;
        right: auto;
      }

      .input-container.input-container--multi > .select-input,
      .input-container.input-container--multi > input.select-input,
      .input-container.input-container--multi > .select-input[type="text"] {
        width: auto;
        min-width: var(--select-multi-input-min-width, 96px);
        flex: 1 0 var(--select-multi-input-min-width, 96px);
      }

      .input-container.input-container--single > .select-input,
      .input-container.input-container--single > input.select-input,
      .input-container.input-container--single > .select-input[type="text"] {
        width: var(--select-input-width, 100%);
        min-width: 0;
        flex: 1 1 auto;
      }
      
      .select-input:disabled {
        background-color: var(--select-disabled-bg, #f5f5f5);
        cursor: not-allowed;
        opacity: var(--select-input-disabled-opacity);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dropdown Panel — Elegant floating container
       ───────────────────────────────────────────────────────────────────────── */
      
      .select-dropdown {
        position: absolute;
        scroll-behavior: var(--select-dropdown-scroll-behavior);
        top: var(--select-dropdown-top);
        bottom: auto;
        left: 0;
        right: 0;
        max-height: var(--select-dropdown-max-height, 320px);
        overflow: hidden;
        box-sizing: border-box;
        background: var(--select-dropdown-bg, var(--select-surface));
        border:
          var(--select-dropdown-border-width, 1px)
          var(--select-dropdown-border-style, solid)
          var(--select-dropdown-border, var(--select-border));
        border-radius: var(--select-dropdown-border-radius, var(--select-radius-lg));
        box-shadow: var(--select-dropdown-shadow, var(--select-shadow-lg));
        z-index: var(--select-dropdown-z-index, 1000);
        transform-origin: var(--select-dropdown-transform-origin);
        animation: var(--select-dropdown-animation);
      }

      .select-dropdown[data-placement="top"] {
        top: auto;
        bottom: var(--select-dropdown-bottom, calc(100% + 6px));
        transform-origin: var(--select-dropdown-top-transform-origin, bottom center);
      }

      .select-dropdown[data-placement="top"] {
        --select-dropdown-enter-from-transform: var(--select-dropdown-top-enter-from-transform, translateY(8px) scale(0.98));
        --select-dropdown-exit-to-transform: var(--select-dropdown-top-exit-to-transform, translateY(8px) scale(0.98));
      }

      /* A closed popup stays visually mounted for exit, but cannot be interacted with. */
      .select-dropdown[data-motion="closing"] {
        animation: var(--select-dropdown-exit-animation);
        pointer-events: none;
      }

      @keyframes dropdownExit {
        from {
          opacity: var(--select-dropdown-exit-from-opacity);
          transform: var(--select-dropdown-exit-from-transform);
        }
        to {
          opacity: var(--select-dropdown-exit-to-opacity);
          transform: var(--select-dropdown-exit-to-transform);
        }
      }

      @keyframes dropdownEnter {
        0% {
          opacity: var(--select-dropdown-enter-from-opacity);
          transform: var(--select-dropdown-enter-from-transform);
        }
        100% {
          opacity: var(--select-dropdown-enter-to-opacity);
          transform: var(--select-dropdown-enter-to-transform);
        }
      }
      
      .options-container {
        position: relative;
        max-height: var(--select-options-max-height, 320px);
        overflow: auto;
        box-sizing: border-box;
        padding: var(--select-options-padding, var(--select-dropdown-padding, 6px));
        background: var(--select-options-bg, var(--select-dropdown-bg, var(--select-surface)));
        
        /* Custom scrollbar styling */
        scrollbar-width: thin;
        scrollbar-color: var(--select-border) transparent;
      }
      
      .options-container::-webkit-scrollbar {
        width: var(--select-scrollbar-width);
      }
      
      .options-container::-webkit-scrollbar-track {
        background: transparent;
      }
      
      .options-container::-webkit-scrollbar-thumb {
        background: var(--select-border);
        border-radius: var(--select-scrollbar-thumb-radius);
      }
      
      .options-container::-webkit-scrollbar-thumb:hover {
        background: var(--select-text-muted);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Group Headers — Refined section dividers
       ───────────────────────────────────────────────────────────────────────── */

      .group-header {
        padding: var(--select-group-header-padding, 10px 12px 8px 12px);
        margin: var(--select-group-header-margin, 0 calc(var(--select-options-padding, 6px) * -1));
        font-weight: var(--select-group-header-weight, 600);
        color: var(--select-group-header-color, var(--select-text-muted));
        background: var(--select-group-header-bg, #f3f4f6);
        text-align: var(--select-group-header-text-align, start);
        font-size: var(--select-group-header-font-size, 0.7333em);
        text-transform: var(--select-group-header-text-transform, uppercase);
        letter-spacing: var(--select-group-header-letter-spacing, 0.08em);
        position: var(--select-group-header-position, sticky);
        top: var(--select-group-header-top, calc(var(--select-options-padding, 6px) * -1));
        left: 0;
        right: 0;
        z-index: var(--select-group-header-z-index, 100);
        border: var(--select-group-header-border, none);
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(0, 0, 0, 0.08));
        border-radius: var(--select-group-header-border-radius, 0);
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.04));
        /* Force solid background to prevent option bleed-through */
        isolation: isolate;
      }
      
      .group-header:not(:first-child) {
        margin-top: calc(
          var(--select-group-header-separator-margin-top, 0px) +
          var(--select-group-header-separator-padding-top, 0px)
        );
        border-top: var(--select-group-header-separator-border-top);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Options — Elegant hover and selection states
       ───────────────────────────────────────────────────────────────────────── */

      .option {
        position: relative;
        z-index: var(--select-option-z-index, auto);
        padding: var(--select-option-padding, 10px 14px);
        cursor: pointer;
        color: var(--select-option-color, var(--select-text));
        background: var(--select-option-bg, transparent);
        border: var(--select-option-border, none);
        box-sizing: border-box;
        text-align: var(--select-option-text-align, start);
        transition: var(--select-option-transition, 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          outline-color var(--select-transition-fast),
          box-shadow var(--select-transition-fast)
        );
        user-select: none;
        font-size: var(--select-option-font-size, inherit);
        font-weight: var(--select-option-font-weight);
        line-height: var(--select-option-line-height, 1.5);
        border-radius: var(--select-option-border-radius, var(--select-radius-sm));
        margin: var(--select-option-margin);
      }

      .option:hover:not(.disabled):not(.smilodon-option--disabled),
      .option.smilodon-option--disabled-hoverable:hover {
        background: var(--select-option-hover-bg, var(--select-surface-elevated));
        /* Hover decoration must not resize or translate the pointer hit target. */
        outline: var(--select-option-hover-border, none);
        outline-offset: -1px;
        color: var(--select-option-hover-color, var(--select-text));
      }

      .option.selected {
        background: var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.08) 0%, rgba(15, 52, 96, 0.04) 100%));
        border: var(--select-option-selected-border, var(--select-option-border, none));
        color: var(--select-option-selected-color, var(--select-accent));
        font-weight: var(--select-option-selected-weight, 550);
      }
      
      .option.selected::before {
        content: var(--select-option-selected-indicator-content, '');
        display: var(--select-option-selected-indicator-display, block);
        position: absolute;
        left: var(--select-option-selected-indicator-left);
        top: var(--select-option-selected-indicator-top);
        transform: var(--select-option-selected-indicator-transform);
        width: var(--select-option-selected-indicator-width);
        height: var(--select-option-selected-indicator-height);
        background: var(--select-option-selected-indicator-bg);
        border-radius: var(--select-option-selected-indicator-radius);
        animation: var(--select-option-selected-indicator-animation);
      }

      :host([dir="rtl"]) .option.selected::before {
        left: auto;
        right: var(--select-option-selected-indicator-right, var(--select-option-selected-indicator-left));
        border-radius: var(--select-option-selected-indicator-radius-rtl, 2px 0 0 2px);
      }
      
      @keyframes selectedIndicator {
        0% {
          height: var(--select-option-selected-indicator-from-height);
          opacity: var(--select-option-selected-indicator-from-opacity);
        }
        100% {
          height: var(--select-option-selected-indicator-to-height);
          opacity: var(--select-option-selected-indicator-to-opacity);
        }
      }

      .option.selected:hover {
        background: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)));
        outline: var(--select-option-selected-hover-border, var(--select-option-hover-border, none));
        outline-offset: -1px;
        color: var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent)));
      }

      .option.active:not(.selected):not(.disabled):not(.smilodon-option--disabled),
      .option.active.smilodon-option--disabled-focusable:not(.selected) {
        background: var(--select-option-active-bg, var(--select-surface-elevated));
        color: var(--select-option-active-color, var(--select-option-hover-color, var(--select-option-color, var(--select-text))));
        border: var(--select-option-active-border, var(--select-option-hover-border, var(--select-option-border, none)));
        outline: var(--select-option-active-outline, none);
        outline-offset: var(--select-option-active-outline-offset);
        box-shadow: var(--select-option-active-shadow, none);
        transform: var(--select-option-active-transform, none);
      }

      .option.selected.active:not(.disabled):not(.smilodon-option--disabled),
      .option.selected.active.smilodon-option--disabled-focusable {
        background: var(--select-option-selected-active-bg, var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%))));
        color: var(--select-option-selected-active-color, var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent))));
        border: var(--select-option-selected-active-border, var(--select-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-border, none))));
        outline: var(--select-option-selected-active-outline, var(--select-option-active-outline, none));
        outline-offset: var(--select-option-selected-active-outline-offset);
        box-shadow: var(--select-option-selected-active-shadow, var(--select-option-active-shadow, none));
        transform: var(--select-option-selected-active-transform, var(--select-option-active-transform, none));
      }

      .option.disabled,
      .option.smilodon-option--disabled {
        background: var(--select-option-disabled-bg, var(--select-option-bg, transparent));
        color: var(--select-option-disabled-color, var(--select-text-muted));
        border: var(--select-option-disabled-border, var(--select-option-border, none));
        opacity: var(--select-option-disabled-opacity, 0.5);
        cursor: var(--select-option-disabled-cursor, not-allowed);
        pointer-events: var(--select-option-disabled-pointer-events, auto);
      }

      .option.smilodon-option--disabled-interactive {
        pointer-events: auto;
      }

      .option:active:not(.selected):not(.disabled):not(.smilodon-option--disabled),
      .option.smilodon-option--disabled-selectable:active:not(.selected) {
        background: var(--select-option-pressed-bg, rgba(15, 52, 96, 0.08));
        transform: var(--select-option-pressed-transform);
      }

      .option.selected:active:not(.disabled):not(.smilodon-option--disabled),
      .option.selected.smilodon-option--disabled-selectable:active {
        transform: var(--select-option-selected-pressed-transform);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Load More & Busy States — Refined feedback indicators
       ───────────────────────────────────────────────────────────────────────── */
      
      .load-more-container {
        padding: var(--select-load-more-padding, 12px);
        text-align: center;
      }
      
      .load-more-button {
        padding: var(--select-button-padding, 10px 20px);
        border: var(--select-button-border, 1.5px solid var(--select-border));
        background: var(--select-button-bg, transparent);
        color: var(--select-button-color, var(--select-accent));
        border-radius: var(--select-button-border-radius, var(--select-radius-md));
        cursor: pointer;
        font-size: var(--select-button-font-size, 0.8667em);
        font-weight: var(--select-button-font-weight);
        letter-spacing: var(--select-button-letter-spacing);
        transition: 
          background var(--select-transition-fast),
          border-color var(--select-transition-fast),
          color var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }
      
      .load-more-button:hover {
        background: var(--select-button-hover-bg, var(--select-accent));
        border-color: var(--select-accent);
        color: var(--select-button-hover-color, white);
        transform: var(--select-button-hover-transform);
      }
      
      .load-more-button:active {
        transform: var(--select-button-active-transform);
      }
      
      .load-more-button:disabled {
        opacity: var(--select-button-disabled-opacity, 0.5);
        cursor: not-allowed;
        transform: none;
      }
      
      .busy-bucket {
        display: flex;
        flex-direction: column;
        gap: var(--select-loader-gap, var(--select-busy-gap, 8px));
        padding: var(--select-loader-padding, var(--select-busy-padding, 20px));
        text-align: var(--select-loader-text-align, center);
        color: var(--select-loader-color, var(--select-busy-color, var(--select-text-muted)));
        background: var(--select-loader-bg, var(--select-busy-bg, transparent));
        font-size: var(--select-loader-font-size, var(--select-busy-font-size, 0.8667em));
        align-items: var(--select-loader-align-items, center);
        justify-content: var(--select-loader-justify-content, center);
      }

      .busy-icon {
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .busy-icon[hidden] {
        display: none;
      }

      .busy-message {
        text-align: center;
      }

      .busy-content[hidden] {
        display: none;
      }

      .busy-bucket--replace .busy-icon,
      .busy-bucket--replace .busy-message {
        display: none;
      }
      
      .spinner {
        display: inline-block;
        width: var(--select-spinner-size, 22px);
        height: var(--select-spinner-size, 22px);
        border: var(--select-spinner-border, 2px solid var(--select-border));
        border-top-color: var(--select-spinner-active-color, var(--select-accent));
        border-radius: 50%;
        animation: var(--select-spinner-animation);
      }
      
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      
      .empty-state {
        padding: var(--select-empty-padding, 32px 24px);
        text-align: center;
        color: var(--select-empty-color, var(--select-text-muted));
        font-size: var(--select-empty-font-size, 0.9333em);
        background: var(--select-empty-bg, transparent);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--select-empty-gap);
      }
      
      .searching-state {
        padding: var(--select-loader-padding, var(--select-searching-padding, 32px 24px));
        text-align: var(--select-loader-text-align, center);
        color: var(--select-loader-color, var(--select-searching-color, var(--select-accent)));
        font-size: var(--select-loader-font-size, var(--select-searching-font-size, 0.9333em));
        background: var(--select-loader-bg, var(--select-searching-bg, transparent));
        display: flex;
        flex-direction: column;
        align-items: var(--select-loader-align-items, center);
        justify-content: var(--select-loader-justify-content, center);
        gap: var(--select-loader-gap, var(--select-searching-gap, 8px));
      }
      
      .searching-spinner {
        display: inline-block;
        width: var(--select-searching-spinner-size);
        height: var(--select-searching-spinner-size);
        border: var(--select-searching-spinner-border);
        border-top-color: var(--select-searching-spinner-active-color);
        border-radius: 50%;
        animation: var(--select-searching-spinner-animation);
        flex: 0 0 auto;
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Error States — Clear visual feedback
       ───────────────────────────────────────────────────────────────────────── */
      
      .select-input[aria-invalid="true"] {
        border-color: var(--select-error-border, #e94560);
      }
      
      .select-input[aria-invalid="true"]:focus {
        border-color: var(--select-error-border, #e94560);
        box-shadow: 0 0 0 3px var(--select-error-shadow, rgba(233, 69, 96, 0.15));
      }
      
      /* ──────────────────────────────────────────────────��──────────────────────
         Accessibility — Reduced motion & High contrast
       ───────────────────────────────────────────────────────────────────────── */
      
      @media (prefers-reduced-motion: reduce) {
        *,
        *::before,
        *::after {
          animation-duration: var(--select-reduced-motion-duration) !important;
          animation-iteration-count: var(--select-reduced-motion-iteration-count) !important;
          transition-duration: var(--select-reduced-motion-duration) !important;
        }
        
        .dropdown-arrow.open {
          transform: var(--select-arrow-open-transform);
        }
      }
      
      @media (prefers-contrast: more) {
        .input-container:focus-within {
          outline: var(--select-high-contrast-focus-outline-width) solid var(--select-high-contrast-focus-outline-color);
          outline-offset: 2px;
        }
        
        .option.selected::before {
          width: var(--select-high-contrast-indicator-width);
        }
      }
      
      /* Touch targets (WCAG 2.5.5) */
      .load-more-button,
      select-option {
        min-height: var(--select-touch-target-min-height);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dark Mode — Elegant dark theme
       ───────────────────────────────────────────────────────────────────────── */
      
      :host(.dark-mode),
      :host([dark-mode]),
      :host([darkmode]),
      :host([data-theme="dark"]),
      :host([theme="dark"]),
      :host-context(.dark-mode),
      :host-context(.dark),
      :host-context([dark-mode]),
      :host-context([darkmode]),
      :host-context([data-theme="dark"]),
      :host-context([theme="dark"]) {
        --select-primary: #e5e5e5;
        --select-primary-light: #2a2a3e;
        --select-accent: #6366f1;
        --select-accent-hover: #f43f5e;
        --select-surface: var(--select-dark-bg, #1a1a2e);
        --select-surface-elevated: #252540;
        --select-border: var(--select-dark-border, #3f3f5a);
        --select-border-focus: #6366f1;
        --select-text: var(--select-dark-text, #f5f5f5);
        --select-text-muted: #9ca3af;
        --select-text-placeholder: #6b7280;
        --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.2);
        --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.3);
        --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.4);
        --select-shadow-focus: 0 0 0 3px rgba(99, 102, 241, 0.25);

        --select-dropdown-bg: var(--select-dark-dropdown-bg, var(--select-surface));
        
        --select-arrow-color: var(--select-dark-arrow-color, #9ca3af);
        --select-arrow-hover-color: var(--select-dark-arrow-hover-color, #f5f5f5);
        --select-arrow-bg: var(--select-dark-arrow-bg, transparent);
        --select-arrow-hover-bg: var(--select-dark-arrow-hover-bg, rgba(156, 163, 175, 0.15));
        
        --select-separator-bg: var(--select-dark-separator-bg, var(--select-separator-dark-bg));
        --select-separator-width: var(--select-dark-separator-width, 1px);
        
        --select-badge-bg: var(--select-dark-badge-bg, rgba(99, 102, 241, 0.2));
        --select-badge-color: var(--select-dark-badge-color, #e0e7ff);
        --select-badge-border: var(--select-dark-badge-border, var(--select-badge-border, none));
        --select-badge-hover-border: var(--select-dark-badge-hover-border, var(--select-badge-hover-border, var(--select-badge-border, none)));
        --select-badge-active-border: var(--select-dark-badge-active-border, var(--select-badge-active-border, var(--select-badge-hover-border, var(--select-badge-border, none))));
        
        --select-group-header-bg: var(--select-group-header-dark-bg, #1a1a2e);
        --select-group-header-color: var(--select-group-header-dark-color, #9ca3af);
        
        --select-empty-color: var(--select-dark-empty-color, #9ca3af);
        
        --select-option-bg: var(--select-dark-option-bg, transparent);
        --select-option-color: var(--select-dark-option-color, var(--select-text));
        --select-option-border: var(--select-dark-option-border, none);
        --select-option-hover-bg: var(--select-dark-option-hover-bg, var(--select-surface-elevated));
        --select-option-hover-color: var(--select-dark-option-hover-color, var(--select-text));
        --select-option-hover-border: var(--select-dark-option-hover-border, var(--select-option-border, none));
        --select-option-selected-bg: var(--select-dark-option-selected-bg, linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(99, 102, 241, 0.08) 100%));
        --select-option-selected-color: var(--select-dark-option-selected-color, #a5b4fc);
        --select-option-selected-border: var(--select-dark-option-selected-border, var(--select-option-border, none));
        --select-option-selected-hover-bg: var(--select-dark-option-selected-hover-bg, var(--select-option-selected-bg));
        --select-option-selected-hover-color: var(--select-dark-option-selected-hover-color, var(--select-option-selected-color));
        --select-option-selected-hover-border: var(--select-dark-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-hover-border, var(--select-option-border, none))));
      }

      :host(.dark-mode) .input-container,
      :host([dark-mode]) .input-container,
      :host([darkmode]) .input-container,
      :host([data-theme="dark"]) .input-container,
      :host([theme="dark"]) .input-container,
      :host-context(.dark-mode) .input-container,
      :host-context(.dark) .input-container,
      :host-context([dark-mode]) .input-container,
      :host-context([darkmode]) .input-container,
      :host-context([data-theme="dark"]) .input-container,
      :host-context([theme="dark"]) .input-container {
        background: var(--select-surface);
      }

      :host(.dark-mode) .input-container:hover,
      :host([dark-mode]) .input-container:hover,
      :host([darkmode]) .input-container:hover,
      :host([data-theme="dark"]) .input-container:hover,
      :host([theme="dark"]) .input-container:hover,
      :host-context(.dark-mode) .input-container:hover,
      :host-context(.dark) .input-container:hover,
      :host-context([dark-mode]) .input-container:hover,
      :host-context([darkmode]) .input-container:hover,
      :host-context([data-theme="dark"]) .input-container:hover,
      :host-context([theme="dark"]) .input-container:hover {
        border-color: var(--select-dark-input-hover-border, var(--select-input-hover-border, var(--select-dark-border-focus, var(--select-border-focus, #6366f1))));
        box-shadow: var(--select-dark-input-hover-shadow, var(--select-input-hover-shadow, var(--select-shadow-sm), 0 0 0 1px rgba(99, 102, 241, 0.12)));
      }

      :host(.dark-mode) .input-container:focus-within,
      :host([dark-mode]) .input-container:focus-within,
      :host([darkmode]) .input-container:focus-within,
      :host([data-theme="dark"]) .input-container:focus-within,
      :host([theme="dark"]) .input-container:focus-within,
      :host-context(.dark-mode) .input-container:focus-within,
      :host-context(.dark) .input-container:focus-within,
      :host-context([dark-mode]) .input-container:focus-within,
      :host-context([darkmode]) .input-container:focus-within,
      :host-context([data-theme="dark"]) .input-container:focus-within,
      :host-context([theme="dark"]) .input-container:focus-within {
        border-color: var(--select-dark-border-focus, var(--select-input-focus-border, var(--select-border-focus, #6366f1)));
        box-shadow: var(--select-dark-shadow-focus, var(--select-shadow-focus, 0 0 0 3px rgba(99, 102, 241, 0.25))), var(--select-shadow-sm);
      }

      :host(.dark-mode) .input-container::after,
      :host([dark-mode]) .input-container::after,
      :host([darkmode]) .input-container::after,
      :host([data-theme="dark"]) .input-container::after,
      :host([theme="dark"]) .input-container::after,
      :host-context(.dark-mode) .input-container::after,
      :host-context(.dark) .input-container::after,
      :host-context([dark-mode]) .input-container::after,
      :host-context([darkmode]) .input-container::after,
      :host-context([data-theme="dark"]) .input-container::after,
      :host-context([theme="dark"]) .input-container::after {
        background: var(--select-separator-dark-bg);
      }

      :host(.dark-mode) .select-dropdown,
      :host([dark-mode]) .select-dropdown,
      :host([darkmode]) .select-dropdown,
      :host([data-theme="dark"]) .select-dropdown,
      :host([theme="dark"]) .select-dropdown,
      :host-context(.dark-mode) .select-dropdown,
      :host-context(.dark) .select-dropdown,
      :host-context([dark-mode]) .select-dropdown,
      :host-context([darkmode]) .select-dropdown,
      :host-context([data-theme="dark"]) .select-dropdown,
      :host-context([theme="dark"]) .select-dropdown {
        background: var(--select-dropdown-bg, var(--select-surface));
      }

      :host(.dark-mode) .options-container,
      :host([dark-mode]) .options-container,
      :host([darkmode]) .options-container,
      :host([data-theme="dark"]) .options-container,
      :host([theme="dark"]) .options-container,
      :host-context(.dark-mode) .options-container,
      :host-context(.dark) .options-container,
      :host-context([dark-mode]) .options-container,
      :host-context([darkmode]) .options-container,
      :host-context([data-theme="dark"]) .options-container,
      :host-context([theme="dark"]) .options-container {
        background: var(--select-dropdown-bg, var(--select-surface));
        scrollbar-color: var(--select-border) transparent;
      }

      :host(.dark-mode) .selection-badge,
      :host([dark-mode]) .selection-badge,
      :host([darkmode]) .selection-badge,
      :host([data-theme="dark"]) .selection-badge,
      :host([theme="dark"]) .selection-badge,
      :host-context(.dark-mode) .selection-badge,
      :host-context(.dark) .selection-badge,
      :host-context([dark-mode]) .selection-badge,
      :host-context([darkmode]) .selection-badge,
      :host-context([data-theme="dark"]) .selection-badge,
      :host-context([theme="dark"]) .selection-badge {
        background: var(--select-dark-badge-bg, var(--select-badge-bg, var(--select-badge-dark-bg)));
        color: var(--select-dark-badge-color, var(--select-badge-color, #e0e7ff));
      }

      :host(.dark-mode) .group-header:not(:first-child),
      :host([dark-mode]) .group-header:not(:first-child),
      :host([darkmode]) .group-header:not(:first-child),
      :host([data-theme="dark"]) .group-header:not(:first-child),
      :host([theme="dark"]) .group-header:not(:first-child),
      :host-context(.dark-mode) .group-header:not(:first-child),
      :host-context(.dark) .group-header:not(:first-child),
      :host-context([dark-mode]) .group-header:not(:first-child),
      :host-context([darkmode]) .group-header:not(:first-child),
      :host-context([data-theme="dark"]) .group-header:not(:first-child),
      :host-context([theme="dark"]) .group-header:not(:first-child) {
        border-top-color: var(--select-border);
      }

      :host(.dark-mode) .group-header,
      :host([dark-mode]) .group-header,
      :host([darkmode]) .group-header,
      :host([data-theme="dark"]) .group-header,
      :host([theme="dark"]) .group-header,
      :host-context(.dark-mode) .group-header,
      :host-context(.dark) .group-header,
      :host-context([dark-mode]) .group-header,
      :host-context([darkmode]) .group-header,
      :host-context([data-theme="dark"]) .group-header,
      :host-context([theme="dark"]) .group-header {
        color: var(--select-dark-group-header-color, var(--select-group-header-color, inherit));
        background: var(--select-dark-group-header-bg, var(--select-group-header-bg, #1a1a2e));
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(255, 255, 255, 0.08));
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.3));
      }

      :host(.dark-mode) .group-header,
      :host([dark-mode]) .group-header,
      :host([darkmode]) .group-header,
      :host([data-theme="dark"]) .group-header,
      :host([theme="dark"]) .group-header {
        color: var(--select-dark-group-header-color, var(--select-group-header-dark-color, #9ca3af));
        background: var(--select-dark-group-header-bg, var(--select-group-header-dark-bg, #1a1a2e));
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(255, 255, 255, 0.08));
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.3));
      }

      :host(.dark-mode) .group-header:not(:first-child),
      :host([dark-mode]) .group-header:not(:first-child),
      :host([darkmode]) .group-header:not(:first-child),
      :host([data-theme="dark"]) .group-header:not(:first-child),
      :host([theme="dark"]) .group-header:not(:first-child) {
        border-top-color: var(--select-border);
      }

      :host(.dark-mode) .option.selected::before,
      :host([dark-mode]) .option.selected::before,
      :host([darkmode]) .option.selected::before,
      :host([data-theme="dark"]) .option.selected::before,
      :host([theme="dark"]) .option.selected::before,
      :host-context(.dark-mode) .option.selected::before,
      :host-context(.dark) .option.selected::before,
      :host-context([dark-mode]) .option.selected::before,
      :host-context([darkmode]) .option.selected::before,
      :host-context([data-theme="dark"]) .option.selected::before,
      :host-context([theme="dark"]) .option.selected::before {
        background: var(--select-accent);
      }
    `;
    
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
    this._shadow.addEventListener('pointerover', (event) => this._handleSelectedLabelPointerOver(event as PointerEvent));
    this._shadow.addEventListener('pointerout', (event) => this._handleSelectedLabelPointerOut(event as PointerEvent));
    this._shadow.addEventListener('focusin', (event) => this._handleSelectedLabelFocusIn(event as FocusEvent));
    this._shadow.addEventListener('focusout', (event) => this._handleSelectedLabelFocusOut(event as FocusEvent));
    this._shadow.addEventListener('keydown', (event) => {
      const keyboardEvent = event as KeyboardEvent;
      if (keyboardEvent.key !== 'Escape' || this._selectedLabelTooltip.hidden) return;
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this._dismissSelectedLabelTooltip();
    });
    // Arrow click handler
    if (this._arrowContainer) {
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
      this._arrowContainer.addEventListener('click', this._boundArrowClick);
    }

    if (this._clearControl) {
      this._clearControl.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
      });

      this._clearControl.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this._handleClearControlClick();
      });
    }

    // Input container click - focus input and open dropdown
    // Prevent the original pointer event from bubbling/causing default focus behavior
    // which can interfere with option click handling when opening the dropdown
    this._inputContainer.addEventListener('pointerdown', (e) => {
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
    });

    this._inputContainer.addEventListener('click', (e) => {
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
    });

    this._inputContent.addEventListener('pointermove', (e) => {
      this._updateMultiScrollDrag(e);
    });

    this._inputContent.addEventListener('pointerup', (e) => {
      this._endMultiScrollDrag(e.pointerId);
    });

    this._inputContent.addEventListener('pointercancel', (e) => {
      this._endMultiScrollDrag(e.pointerId);
    });

    this._inputContent.addEventListener('wheel', (e) => {
      if (
        this._config.selection.mode === 'multi'
        && (this._config.multiSelectDisplay?.mode ?? 'wrap') === 'horizontal'
      ) {
        const primaryDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (primaryDelta !== 0) {
          this._inputContent.scrollLeft += primaryDelta;
        }
        e.preventDefault();
      }
    }, { passive: false });
    
    // Input container click - prevent event from reaching document listener
    this._container.addEventListener('click', (e) => {
      e.stopPropagation();
    });
    
    // Input focus/blur
    this._input.addEventListener('focus', () => {
      this._runEngineEffects(this._engine.dispatch({ type: 'FOCUS_GAINED' }));
      this._handleOpen();
    });
    // When the input loses focus we normally close the dropdown, but
    // clicking an option will blur the input before the option's click
    // handler executes. To avoid the blur timer closing the dropdown
    // prematurely we use a short-lived flag that is set whenever we start
    // interacting with the options container. The close callback checks this
    // flag and skips closing if the user is about to click an option.
    this._input.addEventListener('blur', (e) => {
      this._runEngineEffects(this._engine.dispatch({ type: 'FOCUS_LOST' }));
      const related = (e as FocusEvent).relatedTarget as Node | null;
      if (related && (this._shadow.contains(related) || this._container.contains(related))) {
        return;
      }

      // Delay to allow option click/focus transitions
      this._setLifecycleTimeout(() => {
        if (this._suppressBlurClose) {
          // another pointerdown inside options is in progress; keep open
          return;
        }

        const active = document.activeElement as Node | null;
        if (active && (this._shadow.contains(active) || this._container.contains(active))) {
          return;
        }

        this._handleClose('blur');
      }, 150);
    });
    
    // Input search
    this._input.addEventListener('input', (e) => {
      if (!this._config.searchable) return;
      const query = (e.target as HTMLInputElement).value;
      if (this._selectedLabelTooltipDismissedTrigger === this._input) {
        this._selectedLabelTooltipDismissedTrigger = null;
      }
      this._handleSearch(query);
    });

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

    // Keep the input focused when a blocked disabled option is pressed. This
    // prevents the delayed blur-close path from racing the delegated click.
    this._optionsContainer.addEventListener('pointerdown', (event) => {
      this._suppressBlurClose = true;
      this._setLifecycleTimeout(() => {
        this._suppressBlurClose = false;
      }, 150); // Increased timeout to ensure click finishes before blur checks

      const option = findOptionElement(event);
      if (!option?.matches('[aria-disabled="true"], .smilodon-option--disabled, .disabled')) return;
      const resolved = resolveOptionRecord(event, option);
      if (!resolved || !resolved.record.disabled) return;
      if (this._getDisabledOptionBehavior().selectable) return;
      event.preventDefault();
    });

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

    this._optionsContainer.addEventListener('click', handleOptionEvent);
    
    // Keyboard navigation
    this._input.addEventListener('keydown', (e) => this._handleKeydown(e));
    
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
    
    this._setBusy(true);
    const generation = ++this._asyncGeneration;
    
    try {
      const items = await this._config.serverSide.fetchSelectedItems(
        this._config.serverSide.initialSelectedValues
      );
      if (generation !== this._asyncGeneration || !this.isConnected) return;

      const fetchedRegistry = createItemRegistry(items, this._itemAdapter, {
        duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
      });
      this._requestSelectionReplacement(fetchedRegistry.records, 'external-value-sync', 'initial selected items');
      
      this._updateInputDisplay();
    } catch (error) {
      if (generation !== this._asyncGeneration || !this.isConnected) return;
      this._handleError(error as Error);
    } finally {
      if (generation === this._asyncGeneration && this.isConnected) {
        this._setBusy(false);
      }
    }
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
    this._syncSelectedLabelTooltipDescription();
  }

  private _selectedLabelTriggerFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof HTMLElement)) return null;
    if (target === this._input) return target;
    const label = target.closest<HTMLElement>('.selection-badge-label');
    return label && this._inputContent.contains(label) ? label : null;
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

  private _handleSelectedLabelPointerOver(event: PointerEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.selected-label-tooltip') === this._selectedLabelTooltip) {
      this._selectedLabelTooltipPointerInside = true;
      this._clearSelectedLabelTooltipHideTimer();
      return;
    }
    const trigger = this._selectedLabelTriggerFromTarget(target);
    if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    this._selectedLabelTooltipPointerTrigger = trigger;
    this._selectedLabelTooltipDismissedTrigger = null;
    this._showSelectedLabelTooltip(trigger);
  }

  private _handleSelectedLabelPointerOut(event: PointerEvent): void {
    const target = event.target as HTMLElement | null;
    if (target === this._selectedLabelTooltip || this._selectedLabelTooltip.contains(target)) {
      if (event.relatedTarget instanceof Node && this._selectedLabelTooltip.contains(event.relatedTarget)) return;
      this._selectedLabelTooltipPointerInside = false;
      this._scheduleSelectedLabelTooltipHide();
      return;
    }
    const trigger = this._selectedLabelTriggerFromTarget(target);
    if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    if (this._selectedLabelTooltipPointerTrigger === trigger) {
      this._selectedLabelTooltipPointerTrigger = null;
      if (this._selectedLabelTooltipDismissedTrigger === trigger) {
        this._selectedLabelTooltipDismissedTrigger = null;
      }
    }
    if (event.relatedTarget === this._selectedLabelTooltip) {
      this._selectedLabelTooltipPointerInside = true;
      this._clearSelectedLabelTooltipHideTimer();
      return;
    }
    this._scheduleSelectedLabelTooltipHide();
  }

  private _handleSelectedLabelFocusIn(event: FocusEvent): void {
    const trigger = this._selectedLabelTriggerFromTarget(event.target);
    if (!trigger) return;
    this._selectedLabelTooltipFocusTrigger = trigger;
    this._selectedLabelTooltipDismissedTrigger = null;
    this._showSelectedLabelTooltip(trigger);
  }

  private _handleSelectedLabelFocusOut(event: FocusEvent): void {
    const trigger = this._selectedLabelTriggerFromTarget(event.target);
    if (!trigger || this._selectedLabelTooltipFocusTrigger !== trigger) return;
    this._selectedLabelTooltipFocusTrigger = null;
    if (this._selectedLabelTooltipDismissedTrigger === trigger) {
      this._selectedLabelTooltipDismissedTrigger = null;
    }
    this._scheduleSelectedLabelTooltipHide();
  }

  private _showSelectedLabelTooltip(trigger: HTMLElement): void {
    if (this._selectedLabelTooltipDismissedTrigger === trigger) return;
    if (!trigger.isConnected || !this._isSelectedLabelVisibleInViewport(trigger)) {
      if (this._selectedLabelTooltipTrigger === trigger) this._hideSelectedLabelTooltip();
      return;
    }
    const content = this._getSelectedLabelTooltipContent(trigger);
    if (content === null || !this._isSelectedLabelTooltipContentTruncated(trigger, content)) {
      if (trigger.classList.contains('selection-badge-label')) trigger.tabIndex = -1;
      if (this._selectedLabelTooltipTrigger === trigger) this._hideSelectedLabelTooltip();
      return;
    }

    if (trigger.classList.contains('selection-badge-label')) trigger.tabIndex = 0;
    if (this._selectedLabelTooltipTrigger !== trigger) {
      this._removeSelectedLabelTooltipDescription(this._selectedLabelTooltipTrigger);
      this._selectedLabelTooltipTrigger = trigger;
    }
    this._selectedLabelTooltip.textContent = content.text;
    this._selectedLabelTooltip.hidden = false;
    this._positionSelectedLabelTooltip(trigger);
    this._syncSelectedLabelTooltipDescription();
    this._clearSelectedLabelTooltipHideTimer();
  }

  private _positionSelectedLabelTooltip(trigger: HTMLElement): void {
    if (this._selectedLabelTooltip.hidden || !trigger.isConnected) return;
    const triggerRect = trigger.getBoundingClientRect();
    const tooltip = this._selectedLabelTooltip;
    tooltip.style.maxWidth = `min(24rem, calc(100vw - 16px))`;
    tooltip.style.direction = getComputedStyle(trigger).direction;
    const tooltipRect = tooltip.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    const rtl = getComputedStyle(trigger).direction === 'rtl';
    const desiredLeft = rtl ? triggerRect.right - tooltipRect.width : triggerRect.left;
    const left = Math.max(8, Math.min(desiredLeft, viewportWidth - tooltipRect.width - 8));
    const above = triggerRect.top - tooltipRect.height - 6;
    const top = above >= 8 ? above : Math.min(triggerRect.bottom + 6, viewportHeight - tooltipRect.height - 8);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  }

  private _syncSelectedLabelTooltipDescription(): void {
    const trigger = this._selectedLabelTooltipTrigger;
    this._removeSelectedLabelTooltipDescription(trigger);
    if (trigger && !this._selectedLabelTooltip.hidden) {
      const ids = new Set((trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
      ids.add(this._selectedLabelTooltip.id);
      trigger.setAttribute('aria-describedby', [...ids].join(' '));
    }
  }

  private _removeSelectedLabelTooltipDescription(trigger: HTMLElement | null): void {
    if (!trigger) return;
    const ids = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const remaining = ids.filter((id) => id !== this._selectedLabelTooltip.id);
    if (remaining.length) trigger.setAttribute('aria-describedby', remaining.join(' '));
    else trigger.removeAttribute('aria-describedby');
  }

  private _dismissSelectedLabelTooltip(): void {
    this._selectedLabelTooltipDismissedTrigger = this._selectedLabelTooltipFocusTrigger
      ?? this._selectedLabelTooltipTrigger
      ?? this._selectedLabelTooltipPointerTrigger;
    this._hideSelectedLabelTooltip();
  }

  private _hideSelectedLabelTooltip(clearInteractionState = false): void {
    this._clearSelectedLabelTooltipHideTimer();
    this._removeSelectedLabelTooltipDescription(this._selectedLabelTooltipTrigger);
    this._selectedLabelTooltipTrigger = null;
    this._selectedLabelTooltip.hidden = true;
    this._selectedLabelTooltipTextMeasure.textContent = '';
    if (clearInteractionState) {
      this._selectedLabelTooltipPointerTrigger = null;
      this._selectedLabelTooltipFocusTrigger = null;
      this._selectedLabelTooltipPointerInside = false;
      this._selectedLabelTooltipDismissedTrigger = null;
    }
  }

  private _clearSelectedLabelTooltipHideTimer(): void {
    if (this._selectedLabelTooltipHideTimer === null) return;
    window.clearTimeout(this._selectedLabelTooltipHideTimer);
    this._lifecycleTimers.delete(this._selectedLabelTooltipHideTimer);
    this._selectedLabelTooltipHideTimer = null;
  }

  private _scheduleSelectedLabelTooltipHide(): void {
    this._clearSelectedLabelTooltipHideTimer();
    this._selectedLabelTooltipHideTimer = this._setLifecycleTimeout(() => {
      this._selectedLabelTooltipHideTimer = null;
      if (this._selectedLabelTooltipPointerInside) return;
      const trigger = this._selectedLabelTooltipTrigger;
      if (trigger && (this._selectedLabelTooltipFocusTrigger === trigger
        || this._selectedLabelTooltipPointerTrigger === trigger)) return;
      const focusedTrigger = this._selectedLabelTooltipFocusTrigger;
      if (focusedTrigger && focusedTrigger !== this._selectedLabelTooltipDismissedTrigger
        && focusedTrigger.isConnected
        && this._isSelectedLabelVisibleInViewport(focusedTrigger)) {
        this._showSelectedLabelTooltip(focusedTrigger);
        return;
      }
      this._hideSelectedLabelTooltip();
    }, 180);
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

  private _observeSelectedLabelTooltipTargets(): void {
    if (typeof ResizeObserver === 'undefined') return;
    const hasSingleSelection = this._config.selection.mode === 'single'
      && this._getSelectedEntries().length > 0;
    const inputContent = this._getSelectedLabelTooltipContent(this._input);
    const shouldObserveInput = hasSingleSelection || inputContent?.kind === 'search-query';
    const chipLabels = this._getActiveChipBadges()
      .map((badge) => badge.querySelector<HTMLElement>('.selection-badge-label'))
      .filter((label): label is HTMLElement => label !== null);
    if (!shouldObserveInput && chipLabels.length === 0) {
      this._selectedLabelTooltipResizeObserver?.disconnect();
      this._selectedLabelTooltipResizeObserver = null;
      return;
    }
    if (!this._selectedLabelTooltipResizeObserver) {
      this._selectedLabelTooltipResizeObserver = new ResizeObserver(() => this._scheduleSelectedLabelTooltipMeasure());
    }
    this._selectedLabelTooltipResizeObserver.disconnect();
    if (shouldObserveInput) this._selectedLabelTooltipResizeObserver.observe(this._input);
    chipLabels.forEach((label) => {
      this._selectedLabelTooltipResizeObserver?.observe(label);
    });
  }

  private _scheduleSelectedLabelTooltipMeasure = (): void => {
    if (this._selectedLabelTooltipMeasureFrame !== null || !this.isConnected) return;
    this._selectedLabelTooltipMeasureFrame = this._requestLifecycleFrame(() => {
      this._selectedLabelTooltipMeasureFrame = null;
      this._refreshSelectedLabelTooltipMeasurements();
    });
  };

  private _refreshSelectedLabelTooltipMeasurements(): void {
    this._getActiveChipBadges().forEach((badge) => {
      const label = badge.querySelector<HTMLElement>('.selection-badge-label');
      if (!label) return;
      label.tabIndex = this._isSelectedLabelTruncated(label) ? 0 : -1;
    });
    const currentTrigger = this._selectedLabelTooltipTrigger;
    if (currentTrigger?.classList.contains('selection-badge-label')
      && !this._isSelectedLabelVisibleInViewport(currentTrigger)) {
      if (this._selectedLabelTooltipPointerTrigger === currentTrigger) {
        this._selectedLabelTooltipPointerTrigger = null;
      }
      this._hideSelectedLabelTooltip();
    }
    const trigger = this._selectedLabelTooltipTrigger
      ?? this._selectedLabelTooltipFocusTrigger
      ?? this._selectedLabelTooltipPointerTrigger;
    if (!trigger) return;
    if (!trigger.isConnected || !this._isSelectedLabelVisibleInViewport(trigger)) {
      if (this._selectedLabelTooltipPointerTrigger === trigger) {
        this._selectedLabelTooltipPointerTrigger = null;
      }
      if (this._selectedLabelTooltipTrigger === trigger) this._hideSelectedLabelTooltip();
      return;
    }
    const content = this._getSelectedLabelTooltipContent(trigger);
    if (content === null || !this._isSelectedLabelTooltipContentTruncated(trigger, content)) {
      if (this._selectedLabelTooltipTrigger === trigger) this._hideSelectedLabelTooltip();
      return;
    }
    this._showSelectedLabelTooltip(trigger);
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

  private _syncRenderedOptionAccessibility(): void {
    if (!this._optionsContainer || !this._engine || !this._state) return;

    const optionTargets = new Map<SelectKey, HTMLElement>();
    this._optionsContainer.querySelectorAll<HTMLElement>('[data-index]').forEach((option) => {
      const index = Number(option.getAttribute('data-index'));
      if (!Number.isFinite(index)) return;
      const key = this._itemRegistry.indexToKey.get(index);
      if (key !== undefined) optionTargets.set(key, option);
    });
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
    this._cancelDropdownExit();
    this._dropdown.removeAttribute('inert');
    this._dropdown.removeAttribute('aria-hidden');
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
    this._dropdown.style.display = 'block';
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
    this._dropdown.setAttribute('data-placement', this._resolvedDropdownPlacement);
    this._updateArrowRotation();
    // Engine + ARIA close immediately. Only the visual panel waits for exit.
    this._runEngineEffects(effects);
    this._beginDropdownExit(reason === 'disconnect' || !this.isConnected);

    this._emit('close', {});
    this._config.callbacks.onClose?.();
    this._announce('Options collapsed');
  }

  /**
   * Defer the one automatic selected-option positioning operation until the
   * dropdown's own entrance geometry has settled. Logical active/ARIA state
   * remains synchronous in _setInitialActiveOption().
   */
  private _scheduleOpenSelectedScroll(): void {
    this._cancelOpenSelectedScroll();
    const openingConfig = this._scrollToSelectedConfigAtOpen;
    if (!openingConfig.enabled) return;

    const generation = this._openSelectedScrollGeneration;
    const keyboardGeneration = this._keyboardActiveChangeGeneration;
    const initialScrollTop = this._optionsContainer.scrollTop;
    const animations: Animation[] = [];
    const frameIds = new Set<number>();
    let timerId: number | null = null;
    let completed = false;

    const isCurrent = () => generation === this._openSelectedScrollGeneration
      && this._state.isOpen
      && this.isConnected
      && this._config.scrollToSelected.enabled
      && keyboardGeneration === this._keyboardActiveChangeGeneration;

    const removeListeners = () => {
      this._optionsContainer.removeEventListener('wheel', cancelForUserInput);
      this._optionsContainer.removeEventListener('touchstart', cancelForUserInput);
      this._optionsContainer.removeEventListener('pointerdown', cancelForUserInput);
      this._optionsContainer.removeEventListener('scroll', cancelForUserScroll);
      for (const animation of animations) {
        animation.removeEventListener('finish', onAnimationStateChange);
        animation.removeEventListener('cancel', onAnimationStateChange);
      }
    };

    const cleanup = () => {
      removeListeners();
      for (const id of frameIds) cancelAnimationFrame(id);
      frameIds.clear();
      if (timerId !== null) {
        clearTimeout(timerId);
        this._lifecycleTimers.delete(timerId);
        timerId = null;
      }
      if (this._openSelectedScrollCleanup === cleanup) {
        this._openSelectedScrollCleanup = null;
      }
    };

    const cancelForUserInput = () => this._cancelOpenSelectedScroll();
    const cancelForUserScroll = () => {
      if (Math.abs(this._optionsContainer.scrollTop - initialScrollTop) > 1) {
        this._cancelOpenSelectedScroll();
      }
    };

    const finish = () => {
      if (completed) return;
      completed = true;
      cleanup();
      if (!isCurrent()) return;
      const frameId = requestAnimationFrame(() => {
        frameIds.delete(frameId);
        cleanup();
        if (!isCurrent()) return;
        if (openingConfig.onOpen === 'preserve') {
          this._restorePreservedOptionsViewport();
        } else {
          this._scrollToSelected({
            onlyIfNeeded: openingConfig.onOpen === 'reveal',
            setActive: false,
            config: openingConfig,
          });
        }
      });
      frameIds.add(frameId);
      this._openSelectedScrollCleanup = cleanup;
    };

    const onAnimationStateChange = () => {
      if (animations.every((animation) =>
        animation.playState === 'finished' || animation.playState === 'idle'
      )) finish();
    };

    const begin = () => {
      if (!isCurrent()) {
        cleanup();
        return;
      }

      const getAnimations = this._dropdown.getAnimations;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (!reducedMotion && typeof getAnimations === 'function') {
        for (const animation of getAnimations.call(this._dropdown)) {
          const timing = animation.effect?.getComputedTiming();
          if (!timing || timing.iterations === Infinity || animation.playState === 'finished'
            || animation.playState === 'idle') continue;
          animations.push(animation);
        }
      }

      if (animations.length === 0) {
        if (!reducedMotion && typeof getAnimations !== 'function') {
          const fallbackWait = this._getDropdownEntranceFallbackDurationMs();
          if (fallbackWait > 0) {
            timerId = window.setTimeout(finish, fallbackWait + 34);
            this._lifecycleTimers.add(timerId);
            return;
          }
        }
        finish();
        return;
      }

      for (const animation of animations) {
        animation.addEventListener('finish', onAnimationStateChange);
        animation.addEventListener('cancel', onAnimationStateChange);
      }

      const remainingMs = Math.max(...animations.map((animation) => {
        const timing = animation.effect?.getComputedTiming();
        const endTime = Number(timing?.endTime);
        const currentTime = Number(animation.currentTime ?? 0);
        return Number.isFinite(endTime) ? Math.max(0, endTime - currentTime) : 0;
      }));
      const boundedWait = Math.min(10_000, remainingMs + 50);
      timerId = window.setTimeout(finish, boundedWait);
      this._lifecycleTimers.add(timerId);
    };

    this._optionsContainer.addEventListener('wheel', cancelForUserInput, { passive: true });
    this._optionsContainer.addEventListener('touchstart', cancelForUserInput, { passive: true });
    this._optionsContainer.addEventListener('pointerdown', cancelForUserInput, { passive: true });
    this._optionsContainer.addEventListener('scroll', cancelForUserScroll, { passive: true });
    this._openSelectedScrollCleanup = cleanup;

    const frameId = requestAnimationFrame(() => {
      frameIds.delete(frameId);
      begin();
    });
    frameIds.add(frameId);
  }

  private _cancelOpenSelectedScroll(): void {
    this._openSelectedScrollGeneration += 1;
    this._openSelectedScrollCleanup?.();
    this._openSelectedScrollCleanup = null;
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

    if (this._guardedVirtualizer && order.length > 0
      && typeof this._guardedVirtualizer.computeWindow === 'function') {
      const viewportHeight = this._resolveGuardedViewportHeight();
      const index = this._guardedVirtualizer.computeWindow(scrollTop, viewportHeight).startIndex;
      const key = order[index] ?? null;
      if (key !== null) {
        return {
          key,
          offset: this._guardedVirtualizer.cumulativeOffset(index) - scrollTop,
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
        } else if (this._guardedVirtualizer) {
          targetScrollTop = this._guardedVirtualizer.cumulativeOffset(displayIndex) - anchor.offset;
        }
      }
    }

    if (targetScrollTop === null) targetScrollTop = anchor.scrollTop;
    let maxScrollTop = Number.POSITIVE_INFINITY;
    if (this._guardedVirtualizer) {
      maxScrollTop = Math.max(0,
        this._guardedVirtualizer.cumulativeOffset(nextOrder.length) - viewportHeight);
    } else if (scroller.scrollHeight > 0 && scroller.clientHeight > 0) {
      maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    }
    targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
    if (Math.abs(targetScrollTop - scroller.scrollTop) < 1) return;

    // The coordinator owns this single restoration write. The virtualizer may
    // update its mounted window in response, but it must not issue a second
    // physical positioning correction for this transaction.
    this._guardedVirtualScrollTop = targetScrollTop;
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

  /** Stop an outstanding exit before reopening, disconnecting or starting another one. */
  private _cancelDropdownExit(): void {
    if (this._dropdownExitTimer !== null) {
      window.clearTimeout(this._dropdownExitTimer);
      this._dropdownExitTimer = null;
    }
    this._dropdown.removeEventListener('animationend', this._onDropdownExitAnimationEnd);
    this._dropdown.removeAttribute('data-motion');
  }

  private _finishDropdownExit(): void {
    if (this._state.isOpen || this._dropdown.getAttribute('data-motion') !== 'closing') return;
    this._cancelDropdownExit();
    this._dropdown.style.display = 'none';
  }

  private _beginDropdownExit(immediate: boolean): void {
    this._cancelDropdownExit();
    // Inert + aria-hidden apply at logical close, not at animation completion.
    this._dropdown.setAttribute('inert', '');
    this._dropdown.setAttribute('aria-hidden', 'true');
    if (immediate || this._dropdown.style.display === 'none') {
      this._dropdown.style.display = 'none';
      return;
    }
    this._dropdown.setAttribute('data-motion', 'closing');
    const duration = this._getDropdownExitDurationMs();
    if (duration <= 0) {
      this._finishDropdownExit();
      return;
    }
    // animationend optimizes normal completion; timeout handles missing/cancelled events.
    this._dropdown.addEventListener('animationend', this._onDropdownExitAnimationEnd);
    this._dropdownExitTimer = window.setTimeout(() => this._finishDropdownExit(), duration + 34);
  }

  /** CSS animations may be disabled or customized by consumers; never wait forever. */
  private _getDropdownExitDurationMs(): number {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
    const style = getComputedStyle(this._dropdown);
    const names = style.animationName.split(',').map((value) => value.trim());
    if (!names.length || names.every((name) => !name || name === 'none')) return 0;
    const toMs = (value: string): number => {
      const trimmed = value.trim();
      const parsed = Number.parseFloat(trimmed);
      if (!Number.isFinite(parsed)) return 0;
      return trimmed.endsWith('ms') ? parsed : trimmed.endsWith('s') ? parsed * 1000 : 0;
    };
    const durations = style.animationDuration.split(',');
    const delays = style.animationDelay.split(',');
    const counts = style.animationIterationCount.split(',');
    const maximum = names.reduce((max, name, index) => {
      if (!name || name === 'none') return max;
      const duration = toMs(durations[index % durations.length] ?? '0s');
      const delay = toMs(delays[index % delays.length] ?? '0s');
      const count = Number.parseFloat(counts[index % counts.length] ?? '1');
      const iterations = Number.isFinite(count) ? Math.max(0, count) : 1;
      return Math.max(max, Math.max(0, duration * iterations + delay));
    }, 0);
    return Math.min(maximum, 10_000);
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
    this._restoreLiftedAncestors();

    let ancestor = this.parentElement;
    while (ancestor && ancestor !== document.body) {
      if (this._createsStackingContext(ancestor)) {
        const hadMarker = ancestor.hasAttribute('data-smilodon-open-ancestor');
        this._liftedAncestors.push({
          element: ancestor,
          position: ancestor.style.position,
          zIndex: ancestor.style.zIndex,
          hadMarker,
        });

        if (getComputedStyle(ancestor).position === 'static') {
          ancestor.style.position = 'relative';
        }

        ancestor.style.zIndex = 'var(--select-ancestor-open-z-index, var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000)))';
        ancestor.setAttribute('data-smilodon-open-ancestor', 'true');
      }

      ancestor = ancestor.parentElement;
    }
  }

  private _restoreLiftedAncestors(): void {
    for (const lifted of this._liftedAncestors) {
      lifted.element.style.position = lifted.position;
      lifted.element.style.zIndex = lifted.zIndex;

      if (!lifted.hadMarker) {
        lifted.element.removeAttribute('data-smilodon-open-ancestor');
      }
    }

    this._liftedAncestors = [];
  }

  private _createsStackingContext(element: HTMLElement): boolean {
    const style = getComputedStyle(element);

    if (style.position === 'fixed' || style.position === 'sticky') return true;
    if (style.zIndex !== 'auto' && style.position !== 'static') return true;
    if (style.opacity !== '1') return true;
    if (style.transform !== 'none') return true;
    if (style.filter !== 'none') return true;
    if ((style as CSSStyleDeclaration & { backdropFilter?: string }).backdropFilter && (style as CSSStyleDeclaration & { backdropFilter?: string }).backdropFilter !== 'none') return true;
    if (style.perspective !== 'none') return true;
    if (style.mixBlendMode !== 'normal') return true;
    if (style.isolation === 'isolate') return true;
    if (style.contain.includes('paint') || style.contain.includes('layout')) return true;
    if (style.willChange.includes('transform') || style.willChange.includes('opacity') || style.willChange.includes('filter')) return true;

    return false;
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
    const previousQuery = this._acknowledgedPendingSearchQuery ?? this._state.searchQuery;
    const queryPresenceChanged = Boolean(previousQuery) !== Boolean(query);
    if (
      this._dataRequestCoordinator
      && (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling)
    ) {
      // Keep the committed query/generation stable until the accepted snapshot
      // has been projected. Coalesce input as a latest-wins intent and dispatch
      // exactly one new generation after recovery/projection succeeds.
      this._acknowledgedPendingSearchQuery = query;
      this._input.value = query;
      this._syncClearControlState();
      if (queryPresenceChanged) this._observeSelectedLabelTooltipTargets();
      this._refreshSelectedLabelTooltipMeasurements();
      return;
    }

    if (
      this._dataLoadingConfig.protocol === 'acknowledged'
      && (this._dataLoadingConfig.searchMode === 'remote' || this._dataLoadingConfig.searchMode === 'hybrid')
    ) {
      const wasEligible = Array.from(this._state.searchQuery.trim()).length
        >= this._dataLoadingConfig.minSearchCharacters;
      const isEligible = Array.from(query.trim()).length >= this._dataLoadingConfig.minSearchCharacters;
      if (wasEligible && !isEligible) this._cancelBusyPresentation();
      this._state.searchQuery = query;
      this._syncClearControlState();
      if (queryPresenceChanged) this._observeSelectedLabelTooltipTargets();
      this._refreshSelectedLabelTooltipMeasurements();
      this._state.lastNotifiedQuery = query;
      this._state.lastNotifiedResultCount = 0;
      if (this._dataRequestCoordinator) {
        const beforeSnapshot = this._dataRequestCoordinator.getSnapshot();
        const actions = this._dataRequestCoordinator.setQuery(query);
        if (this._acknowledgedReady) this._dispatchAcknowledgedActions(actions);
        const startsRequest = actions.some((action) => action.type === 'request');
        if (this._acknowledgedReady && !startsRequest) {
          const snapshot = this._dataRequestCoordinator.getSnapshot();
          const restoredDataChanged = beforeSnapshot.items.length !== snapshot.items.length
            || beforeSnapshot.items.some((item, index) => item !== snapshot.items[index])
            || beforeSnapshot.hasMore !== snapshot.hasMore
            || JSON.stringify(beforeSnapshot.nextEligiblePosition) !== JSON.stringify(snapshot.nextEligiblePosition);
          this._state.isBusy = snapshot.busy || this._acknowledgedProjectionPending;
          this._state.isSearching = snapshot.activeRequest?.kind === 'search';
          this._syncListboxAccessibility();
          if (actions.some((action) => action.type === 'cancel') || restoredDataChanged) {
            void this._projectAcknowledgedSnapshot(snapshot, null, false);
          } else {
            this._renderOptions();
          }
        } else if (!this._acknowledgedReady) {
          this._renderOptions();
        }
      } else if (!this._state.isOpen) {
        this._handleOpen();
      } else {
        this._renderOptions();
      }
      return;
    }

    this._state.searchQuery = query;
    this._syncClearControlState();
    if (queryPresenceChanged) this._observeSelectedLabelTooltipTargets();
    this._refreshSelectedLabelTooltipMeasurements();

    if (this._dataLoadingConfig.protocol === 'acknowledged' && this._dataRequestCoordinator) {
      // Local acknowledged search has no remote request, but pagination still
      // belongs to the coordinator's current query generation.
      this._dispatchAcknowledgedActions(this._dataRequestCoordinator.setQuery(query));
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

  private _handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && !this._selectedLabelTooltip.hidden) {
      e.preventDefault();
      e.stopPropagation();
      this._dismissSelectedLabelTooltip();
      return;
    }
    if (!this._config.enabled) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!this._state.isOpen) {
          this._handleOpen();
        } else {
          this._moveActive(1, { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey });
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!this._state.isOpen) {
          this._handleOpen();
        } else {
          this._moveActive(-1, { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey });
        }
        break;
      case 'Home':
        e.preventDefault();
        if (this._state.isOpen) {
          if (this._usesSelectedFirstVisualOrder()) {
            this._moveToVisualBoundary('first', { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey });
            break;
          }
          const selectableIndices = this._getSelectableOptionIndices();
          const firstIndex = selectableIndices[0];
          if (firstIndex === undefined) break;
          this._setActive(firstIndex);
          if (this._config.selection.mode === 'multi' && e.shiftKey) {
            const targetKey = this._itemRegistry.indexToKey.get(firstIndex);
            if (targetKey !== undefined) this._selectKeyboardRange(this._rangeAnchorKey ?? targetKey, targetKey, { clear: !(e.ctrlKey || e.metaKey) });
          }
        }
        break;
      case 'End':
        e.preventDefault();
        if (this._state.isOpen) {
          if (this._usesSelectedFirstVisualOrder()) {
            this._moveToVisualBoundary('last', { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey });
            break;
          }
          const selectableIndices = this._getSelectableOptionIndices();
          const lastIndex = selectableIndices[selectableIndices.length - 1];
          if (lastIndex === undefined) break;
          this._setActive(lastIndex);
          if (this._config.selection.mode === 'multi' && e.shiftKey) {
            const targetKey = this._itemRegistry.indexToKey.get(lastIndex);
            if (targetKey !== undefined) this._selectKeyboardRange(this._rangeAnchorKey ?? targetKey, targetKey, { clear: !(e.ctrlKey || e.metaKey) });
          }
        }
        break;
      case 'PageDown':
        e.preventDefault();
        if (this._state.isOpen) {
          this._moveActive(10, { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey });
        }
        break;
      case 'PageUp':
        e.preventDefault();
        if (this._state.isOpen) {
          this._moveActive(-10, { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey });
        }
        break;
      case 'Enter':
      case ' ':
        if (e.key === ' ' && this._config.searchable && e.target === this._input) {
          // Preserve native editing but shield the composed Space keydown from
          // ancestor shortcuts/triggers that could steal focus or close the popup.
          // Do not preventDefault: the browser must insert Space and emit input.
          e.stopPropagation();
          break;
        }
        e.preventDefault();
        if (!this._state.isOpen) {
          this._handleOpen();
        } else {
          const activeKey = this._engine.state.activeKey;
          const currentIndex = activeKey === null ? -1 : this._itemRegistry.keyToIndex.get(activeKey) ?? -1;
          if (currentIndex >= 0) {
            this._selectOption(currentIndex, { shiftKey: e.shiftKey, toggleKey: e.ctrlKey || e.metaKey, reason: 'keyboard' });
          }
        }
        break;
      case 'Escape':
        e.preventDefault();
        this._handleClose('escape');
        break;
      case 'Tab':
        if (this._state.isOpen) {
          this._handleClose();
        }
        break;
      case 'a':
      case 'A':
        if ((e.ctrlKey || e.metaKey) && !e.altKey
          && this._config.selection.mode === 'multi' && !this._config.searchable) {
          e.preventDefault();
          this._selectAll();
        }
        break;
      default:
        // Type-ahead search
        if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
          this._handleTypeAhead(e.key);
        }
        break;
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
    if (!option && record && this._guardedVirtualizer) {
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
    if (this._guardedVirtualizer) {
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

    // Keep active/focus styling aligned with the most recently interacted option.
    // Without this, a previously selected item may retain active classes/styles
    // after selecting a different option.
    if (!record.disabled) {
      this._dispatchActiveKey(record.key, reason === 'keyboard' ? 'keyboard' : 'pointer', 'option selection');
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
    this._emitChange();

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
    this._emitChange();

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
    return Array.from(this._inputContent.querySelectorAll<HTMLSpanElement>('.selection-badge'))
      .filter((badge) => badge.dataset.motion !== 'exiting' && !badge.hasAttribute('inert'));
  }

  private _getActiveChipRemoveButtons(): HTMLButtonElement[] {
    return this._getActiveChipBadges()
      .map((badge) => badge.querySelector<HTMLButtonElement>('[part="chip-remove"]'))
      .filter((button): button is HTMLButtonElement => button !== null && !button.disabled);
  }

  private _clearChipPresentation(): void {
    const badges = new Set(this._chipElements.values());
    const tooltipTriggers = [
      this._selectedLabelTooltipTrigger,
      this._selectedLabelTooltipPointerTrigger,
      this._selectedLabelTooltipFocusTrigger,
      this._selectedLabelTooltipDismissedTrigger,
    ];
    if (tooltipTriggers.some((trigger) => trigger !== null
      && Array.from(badges).some((badge) => badge.contains(trigger)))) {
      this._hideSelectedLabelTooltip(true);
    }
    for (const [key, state] of this._chipExitStates) {
      window.clearTimeout(state.timer);
      this._chipExitStates.delete(key);
      state.animations.forEach((animation) => animation.cancel());
    }
    for (const badge of this._chipElements.values()) {
      badge.removeAttribute('inert');
      badge.remove();
    }
    this._chipExitStates.clear();
    this._chipElements.clear();
  }

  private _cancelChipExit(key: SelectKey, badge: HTMLSpanElement): void {
    const state = this._chipExitStates.get(key);
    if (!state || state.badge !== badge) return;
    window.clearTimeout(state.timer);
    this._chipExitStates.delete(key);
    state.animations.forEach((animation) => animation.cancel());
    badge.removeAttribute('data-motion');
    badge.removeAttribute('aria-hidden');
    badge.removeAttribute('inert');
    badge.setAttribute('part', 'chip');
    const removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (removeButton) removeButton.disabled = false;
  }

  private _finishChipExit(key: SelectKey, expected: HTMLSpanElement): void {
    const state = this._chipExitStates.get(key);
    if (!state || state.badge !== expected) return;
    window.clearTimeout(state.timer);
    this._chipExitStates.delete(key);
    state.animations.forEach((animation) => {
      if (animation.playState !== 'finished') animation.cancel();
    });
    this._chipElements.delete(key);
    expected.remove();
    if (this.isConnected) {
      this._syncMultiSelectPlaceholderVisibility();
      this._observeSelectedLabelTooltipTargets();
      this._refreshSelectedLabelTooltipMeasurements();
    }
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

  private _beginChipExit(key: SelectKey, badge: HTMLSpanElement): void {
    if (this._chipExitStates.has(key)) return;
    this._moveFocusOutOfChip(badge);
    const label = badge.querySelector<HTMLElement>('.selection-badge-label');
    if (label) {
      this._removeSelectedLabelTooltipDescription(label);
      label.tabIndex = -1;
      if (this._selectedLabelTooltipPointerTrigger === label) this._selectedLabelTooltipPointerTrigger = null;
      if (this._selectedLabelTooltipFocusTrigger === label) this._selectedLabelTooltipFocusTrigger = null;
      if (this._selectedLabelTooltipDismissedTrigger === label) this._selectedLabelTooltipDismissedTrigger = null;
      if (this._selectedLabelTooltipTrigger === label) this._hideSelectedLabelTooltip();
    }

    badge.dataset.motion = 'exiting';
    badge.setAttribute('aria-hidden', 'true');
    badge.setAttribute('inert', '');
    badge.setAttribute('part', 'chip-exiting');
    const removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (removeButton) removeButton.disabled = true;
    // Force style resolution after the exiting part is exposed. This also
    // verifies that a consumer keyframe is actually available across Shadow DOM.
    badge.getBoundingClientRect();
    const animations = (typeof badge.getAnimations === 'function' ? badge.getAnimations() : []).filter((animation) => {
      const cssAnimation = animation as CSSAnimation;
      return typeof cssAnimation.animationName === 'string'
        && cssAnimation.animationName !== 'none'
        && animation.playState !== 'idle';
    });
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion || animations.length === 0) {
      badge.removeAttribute('data-motion');
      this._chipExitStates.set(key, { badge, animations: [], timer: 0 });
      this._finishChipExit(key, badge);
      return;
    }

    const endTimes = animations.map((animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0));
    const maxEndTime = Math.max(0, ...endTimes);
    const fallbackDelay = Math.min(Number.isFinite(maxEndTime) ? maxEndTime + 100 : 1000, 5000);
    const timer = window.setTimeout(() => this._finishChipExit(key, badge), fallbackDelay);
    this._chipExitStates.set(key, { badge, animations, timer });
    void Promise.allSettled(animations.map((animation) => animation.finished))
      .then(() => this._finishChipExit(key, badge));
  }

  private _createChip(key: SelectKey): HTMLSpanElement {
    const badge = document.createElement('span');
    badge.className = 'selection-badge';
    badge.setAttribute('part', 'chip');
    const label = document.createElement('span');
    label.className = 'selection-badge-label';
    label.setAttribute('part', 'chip-label');
    this._selectedLabelKeys.set(label, key);
    badge.appendChild(label);
    this._chipElements.set(key, badge);
    return badge;
  }

  private _updateChip(key: SelectKey, index: number, item: unknown, badge: HTMLSpanElement): void {
    const getLabel = this._config.serverSide.getLabelFromItem || ((value) => (value as any)?.label ?? String(value));
    const labelText = getLabel(item);
    badge.className = 'selection-badge';
    if (this._config.styles.classNames?.badge) {
      badge.classList.add(...this._config.styles.classNames.badge.split(' ').filter(Boolean));
    }
    badge.setAttribute('part', 'chip');
    badge.removeAttribute('aria-hidden');
    badge.removeAttribute('inert');
    badge.removeAttribute('data-motion');
    const label = badge.querySelector<HTMLElement>('.selection-badge-label')!;
    label.className = 'selection-badge-label';
    if (this._config.styles.classNames?.badgeLabel) {
      label.classList.add(...this._config.styles.classNames.badgeLabel.split(' ').filter(Boolean));
    }
    label.textContent = labelText;
    this._selectedLabelKeys.set(label, key);

    const shouldShowRemove = this._config.selection.showRemoveButton !== false;
    let removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (!shouldShowRemove) {
      removeButton?.remove();
      return;
    }
    if (!removeButton) {
      removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        event.preventDefault();
      });
      removeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        event.preventDefault();
        this._handleOptionRemove(index, key);
      });
      const removeIcon = document.createElement('span');
      removeIcon.className = 'badge-remove-icon';
      removeIcon.setAttribute('part', 'chip-remove-icon');
      removeButton.appendChild(removeIcon);
      badge.appendChild(removeButton);
    }
    removeButton.className = 'badge-remove';
    if (this._config.styles.classNames?.removeButton) {
      removeButton.classList.add(...this._config.styles.classNames.removeButton.split(' ').filter(Boolean));
    }
    if (this._config.styles.classNames?.badgeRemove) {
      removeButton.classList.add(...this._config.styles.classNames.badgeRemove.split(' ').filter(Boolean));
    }
    removeButton.setAttribute('part', 'chip-remove');
    removeButton.setAttribute('aria-label', `Remove ${labelText}`);
    removeButton.disabled = false;
    const removeIcon = removeButton.querySelector<HTMLElement>('[part="chip-remove-icon"]')!;
    removeIcon.className = 'badge-remove-icon';
    if (this._config.styles.classNames?.badgeRemoveIcon) {
      removeIcon.classList.add(...this._config.styles.classNames.badgeRemoveIcon.split(' ').filter(Boolean));
    }
    this._setIconContent(removeIcon, this._config.selection.removeButtonIcon, '×');
  }

  private _renderSelectedChips(entries: { key: SelectKey; index: number; item: unknown }[]): void {
    const selectedKeys = new Set(entries.map(({ key }) => key));
    for (const { key, index, item } of entries) {
      let badge = this._chipElements.get(key);
      if (!badge) badge = this._createChip(key);
      this._cancelChipExit(key, badge);
      this._updateChip(key, index, item, badge);
    }

    for (const [key, badge] of this._chipElements) {
      if (!selectedKeys.has(key)) this._beginChipExit(key, badge);
    }

    // Do not move chips merely because another chip entered its exit period.
    // That keeps the exiting chip in its original layout slot while the active
    // sequence remains correct. Reorder only when selected-key order changed.
    const desiredBadges = entries
      .map(({ key }) => this._chipElements.get(key))
      .filter((badge): badge is HTMLSpanElement => badge !== undefined);
    const currentBadges = this._getActiveChipBadges();
    const orderChanged = desiredBadges.length !== currentBadges.length
      || desiredBadges.some((badge, index) => badge !== currentBadges[index]);
    if (orderChanged) {
      let nextSibling: Node = this._input;
      for (let index = desiredBadges.length - 1; index >= 0; index -= 1) {
        const badge = desiredBadges[index];
        if (badge.nextSibling !== nextSibling) this._inputContent.insertBefore(badge, nextSibling);
        nextSibling = badge;
      }
    }

    this._syncMultiSelectPlaceholderVisibility();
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
      ? Array.from(this._chipElements.entries()).find(([, badge]) => badge === focusedBadge)?.[0] ?? null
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
    this._syncClearControlState();
    this._observeSelectedLabelTooltipTargets();
    this._refreshSelectedLabelTooltipMeasurements();

    if (focusedChipKey !== null && !nextKeys.has(focusedChipKey)) {
      const removeButtons = this._getActiveChipRemoveButtons();
      if (removeButtons.length > 0) {
        const nextFocusIndex = Math.min(Math.max(focusedBadgeIndex, 0), removeButtons.length - 1);
        removeButtons[nextFocusIndex].focus({ preventScroll: true });
      } else {
        this._input.focus({ preventScroll: true });
      }
    } else if (focusedChipKey !== null && focusedElement && !focusedElement.isConnected) {
      const badge = this._chipElements.get(focusedChipKey);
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
    if (this._selectedLabelTooltipFocusTrigger === this._input
      || this._selectedLabelTooltipPointerTrigger === this._input) {
      this._showSelectedLabelTooltip(this._input);
    }
  }

  private _cancelLatestChipScroll(): void {
    this._latestChipScrollGeneration += 1;
    if (this._latestChipScrollFrame !== null) {
      cancelAnimationFrame(this._latestChipScrollFrame);
      this._latestChipScrollFrame = null;
    }
  }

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
    if (!option && this._guardedVirtualizer) {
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
    if (busy) this._beginBusyPresentation();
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

  private _emitChange(): void {
    const selectedEntries = this._getSelectedEntries();
    const selectedItems = selectedEntries.map(({ item }) => item);
    const getValue = this._config.serverSide.getValueFromItem || ((item) => (item as any)?.value ?? item);
    const selectedValues = selectedItems.map(getValue);
    const selectedIndices = selectedEntries.map(({ index }) => index).filter((index) => index >= 0);

    this._emit('change', { selectedItems, selectedValues, selectedIndices });
    this._config.callbacks.onChange?.(selectedItems, selectedValues);
  }

  // Public API

  get optionRenderer(): OptionRendererFn | undefined {
    return this._optionRenderer;
  }

  set optionRenderer(renderer: OptionRendererFn | undefined) {
    if (this._optionRenderer === renderer) return;

    this._invalidateGuardedMeasurements();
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
   * Set selected items by value
   */
  async setSelectedValues(values: unknown[]): Promise<void> {
    if (this._config.serverSide.enabled && this._config.serverSide.fetchSelectedItems) {
      await this._loadSelectedItemsByValues(values);
    } else {
      this._ensureRegistryCurrent();

      const selected = this._itemRegistry.records
        .filter((record) => arrayIncludesValue(values, record.value) && !this._isOptionSelectionBlocked(record.item));
      this._requestSelectionReplacement(selected, 'external-value-sync', 'setSelectedValues');
      
      this._renderOptions();
      this._updateInputDisplay();
      this._emitChange();
    }
  }

  /**
   * Load and select items by their values (for infinite scroll scenario)
   */
  private async _loadSelectedItemsByValues(values: unknown[]): Promise<void> {
    if (!this._config.serverSide.fetchSelectedItems) return;
    
    this._setBusy(true);
    const generation = ++this._asyncGeneration;
    
    try {
      const items = await this._config.serverSide.fetchSelectedItems(values);
      if (generation !== this._asyncGeneration || !this.isConnected) return;

      const fetchedRegistry = createItemRegistry(items, this._itemAdapter, {
        duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
      });
      this._requestSelectionReplacement(fetchedRegistry.records, 'external-value-sync', 'fetched selected items');
      
      this._renderOptions();
      this._updateInputDisplay();
      this._emitChange();
      
      // Scroll to selected if configured
      if (this._config.scrollToSelected.enabled) {
        this._scrollToSelected();
      }
    } catch (error) {
      if (generation !== this._asyncGeneration || !this.isConnected) return;
      this._handleError(error as Error);
    } finally {
      if (generation === this._asyncGeneration && this.isConnected) {
        this._setBusy(false);
      }
    }
  }

  /**
   * Clear all selections
   */
  clear(): void {
    this._ensureRegistryCurrent();
    this._dispatchSelection({ type: 'CLEAR_SELECTION_REQUEST', reason: 'programmatic' }, 'clear');
    this._renderOptions();
    this._updateInputDisplay();
    this._emitChange();
    this._syncClearControlState();
  }

  /**
   * Clear search query and restore full option list
   */
  clearSearch(): void {
    if (
      this._dataLoadingConfig.protocol === 'acknowledged'
      && (this._dataLoadingConfig.searchMode === 'remote' || this._dataLoadingConfig.searchMode === 'hybrid')
      && this._dataRequestCoordinator
    ) {
      this._input.value = '';
      this._handleSearch('');
      return;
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
    this._observeSelectedLabelTooltipTargets();
    this._refreshSelectedLabelTooltipMeasurements();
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
  updateConfig(config: SelectInstanceConfig): void {
    this._invalidateGuardedMeasurements();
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
    
    // Update input state based on new config
    if (this._input) {
      this._input.readOnly = !this._config.searchable;
      this._syncComboboxAccessibility();
      if (this._config.selection.mode === 'multi') {
        this._syncMultiSelectPlaceholderVisibility();
      } else if (this._state.selectedIndices.size === 0) {
        this._input.placeholder = this._config.placeholder || 'Select an option...';
      }
    }

    if (this._clearControl) {
      this._clearControl.setAttribute('aria-label', this._config.clearControl.ariaLabel || 'Clear selection and search');
    }

    if (this._clearControlIcon) {
      // Use config icon if provided, otherwise default SVG
      if (this._config.clearControl.icon) {
        this._clearControlIcon.textContent = this._config.clearControl.icon;
      } else {
        this._clearControlIcon.innerHTML = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      }
    }

    this._syncStyleConfigVariables();
    this._syncDropdownConfigInlineStyles();

    this._syncListboxAccessibility();

    if (this.isConnected) {
      this._syncDirectionConfig();
      this._syncInputContainerMode();
      this._syncMultiSelectDisplayConfig();
      this._syncDropdownPlacement();
      
      // Re-initialize observers in case infinite scroll was enabled/disabled
      this._initializeObservers();

      this._syncClearControlState();
      if (!this._isActivelyEditingSearchInput()) this._updateInputDisplay();
      
      this._renderOptions();
    } else {
      this._syncInputContainerMode();
      this._syncMultiSelectDisplayConfig();
      this._syncClearControlState();
      if (!this._isActivelyEditingSearchInput()) this._updateInputDisplay();
    }

    this._acknowledgedSearchMode = this._dataLoadingConfig.searchMode;
    if (this._dataLoadingConfig.protocol === 'legacy') this._acknowledgedDeferredStart = false;
    const coordinator = this._dataRequestCoordinator;
    const switchesToLegacy = previousDataLoadingConfig.protocol === 'acknowledged'
      && this._dataLoadingConfig.protocol === 'legacy';
    const acknowledgedModeChanged = previousDataLoadingConfig.protocol !== this._dataLoadingConfig.protocol
      || previousDataLoadingConfig.searchMode !== this._dataLoadingConfig.searchMode
      || previousDataLoadingConfig.paginationMode !== this._dataLoadingConfig.paginationMode;
    if (searchEligibilityBecameInactive) this._cancelBusyPresentation();

    if (coordinator && switchesToLegacy) {
      if (this._acknowledgedReady && !this._acknowledgedProjectionPending && !this._acknowledgedProjectionSettling) {
        const update = coordinator.updateConfig(this._createCoordinatorConfig());
        if (update.status === 'accepted') this._dispatchAcknowledgedActions(update.actions);
      }
      this._acknowledgedReady = false;
      this._dispatchAcknowledgedActions(coordinator.disconnect());
      if (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling) {
        this._clearAcknowledgedCoordinatorAfterProjection = true;
      } else {
        this._dataRequestCoordinator = null;
        this._acknowledgedSearchMode = null;
        this._state.isBusy = false;
        this._state.isSearching = false;
        this._syncListboxAccessibility();
        this._renderOptions();
      }
    } else if (coordinator && this._dataLoadingConfig.protocol === 'acknowledged') {
      this._clearAcknowledgedCoordinatorAfterProjection = false;
      if (this._acknowledgedProjectionPending || this._acknowledgedProjectionSettling) {
        this._acknowledgedConfigUpdatePending = true;
        this._acknowledgedDeferredModeChange ||= acknowledgedModeChanged;
      } else if (this._acknowledgedReady) {
        const update = coordinator.updateConfig(this._createCoordinatorConfig());
        if (update.status === 'accepted') {
          this._dispatchAcknowledgedActions(update.actions);
          const snapshot = coordinator.getSnapshot();
          this._state.isBusy = snapshot.busy;
          this._state.isSearching = snapshot.activeRequest?.kind === 'search';
          this._syncListboxAccessibility();
          if (update.actions.every((action) => action.type !== 'request')) {
            if (this._acknowledgedSnapshotDiffersFromLoadedItems(snapshot)) {
              this._reconcileAcknowledgedSnapshot(snapshot);
            } else {
              this._renderOptions();
            }
          }
        }
      }
    }

    this._observeSelectedLabelTooltipTargets();
    this._refreshSelectedLabelTooltipMeasurements();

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
    const projectionRecoveryOnly = Boolean(
      this._dataRequestCoordinator && this._acknowledgedProjectionPending,
    );
    if (this._dataLoadingConfig.protocol !== 'acknowledged' && !projectionRecoveryOnly) return;

    if (this._dataLoadingConfig.protocol === 'acknowledged' && !this._ensureDataRequestCoordinator()) return;
    if (!this.isConnected) {
      if (!this._hasEverConnected) this._acknowledgedDeferredStart = true;
      return;
    }
    if (this._acknowledgedReady) return;
    if (this._acknowledgedStartTask) {
      // A reconnect can arrive while the previous readiness task is still
      // unwinding an interrupted render. Preserve the restart request so the
      // accepted projection is recovered as soon as that task settles.
      this._acknowledgedDeferredStart = true;
      return;
    }

    const task = this._startAcknowledgedDataLoading();
    this._acknowledgedStartTask = task;
    void task.finally(() => {
      if (this._acknowledgedStartTask !== task) return;
      this._acknowledgedStartTask = null;
      if (this._acknowledgedDeferredStart && this.isConnected) {
        this._acknowledgedDeferredStart = false;
        this.startDataLoading();
      }
    }).catch((error) => this._handleError(error as Error));
  }

  /** Return detached coordinator state without exposing its canonical item storage. */
  getDataLoadingState(): DataLoadingStateSnapshot {
    const coordinator = this._dataRequestCoordinator;
    if (!coordinator) {
      const isRemote = this._dataLoadingConfig.searchMode === 'remote'
        || this._dataLoadingConfig.searchMode === 'hybrid';
      const nextEligiblePosition = this._dataLoadingConfig.paginationMode === 'cursor'
        ? { mode: 'cursor' as const, ordinal: 1 }
        : {
          mode: 'page' as const,
          page: isRemote
            ? this._dataLoadingConfig.firstPage
            : (this._config.infiniteScroll.initialPage ?? 1) + 1,
        };
      return {
        status: 'idle',
        connected: this.isConnected,
        busy: false,
        projectionPending: false,
        queryGeneration: 0,
        activeRequest: null,
        hasMore: this._dataLoadingConfig.protocol === 'acknowledged'
          && !isRemote
          && (this._config.infiniteScroll.enabled || this._config.loadMore.enabled),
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
      busy: snapshot.busy || this._acknowledgedProjectionPending,
      projectionPending: this._acknowledgedProjectionPending,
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
    const coordinator = this._dataRequestCoordinator;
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
      this._acknowledgedLastRequest = request;
      this._acknowledgedProjectionRequest = request;
      this._acknowledgedProjectionAttempt = 0;
      this._acknowledgedProjectionCommitsPosition = advancesPosition;
      void this._projectAcknowledgedSnapshot(
        coordinator.getSnapshot(),
        request,
        advancesPosition,
      );
    } else if (result === 'resource-limit') {
      const resourceLimit = coordinator.getSnapshot().resourceLimit;
      this._emit('diagnostic', {
        timestamp: Date.now(),
        source: 'event',
        name: 'acknowledgedDataLoadingResourceLimit',
        detail: resourceLimit,
      });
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

  private _ensureDataRequestCoordinator(): DataRequestCoordinator | null {
    if (!this._dataRequestCoordinator) {
      try {
        this._dataRequestCoordinator = new DataRequestCoordinator({
          config: this._createCoordinatorConfig(),
          initialQuery: this._state.searchQuery,
          initialItems: this._state.loadedItems,
          hasMore: this._config.infiniteScroll.enabled || this._config.loadMore.enabled,
        });
      } catch (error) {
        const detail: DataLoadingConfigErrorDetail = {
          issues: [{
            path: 'dataLoading',
            code: 'invalid-value',
            message: `Acknowledged data loading could not start: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
        this._emit('dataLoadingConfigError', detail);
        try {
          this._dataLoadingConfigErrorCallback?.(detail);
        } catch (callbackError) {
          this._handleError(callbackError as Error);
        }
        return null;
      }
    }
    this._acknowledgedSearchMode = this._dataLoadingConfig.searchMode;
    return this._dataRequestCoordinator;
  }

  private async _startAcknowledgedDataLoading(): Promise<void> {
    const coordinator = this._dataRequestCoordinator;
    const projectionRecoveryOnly = Boolean(coordinator && this._acknowledgedProjectionPending);
    if (
      !coordinator
      || (this._dataLoadingConfig.protocol !== 'acknowledged' && !projectionRecoveryOnly)
      || !this.isConnected
    ) return;
    if (this._acknowledgedReady) return;

    if (this._acknowledgedProjectionPending) {
      const interruptedProjection = this._acknowledgedProjectionTask;
      if (interruptedProjection) await interruptedProjection;
      if (!this.isConnected) return;
      if (this._acknowledgedProjectionPending) {
        await this._retryAcknowledgedProjection();
      }
      if (!this.isConnected || this._acknowledgedProjectionPending) return;
    }

    if (
      this._dataLoadingConfig.protocol !== 'acknowledged'
      || !this._dataRequestCoordinator
    ) return;

    if (this._acknowledgedPendingSearchQuery !== null) {
      this._state.searchQuery = this._acknowledgedPendingSearchQuery;
      this._input.value = this._acknowledgedPendingSearchQuery;
      this._acknowledgedPendingSearchQuery = null;
    }

    const configUpdate = coordinator.updateConfig(this._createCoordinatorConfig());
    if (configUpdate.status !== 'accepted') {
      this._acknowledgedReady = false;
      return;
    }
    this._acknowledgedConfigUpdatePending = false;
    this._acknowledgedDeferredModeChange = false;
    this._clearAcknowledgedCoordinatorAfterProjection = false;

    this._acknowledgedReady = true;
    this._initializeObservers();
    const configActions = configUpdate.actions;
    this._dispatchAcknowledgedActions(configActions);
    const connectionActions = coordinator.connect(this._state.searchQuery);
    this._dispatchAcknowledgedActions(connectionActions);
    if (configActions.length === 0 && connectionActions.length === 0) this._renderOptions();
    const readyRenderCycleId = this._renderCycleId;
    const readyRenderCompleted = await this._waitForRenderCycle(readyRenderCycleId);
    if (!readyRenderCompleted) {
      this._acknowledgedReady = false;
      throw new Error('Acknowledged readiness render was superseded before completion');
    }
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
    const sourceIndices = [...filteredIndices];
    const sourceOrderedKeys = groupedPresentation.length > 0
      ? groupedPresentation.flatMap((group) => group.orderedKeys)
      : sourceIndices
        .map((index) => this._itemRegistry.indexToKey.get(index))
        .filter((key): key is SelectKey => key !== undefined);
    const shouldProjectSelectedFirst = this._usesSelectedFirstVisualOrder()
      && groupedPresentation.length === 0;
    const selectedKeys = this._selectedOptionsSelectionAtOpen ?? this._engine.state.selectedKeys;
    const filteredKeys = shouldProjectSelectedFirst
      ? projectSelectedOptionKeys(sourceOrderedKeys, selectedKeys, 'selected-first')
      : sourceOrderedKeys;
    const indices = filteredKeys
      .map((key) => this._itemRegistry.keyToIndex.get(key))
      .filter((index): index is number => index !== undefined);
    const displayIndexByKey = new Map<SelectKey, number>();
    const sourceIndexByKey = new Map<SelectKey, number>();
    filteredKeys.forEach((key, displayIndex) => {
      displayIndexByKey.set(key, displayIndex);
      const sourceIndex = this._itemRegistry.keyToIndex.get(key);
      if (sourceIndex !== undefined) sourceIndexByKey.set(key, sourceIndex);
    });

    return {
      mode: 'legacy-full',
      filteredIndices: indices,
      filteredKeys,
      intendedRenderKeys: filteredKeys.slice(),
      displayIndexByKey,
      sourceIndexByKey,
      filteredIndexByKey: displayIndexByKey,
      groupedPresentation,
    };
  }

  private _createVirtualRenderPlan(startIndex: number, endIndex: number): EnhancedSelectRenderPlan {
    const filteredKeys = this._renderPlan.filteredKeys.slice();
    const intendedRenderKeys = computeWindowKeys(filteredKeys, startIndex, endIndex);
    const filteredIndices = intendedRenderKeys
      .map((key) => this._itemRegistry.keyToIndex.get(key))
      .filter((index): index is number => index !== undefined);
    const displayIndexByKey = new Map(this._renderPlan.displayIndexByKey);

    return {
      mode: 'virtual-window',
      filteredIndices,
      filteredKeys,
      intendedRenderKeys,
      displayIndexByKey,
      sourceIndexByKey: new Map(this._renderPlan.sourceIndexByKey),
      filteredIndexByKey: displayIndexByKey,
      groupedPresentation: this._renderPlan.groupedPresentation,
    };
  }

  private _ensureGuardedVirtualizer(filteredKeys: readonly SelectKey[]): Virtualizer {
    const keysChanged = this._guardedVirtualizer !== null && (
      filteredKeys.length !== this._guardedVirtualizerKeys.length
      || filteredKeys.some((key, index) => !Object.is(key, this._guardedVirtualizerKeys[index]))
    );
    if (keysChanged) this._destroyGuardedVirtualizer(true);

    if (!this._guardedVirtualizer) {
      // The controller only calculates ranges and scroll intents. Give it a
      // detached container so its internal styling never touches rendered UI.
      this._guardedVirtualizer = new Virtualizer(
        document.createElement('div'),
        filteredKeys.length,
        (index) => this._renderPlan.filteredKeys[index],
        {
          estimatedItemHeight: this._resolveGuardedEstimatedItemHeight(),
          buffer: 0,
          measurementThreshold: 0,
        },
      );
      this._guardedVirtualScrollTop = this._optionsContainer.scrollTop;
      this._guardedVirtualViewportHeight = this._resolveGuardedViewportHeight();
      this._optionsContainer.addEventListener('scroll', this._onGuardedVirtualScroll, { passive: true });
      this._guardedScrollListenerAttached = true;
    }

    this._guardedVirtualizerKeys = [...filteredKeys];
    return this._guardedVirtualizer;
  }

  private _resolveGuardedEstimatedItemHeight(): number {
    const configuredHeight = this._config.estimatedItemHeight;
    if (typeof configuredHeight === 'number' && Number.isFinite(configuredHeight) && configuredHeight > 0) {
      return configuredHeight;
    }

    const renderedOption = this._optionsContainer.querySelector<HTMLElement>('[part="option"]');
    const measuredHeight = renderedOption?.getBoundingClientRect().height || renderedOption?.offsetHeight;
    if (typeof measuredHeight === 'number' && Number.isFinite(measuredHeight) && measuredHeight > 0) {
      return measuredHeight;
    }

    return 48;
  }

  private _resolveGuardedViewportHeight(): number {
    const candidates = [
      this._optionsContainer.clientHeight,
      this._optionsContainer.getBoundingClientRect().height,
    ];
    return candidates.find((height) => Number.isFinite(height) && height > 0) ?? 0;
  }

  private _clampGuardedScrollPosition(itemCount: number, viewportHeight: number): number {
    if (!this._guardedVirtualizer) return 0;

    const totalHeight = this._guardedVirtualizer.cumulativeOffset(itemCount);
    const maxScrollTop = Math.max(0, totalHeight - viewportHeight);
    const scrollTop = Math.min(Math.max(0, this._guardedVirtualScrollTop), maxScrollTop);
    this._guardedVirtualScrollTop = scrollTop;
    if (this._optionsContainer.scrollTop !== scrollTop) {
      this._optionsContainer.scrollTop = scrollTop;
    }
    return scrollTop;
  }

  private _createGuardedSpacer(position: 'top' | 'bottom', height: number): HTMLElement {
    const spacer = document.createElement('div');
    spacer.setAttribute('data-virtual-spacer', position);
    spacer.setAttribute('aria-hidden', 'true');
    spacer.setAttribute('role', 'presentation');
    spacer.style.height = `${Number.isFinite(height) ? Math.max(0, height) : 0}px`;
    spacer.style.minHeight = '0';
    spacer.style.flex = '0 0 auto';
    spacer.style.pointerEvents = 'none';
    return spacer;
  }

  private _appendGuardedTopSpacer(): void {
    const virtualizer = this._guardedVirtualizer;
    const window = this._guardedVirtualWindow;
    if (!virtualizer || !window) return;

    this._optionsContainer.appendChild(
      this._createGuardedSpacer('top', virtualizer.cumulativeOffset(window.startIndex)),
    );
  }

  private _appendGuardedBottomSpacer(): void {
    const virtualizer = this._guardedVirtualizer;
    const window = this._guardedVirtualWindow;
    if (!virtualizer || !window) return;

    const totalHeight = virtualizer.cumulativeOffset(this._renderPlan.filteredKeys.length);
    const endOffset = virtualizer.cumulativeOffset(window.endIndex);
    this._optionsContainer.appendChild(
      this._createGuardedSpacer('bottom', Math.max(0, totalHeight - endOffset)),
    );
  }

  private _resolveGuardedOverscan(): number {
    return 2;
  }

  private _applyGuardedWindowUpdate(
    update: { window: { startIndex: number; endIndex: number; windowSize: number }; scrollTop: number; viewportHeight: number },
    overscan = 0,
  ): boolean {
    if (!this._guardedVirtualizer) return false;

    this._guardedVirtualScrollTop = update.scrollTop;
    this._guardedVirtualViewportHeight = update.viewportHeight;
    const itemCount = this._renderPlan.filteredKeys.length;
    const nextWindow = {
      startIndex: Math.max(0, update.window.startIndex - overscan),
      endIndex: Math.min(itemCount, update.window.endIndex + 1 + overscan),
    };
    const changed = this._guardedVirtualWindow?.startIndex !== nextWindow.startIndex
      || this._guardedVirtualWindow?.endIndex !== nextWindow.endIndex;
    this._guardedVirtualWindow = nextWindow;
    return changed;
  }

  private _scheduleGuardedVirtualWindowUpdate(): void {
    if (!this._guardedVirtualizer || this._guardedVirtualWindowRafId !== null) return;

    this._guardedVirtualWindowRafId = this._requestLifecycleFrame(() => {
      this._guardedVirtualWindowRafId = null;
      const virtualizer = this._guardedVirtualizer;
      if (!virtualizer) return;

      const update = virtualizer.updateWindow(
        this._optionsContainer.scrollTop,
        this._resolveGuardedViewportHeight(),
      );
      this._guardedVirtualOverscan = this._resolveGuardedOverscan();
      if (update && this._applyGuardedWindowUpdate(update, this._guardedVirtualOverscan)) {
        this._renderOptions();
      }
    });
  }

  private _cancelGuardedVirtualWindowUpdate(): void {
    if (this._guardedVirtualWindowRafId === null) return;
    cancelAnimationFrame(this._guardedVirtualWindowRafId);
    this._lifecycleRafs.delete(this._guardedVirtualWindowRafId);
    this._guardedVirtualWindowRafId = null;
  }

  private _applyGuardedScrollResult(result: VirtualizerScrollResult | null): boolean {
    if (!result || !this._guardedVirtualizer) return false;

    this._guardedVirtualScrollTop = result.scrollTop;
    this._optionsContainer.scrollTop = result.scrollTop;
    const update = this._guardedVirtualizer.updateWindow(
      this._guardedVirtualScrollTop,
      this._guardedVirtualViewportHeight,
    );
    if (!update) return false;

    this._guardedVirtualWindow = {
      startIndex: update.window.startIndex,
      endIndex: update.window.endIndex + 1,
    };
    this._guardedVirtualOverscan = 0;
    return true;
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
    this._acknowledgedSearchMode = config.dataLoading?.searchMode ?? 'local';
    this._dataRequestCoordinator = new DataRequestCoordinator({
      config,
      initialQuery: this._state.searchQuery,
      initialItems: this._state.loadedItems,
      hasMore: options.hasMore,
    });
    this._acknowledgedReady = false;
    if (this.isConnected) this._initializeObservers();
  }

  /** Listener installation must precede this private test-only readiness gate. */
  private async _setAcknowledgedDataLoadingReadyForTest(): Promise<void> {
    if (!this._dataRequestCoordinator) throw new Error('Enable acknowledged data loading before readiness');
    if (!this.isConnected) throw new Error('Acknowledged readiness requires a connected test element');
    if (this._acknowledgedReady) return;

    if (this._acknowledgedProjectionPending) {
      const interruptedProjection = this._acknowledgedProjectionTask;
      if (interruptedProjection) await interruptedProjection;
      if (this._acknowledgedProjectionPending) {
        await this._retryAcknowledgedProjectionForTest();
      }
      if (this._acknowledgedProjectionPending) {
        throw new Error('Acknowledged readiness cannot open while snapshot projection is pending');
      }
    }

    if (this._acknowledgedPendingSearchQuery !== null) {
      this._state.searchQuery = this._acknowledgedPendingSearchQuery;
      this._input.value = this._acknowledgedPendingSearchQuery;
      this._acknowledgedPendingSearchQuery = null;
    }

    this._acknowledgedReady = true;
    this._initializeObservers();
    const actions = this._dataRequestCoordinator.connect(this._state.searchQuery);
    this._dispatchAcknowledgedActions(actions);
    if (actions.length === 0) this._renderOptions();
    const readyRenderCycleId = this._renderCycleId;
    const readyRenderCompleted = await this._waitForRenderCycle(readyRenderCycleId);
    if (!readyRenderCompleted) {
      this._acknowledgedReady = false;
      throw new Error('Acknowledged readiness render was superseded before completion');
    }
  }

  private _dispatchAcknowledgedActions(actions: readonly DataCoordinatorAction[]): void {
    for (const action of actions) {
      if (action.type === 'cancel') {
        this._cancelBusyPresentation();
        const snapshot = this._dataRequestCoordinator?.getSnapshot();
        if (snapshot) {
          this._state.isBusy = snapshot.busy || this._acknowledgedProjectionPending;
          this._state.isSearching = snapshot.activeRequest?.kind === 'search';
          this._syncListboxAccessibility();
        }
        this._dispatchAcknowledgedEvent('dataRequestCancel', action.notification);
        try {
          this._dataRequestCancelCallback?.(action.notification);
        } catch (error) {
          this._handleError(error as Error);
        }
        continue;
      }

      const request = action.request;
      const coordinator = this._dataRequestCoordinator;
      if (!coordinator || !this._acknowledgedReady) continue;

      if (request.kind === 'loadMore') {
        this._state.lastScrollPosition = this._optionsContainer.scrollTop;
        this._acknowledgedProjectionScrollTop = this._state.lastScrollPosition;
        this._state.preserveScrollPosition = true;
        this._state.isSearching = false;
      } else {
        this._acknowledgedProjectionScrollTop = 0;
        this._state.preserveScrollPosition = false;
        this._state.isSearching = true;
      }
      this._beginBusyPresentation();
      this._state.isBusy = true;
      this._acknowledgedLastRequest = request;
      this._syncListboxAccessibility();
      this._renderOptions();
      if (request.kind === 'loadMore') {
        this._optionsContainer.scrollTop = this._state.lastScrollPosition;
      }

      if (!coordinator.markNotificationsDispatched(request.requestId)) continue;

      if (request.kind === 'search') {
        const detail = { query: request.query, results: [], count: 0, request };
        this._dispatchAcknowledgedEvent('search', detail);
        try {
          const callback = this._config.callbacks.onSearch as unknown as
            ((query: string, context: DataRequest) => void) | undefined;
          callback?.(request.query, request);
        } catch (error) {
          this._handleError(error as Error);
        }
      } else {
        const page = request.position.mode === 'page'
          ? request.position.page
          : request.position.ordinal;
        const detail = { page, items: [], request };
        this._dispatchAcknowledgedEvent('loadMore', detail);
        try {
          const callback = this._config.callbacks.onLoadMore as unknown as
            ((page: number, context: DataRequest) => void) | undefined;
          callback?.(page, request);
        } catch (error) {
          this._handleError(error as Error);
        }
      }
    }
  }

  private _dispatchAcknowledgedEvent(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    this._track('event', name, detail);
  }

  /** Test-only completion seam; accepted snapshots are projected from coordinator state. */
  private async _completeDataRequestForTest(completion: unknown): Promise<string> {
    const result = this.completeDataRequest(completion as DataRequestCompletion);
    if (result !== 'accepted') return result;
    await this._acknowledgedProjectionTask;
    return result;
  }

  private _failNextAcknowledgedProjectionForTest(stage: 'before-publish' | 'after-publish' = 'before-publish'): void {
    this._acknowledgedProjectionFailureStageForTest = stage;
  }

  /** Retries only from the canonical accepted coordinator snapshot, never a host payload. */
  private _retryAcknowledgedProjectionForTest(): Promise<void> {
    return this._retryAcknowledgedProjection();
  }

  private _retryAcknowledgedProjection(): Promise<void> {
    if (!this._dataRequestCoordinator || !this._acknowledgedProjectionPending) return Promise.resolve();
    return this._projectAcknowledgedSnapshot(
      this._dataRequestCoordinator.getSnapshot(),
      this._acknowledgedProjectionRequest ?? this._acknowledgedLastRequest,
      this._acknowledgedProjectionCommitsPosition,
    );
  }

  private _acknowledgedSnapshotDiffersFromLoadedItems(snapshot: DataCoordinatorSnapshot): boolean {
    const loadedItems = this._state.loadedItems;
    return loadedItems.length !== snapshot.items.length
      || loadedItems.some((item, index) => item !== snapshot.items[index]);
  }

  private _reconcileAcknowledgedSnapshot(snapshot: DataCoordinatorSnapshot): void {
    if (!this._acknowledgedSnapshotDiffersFromLoadedItems(snapshot)) return;
    const activeProjection = this._acknowledgedProjectionTask;
    if (this._acknowledgedProjectionRunning && activeProjection) {
      // Deferred config is reconciled from inside the current projection's
      // settlement callback. Wait until that task releases its running guard,
      // then project the coordinator's latest accepted snapshot.
      void activeProjection.then(() => {
        if (!this.isConnected) return;
        const latestSnapshot = this._dataRequestCoordinator?.getSnapshot() ?? snapshot;
        if (this._acknowledgedSnapshotDiffersFromLoadedItems(latestSnapshot)) {
          void this._projectAcknowledgedSnapshot(latestSnapshot, null, false);
        } else {
          this._dispatchPendingAcknowledgedSearchIntent();
        }
      });
      return;
    }
    void this._projectAcknowledgedSnapshot(snapshot, null, false);
  }

  private _projectAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
  ): Promise<void> {
    if (this._acknowledgedProjectionRunning) {
      return this._acknowledgedProjectionTask ?? Promise.resolve();
    }

    this._acknowledgedProjectionRequest = request ?? this._acknowledgedProjectionRequest;
    this._acknowledgedProjectionAttempt += 1;
    this._acknowledgedProjectionPending = true;
    const items = Array.from(snapshot.items);
    let stagedRegistry: ItemRegistry<unknown, SelectKey>;
    let groupedItems: GroupedItem[];
    try {
      stagedRegistry = createItemRegistry(items, this._itemAdapter, {
        duplicateKeyPolicy: this._getDuplicateKeyPolicy(),
      });
      groupedItems = this._groupItemsByProperty(items);
      if (this._acknowledgedProjectionFailureStageForTest === 'before-publish') {
        this._acknowledgedProjectionFailureStageForTest = null;
        throw new Error('Injected acknowledged projection failure before publication');
      }
    } catch (error) {
      this._syncListboxAccessibility();
      this._recordAcknowledgedProjectionFailure(snapshot, request, error);
      return Promise.resolve();
    }

    this._acknowledgedProjectionRunning = true;
    const task = this._applyAcknowledgedSnapshot(snapshot, request, commitPosition, items, stagedRegistry, groupedItems);
    const trackedTask = task.finally(() => {
      if (this._acknowledgedProjectionTask === trackedTask) {
        this._acknowledgedProjectionRunning = false;
        this._acknowledgedProjectionTask = null;
      }
    });
    this._acknowledgedProjectionTask = trackedTask;
    return trackedTask;
  }

  private async _applyAcknowledgedSnapshot(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    commitPosition: boolean,
    items: unknown[],
    stagedRegistry: ItemRegistry<unknown, SelectKey>,
    groupedItems: GroupedItem[],
  ): Promise<void> {
    let published = false;
    try {
      this._rebuildItemRegistry(items, stagedRegistry);
      this._state.groupedItems = groupedItems;
      if (commitPosition && request) {
        this._state.currentPage = snapshot.lastCommittedPage
          ?? (request.position.mode === 'page' ? request.position.page : request.position.ordinal);
      }
      this._state.isSearching = false;
      this._state.isBusy = true;
      this._state.lastScrollPosition = this._acknowledgedProjectionScrollTop;
      this._state.preserveScrollPosition = request?.kind === 'loadMore';
      published = true;

      if (this._acknowledgedProjectionFailureStageForTest === 'after-publish') {
        this._acknowledgedProjectionFailureStageForTest = null;
        throw new Error('Injected acknowledged projection failure after publication');
      }

      if (
        !this._state.searchQuery
        && this._acknowledgedPendingSearchQuery === null
        && !this._isActivelyEditingSearchInput()
        && !(
          this._dataLoadingConfig.protocol === 'acknowledged'
          && (this._dataLoadingConfig.searchMode === 'remote' || this._dataLoadingConfig.searchMode === 'hybrid')
          && this._dataLoadingConfig.minSearchCharacters > 0
        )
      ) {
        this._updateInputDisplay();
      }
      this._syncListboxAccessibility();
      this._renderOptions();
      const renderCycleId = this._renderCycleId;
      const completed = await this._waitForRenderCycle(renderCycleId);
      if (!completed) throw new Error('Acknowledged snapshot render was superseded before completion');

      this._state.isBusy = snapshot.busy;
      if (!snapshot.busy) {
        this._syncBusyPresentation();
        const shouldReconcileEmptyState =
          snapshot.status === 'exhausted'
          && this._renderPlan.filteredKeys.length === 0;

        if (shouldReconcileEmptyState) {
          // The first projection rendered while logically busy, so the empty
          // state was intentionally suppressed. Reconcile only this terminal
          // empty case after settlement; keep any minimum-duration busy
          // presentation and its timer intact.
          this._renderOptions();
          const emptyStateRenderCycleId = this._renderCycleId;
          const emptyStateRenderCompleted = await this._waitForRenderCycle(emptyStateRenderCycleId);
          if (!emptyStateRenderCompleted) {
            throw new Error('Acknowledged empty-state render was superseded before completion');
          }
        } else {
          if (!this._busyPresentationVisible) {
            this._optionsContainer.querySelector('.busy-bucket')?.remove();
          }
          if (this._shouldRenderLoadMoreTrigger()) this._addLoadMoreTrigger();
        }
      }
      this._optionsContainer.scrollTop = this._acknowledgedProjectionScrollTop;
      this._syncListboxAccessibility();
      this._syncRenderedOptionAccessibility();
      this._syncLegacyActiveAria();
      this._state.preserveScrollPosition = false;
      this._acknowledgedProjectionPending = false;
      this._acknowledgedProjectionDiagnostic = null;
      this._acknowledgedProjectionSettling = true;
      try {
        this._dispatchDataProjectionNotification({
          requestId: this._acknowledgedProjectionRequest?.requestId ?? request?.requestId ?? 'unknown',
          queryGeneration: this._acknowledgedProjectionRequest?.queryGeneration ?? snapshot.queryGeneration,
          attempt: this._acknowledgedProjectionAttempt,
          status: 'complete',
        });
      } finally {
        this._acknowledgedProjectionSettling = false;
      }
      if (this._clearAcknowledgedCoordinatorAfterProjection) {
        this._dataRequestCoordinator = null;
        this._acknowledgedSearchMode = null;
        this._clearAcknowledgedCoordinatorAfterProjection = false;
        this._acknowledgedProjectionRequest = null;
      } else {
        this._acknowledgedProjectionRequest = null;
      }
      this._finishAcknowledgedProjectionSettlement();
    } catch (error) {
      if (published) {
        if (this.isConnected) this._state.isBusy = true;
        this._state.isSearching = false;
        this._syncListboxAccessibility();
      }
      this._acknowledgedProjectionPending = true;
      this._recordAcknowledgedProjectionFailure(snapshot, request, error);
    }
  }

  private _recordAcknowledgedProjectionFailure(
    snapshot: DataCoordinatorSnapshot,
    request: DataRequest | null,
    error: unknown,
  ): void {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostic = {
      requestId: this._acknowledgedProjectionRequest?.requestId ?? request?.requestId ?? 'unknown',
      queryGeneration: this._acknowledgedProjectionRequest?.queryGeneration ?? snapshot.queryGeneration,
      message,
    };
    this._acknowledgedProjectionDiagnostic = diagnostic;
    this._emit('diagnostic', {
      timestamp: Date.now(),
      source: 'event',
      name: 'acknowledgedProjectionFailed',
      detail: diagnostic,
    });
    if (diagnostic.requestId !== 'unknown') {
      this._dispatchDataProjectionNotification({
        requestId: diagnostic.requestId,
        queryGeneration: diagnostic.queryGeneration,
        attempt: this._acknowledgedProjectionAttempt,
        status: 'failed',
        error: { message },
      });
    }
  }

  private _dispatchDataProjectionNotification(detail: DataProjectionEventDetail): void {
    this._dispatchAcknowledgedEvent('dataProjection', detail);
    try {
      this._dataProjectionCallback?.(detail);
    } catch (error) {
      this._handleError(error as Error);
    }
  }

  private _dispatchPendingAcknowledgedSearchIntent(): void {
    const query = this._acknowledgedPendingSearchQuery;
    if (query === null || !this._acknowledgedReady || !this.isConnected) return;

    this._acknowledgedPendingSearchQuery = null;
    this._handleSearch(query);
  }

  /** Apply config/query changes coalesced while an accepted snapshot projected. */
  private _finishAcknowledgedProjectionSettlement(): void {
    const coordinator = this._dataRequestCoordinator;
    const query = this._acknowledgedPendingSearchQuery;

    if (this._dataLoadingConfig.protocol !== 'acknowledged' || !coordinator) {
      this._acknowledgedConfigUpdatePending = false;
      this._acknowledgedDeferredModeChange = false;
      if (this._dataLoadingConfig.protocol === 'legacy' && query !== null && this.isConnected) {
        this._acknowledgedPendingSearchQuery = null;
        this._handleSearch(query);
      } else {
        this._dispatchPendingAcknowledgedSearchIntent();
      }
      return;
    }

    if (!this.isConnected || !this._acknowledgedReady) return;

    if (this._acknowledgedConfigUpdatePending) {
      const requiresSingleLatestQueryRequest = this._acknowledgedDeferredModeChange && query !== null;
      if (requiresSingleLatestQueryRequest) {
        // Apply the mode transition while disconnected, set the latest query,
        // then reconnect once. This prevents an intermediate request for the
        // pre-projection query from escaping before the coalesced latest one.
        this._dispatchAcknowledgedActions(coordinator.disconnect());
      }

      const update = coordinator.updateConfig(this._createCoordinatorConfig());
      if (update.status !== 'accepted') {
        this._acknowledgedReady = false;
        return;
      }
      this._acknowledgedConfigUpdatePending = false;
      this._acknowledgedDeferredModeChange = false;

      if (requiresSingleLatestQueryRequest && query !== null) {
        this._acknowledgedPendingSearchQuery = null;
        this._state.searchQuery = query;
        this._input.value = query;
        this._dispatchAcknowledgedActions(coordinator.setQuery(query));
        this._dispatchAcknowledgedActions(coordinator.connect(query));
        this._syncListboxAccessibility();
        this._handleSearch(query);
        return;
      }

      this._dispatchAcknowledgedActions(update.actions);
      const state = coordinator.getSnapshot();
      this._state.isBusy = state.busy;
      this._state.isSearching = state.activeRequest?.kind === 'search';
      this._syncListboxAccessibility();
      if (
        update.actions.every((action) => action.type !== 'request')
        && this._acknowledgedSnapshotDiffersFromLoadedItems(state)
      ) {
        this._reconcileAcknowledgedSnapshot(state);
        return;
      }
    }

    this._dispatchPendingAcknowledgedSearchIntent();
  }

  private _updateGuardedVirtualWindow(scrollTop: number, viewportHeight: number): boolean {
    this._guardedVirtualizationRequested = true;
    const virtualizer = this._ensureGuardedVirtualizer(this._renderPlan.filteredKeys);
    this._guardedVirtualScrollTop = scrollTop;
    this._guardedVirtualViewportHeight = viewportHeight;
    const update = virtualizer.updateWindow(scrollTop, viewportHeight);
    if (!update) return false;

    this._guardedVirtualOverscan = 0;
    this._applyGuardedWindowUpdate(update, this._guardedVirtualOverscan);
    this._optionsContainer.scrollTop = update.scrollTop;
    return true;
  }

  private _destroyGuardedVirtualizer(preserveRequestedMode = false): void {
    this._cancelGuardedVirtualWindowUpdate();
    this._guardedMeasurementGeneration += 1;
    if (this._guardedScrollListenerAttached) {
      this._optionsContainer.removeEventListener('scroll', this._onGuardedVirtualScroll);
      this._guardedScrollListenerAttached = false;
    }
    this._guardedVirtualizer?.destroy();
    this._guardedVirtualizer = null;
    this._teardownGuardedOptionResizeObserver();
    if (!preserveRequestedMode) this._guardedVirtualizationRequested = false;
    this._guardedVirtualizerKeys = [];
    this._guardedVirtualWindow = null;
    this._guardedVirtualScrollTop = 0;
    this._guardedVirtualViewportHeight = 0;
    this._guardedVirtualOverscan = 0;
  }

  private _invalidateGuardedMeasurements(): void {
    if (this._guardedVirtualizer) this._destroyGuardedVirtualizer(true);
  }

  private _createGuardedOptionResizeObserver(generation: number): void {
    if (typeof ResizeObserver === 'undefined') return;
    this._guardedOptionResizeObserver = new ResizeObserver((entries) => {
      if (
        generation !== this._guardedMeasurementGeneration
        || !this._guardedVirtualizer
        || !this._guardedVirtualizationRequested
        || !this.isConnected
      ) return;

      const virtualizer = this._guardedVirtualizer;
      const scrollTop = this._optionsContainer.scrollTop;
      const viewportHeight = this._resolveGuardedViewportHeight();
      const anchor = this._captureGuardedScrollAnchor(virtualizer, scrollTop, viewportHeight);
      let changed = false;

      for (const entry of entries) {
        const option = entry.target;
        if (!(option instanceof HTMLElement) || !this._guardedObservedOptions.has(option)) continue;
        if (!option.isConnected || !this._optionsContainer.contains(option)) continue;
        const meta = this._guardedOptionMeasurements.get(option);
        if (!meta || meta.generation !== generation) continue;
        const dataIndex = Number(option.getAttribute('data-index'));
        if (!Number.isInteger(dataIndex) || !Object.is(this._itemRegistry.indexToKey.get(dataIndex), meta.key)) continue;
        const currentIndex = this._renderPlan.filteredIndexByKey.get(meta.key);
        if (currentIndex === undefined || currentIndex !== meta.index) continue;

        const reportedHeight = entry.borderBoxSize?.[0]?.blockSize;
        const height = typeof reportedHeight === 'number' ? reportedHeight : entry.contentRect.height;
        if (!Number.isFinite(height) || height <= 0) continue;
        changed = virtualizer.measureItem(meta.index, height) || changed;
      }

      if (!changed) return;
      if (anchor) {
        const currentAnchorIndex = this._renderPlan.filteredIndexByKey.get(anchor.key);
        if (currentAnchorIndex !== undefined) {
          const anchoredScrollTop = Math.max(0, virtualizer.cumulativeOffset(currentAnchorIndex) + anchor.offset);
          this._guardedVirtualScrollTop = anchoredScrollTop;
          this._optionsContainer.scrollTop = anchoredScrollTop;
        }
      }
      const update = virtualizer.updateWindow(this._optionsContainer.scrollTop, viewportHeight);
      if (update) this._applyGuardedWindowUpdate(update, this._guardedVirtualOverscan);
      this._renderOptions();
    });
  }

  private _captureGuardedScrollAnchor(
    virtualizer: Virtualizer,
    scrollTop: number,
    viewportHeight: number,
  ): { key: SelectKey; offset: number } | null {
    const viewportTop = this._optionsContainer.getBoundingClientRect().top + this._optionsContainer.clientTop;
    const viewportBottom = viewportTop + viewportHeight;
    const visible = Array.from(this._guardedObservedOptions)
      .map((option) => ({ option, rect: option.getBoundingClientRect() }))
      .filter(({ rect }) => rect.height > 0 && rect.bottom > viewportTop && rect.top < viewportBottom)
      .sort((left, right) => left.rect.top - right.rect.top)[0];
    const visibleMeta = visible ? this._guardedOptionMeasurements.get(visible.option) : undefined;
    if (visibleMeta && visibleMeta.generation === this._guardedMeasurementGeneration) {
      return {
        key: visibleMeta.key,
        offset: scrollTop - virtualizer.cumulativeOffset(visibleMeta.index),
      };
    }

    if (this._renderPlan.filteredKeys.length === 0) return null;
    const index = virtualizer.computeWindow(scrollTop, 0).startIndex;
    const key = this._renderPlan.filteredKeys[index];
    return key === undefined ? null : {
      key,
      offset: scrollTop - virtualizer.cumulativeOffset(index),
    };
  }

  private _syncGuardedOptionResizeTargets(): void {
    const virtualizer = this._guardedVirtualizer;
    if (!virtualizer || !this._guardedVirtualizationRequested || !this.isConnected) return;

    const candidates: Array<{ option: HTMLElement; key: SelectKey; index: number }> = [];
    for (const child of Array.from(this._optionsContainer.children)) {
      if (!(child instanceof HTMLElement) || !child.hasAttribute('data-index')) continue;
      const dataIndex = Number(child.getAttribute('data-index'));
      if (!Number.isInteger(dataIndex)) continue;
      const key = this._itemRegistry.indexToKey.get(dataIndex);
      const index = key === undefined ? undefined : this._renderPlan.filteredIndexByKey.get(key);
      if (key === undefined || index === undefined) continue;
      candidates.push({ option: child, key, index });
    }

    const reusedTarget = candidates.some(({ option }) => this._guardedObserverSeenOptions.has(option));
    if (reusedTarget && this._guardedOptionResizeObserver) {
      this._guardedMeasurementGeneration += 1;
      this._teardownGuardedOptionResizeObserver();
    }
    if (!this._guardedOptionResizeObserver) {
      this._createGuardedOptionResizeObserver(this._guardedMeasurementGeneration);
    }
    const observer = this._guardedOptionResizeObserver;
    if (!observer) return;

    const current = new Set<HTMLElement>();
    for (const { option, key, index } of candidates) {
      current.add(option);
      this._guardedOptionMeasurements.set(option, {
        key,
        index,
        generation: this._guardedMeasurementGeneration,
      });
      if (!this._guardedObservedOptions.has(option)) {
        observer.observe(option);
        this._guardedObserverSeenOptions.add(option);
      }
    }

    for (const previous of this._guardedObservedOptions) {
      if (!current.has(previous)) observer.unobserve(previous);
    }
    this._guardedObservedOptions = current;
  }

  private _teardownGuardedOptionResizeObserver(): void {
    for (const option of this._guardedObservedOptions) {
      this._guardedOptionResizeObserver?.unobserve(option);
    }
    this._guardedObservedOptions.clear();
    this._guardedObserverSeenOptions = new WeakSet();
    this._guardedOptionResizeObserver?.disconnect();
    this._guardedOptionResizeObserver = null;
    this._guardedOptionMeasurements = new WeakMap();
  }

  private _materializeGuardedVirtualKey(key: SelectKey): boolean {
    if (!this._guardedVirtualizer) return false;

    const targetIndex = this._renderPlan.filteredIndexByKey.get(key);
    if (targetIndex === undefined) return false;

    this._ensureGuardedVirtualizer(this._renderPlan.filteredKeys);
    const result = this._guardedVirtualizer.scrollToKey(
      key,
      (candidate) => this._renderPlan.filteredIndexByKey.get(candidate),
    );
    if (!this._applyGuardedScrollResult(result)) return false;
    this._renderOptions();
    return true;
  }

  private _refreshVirtualizationScope(filteredIndices: readonly number[]): void {
    this._virtualizationScope = this._deriveVirtualizationScope(filteredIndices);
  }

  private _clearBusyPresentationHideTimer(): void {
    if (this._busyPresentationHideTimer === null) return;
    window.clearTimeout(this._busyPresentationHideTimer);
    this._lifecycleTimers.delete(this._busyPresentationHideTimer);
    this._busyPresentationHideTimer = null;
  }

  private _beginBusyPresentation(): void {
    this._busyPresentationGeneration += 1;
    this._clearBusyPresentationHideTimer();
    this._busyPresentationVisible = this._config.busyBucket.enabled;
    this._busyPresentationStartedAt = Date.now();
  }

  private _syncBusyPresentation(): void {
    if (!this._config.busyBucket.enabled) {
      this._cancelBusyPresentation();
      return;
    }

    if (this._state.isBusy) {
      if (!this._busyPresentationVisible || this._busyPresentationHideTimer !== null) {
        this._beginBusyPresentation();
      }
      return;
    }

    if (!this._busyPresentationVisible || this._busyPresentationHideTimer !== null) return;

    const configuredMinimum = Number(this._config.busyBucket.minDisplayTime ?? 0);
    const minimum = Number.isFinite(configuredMinimum) ? Math.max(0, configuredMinimum) : 0;
    if (this._busyPresentationStartedAt === null) this._busyPresentationStartedAt = Date.now();
    const shownAt = this._busyPresentationStartedAt;
    const remaining = minimum - Math.max(0, Date.now() - shownAt);
    if (remaining <= 0) {
      this._busyPresentationGeneration += 1;
      this._busyPresentationVisible = false;
      this._busyPresentationStartedAt = null;
      return;
    }

    const generation = this._busyPresentationGeneration;
    this._busyPresentationHideTimer = this._setLifecycleTimeout(() => {
      if (generation !== this._busyPresentationGeneration || this._state.isBusy) return;
      this._busyPresentationHideTimer = null;
      this._busyPresentationVisible = false;
      this._busyPresentationStartedAt = null;
      this._busyBucket = undefined;
      this._clearBusyBucketContentObserver();
      this._renderOptions();
    }, remaining);
  }

  private _clearBusyBucketContentObserver(): void {
    this._busyBucketContentObserver?.disconnect();
    this._busyBucketContentObserver = undefined;
  }

  private _cancelBusyPresentation(): void {
    this._busyPresentationGeneration += 1;
    this._clearBusyPresentationHideTimer();
    this._busyPresentationVisible = false;
    this._busyPresentationStartedAt = null;
    this._clearBusyBucketContentObserver();
    this._busyBucket = undefined;
    this._optionsContainer?.querySelector('.busy-bucket')?.remove();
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
    if (this._busyPresentationStartedAt === null) this._busyPresentationStartedAt = Date.now();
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

  private _renderOptions(): void {
    this._syncBusyPresentation();
    this._clearBusyBucketContentObserver();
    this._busyBucket = undefined;
    this._ensureRegistryCurrent();
    const scrollTopBeforeRender = this._optionsContainer.scrollTop;
    this._renderCycleId += 1;
    const renderCycleId = this._renderCycleId;
    this._resolvePendingRenderCycles(false, renderCycleId);
    if (this._guardedVirtualizer) {
      this._guardedVirtualScrollTop = this._optionsContainer.scrollTop;
    }
    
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
    
    // Filter items by search query
    const query = this._acknowledgedSearchMode === 'remote'
      ? ''
      : this._state.searchQuery.toLowerCase();
    if (this._guardedMeasurementQuery !== null && this._guardedMeasurementQuery !== query) {
      this._invalidateGuardedMeasurements();
    }
    this._guardedMeasurementQuery = query;
    
    // Handle Grouped Items Rendering (when no search query)
    if (this._state.groupedItems.length > 0 && !query) {
      this._destroyGuardedVirtualizer();
      const groupedSource = this._state.groupedItems.map((group, groupIndex) => ({
        group,
        groupIndex,
        orderedKeys: group.options
          .map((item) => this._state.loadedItems.indexOf(item))
          .filter((index) => index >= 0)
          .map((index) => this._itemRegistry.indexToKey.get(index))
          .filter((key): key is SelectKey => key !== undefined),
      }));
      const groupedOrder = this._usesSelectedFirstVisualOrder()
        ? projectSelectedOptionGroups(
          groupedSource.map(({ groupIndex, orderedKeys }) => ({ groupIdentity: groupIndex, orderedKeys })),
          this._selectedOptionsSelectionAtOpen ?? this._engine.state.selectedKeys,
        )
        : groupedSource.map(({ groupIndex, orderedKeys }) => ({ groupIdentity: groupIndex, orderedKeys }));
      const groupedPresentation = groupedOrder.map(({ groupIdentity, orderedKeys }) => ({
        group: this._state.groupedItems[groupIdentity],
        groupIndex: groupIdentity,
        orderedKeys,
      }));
      const groupedIndices = groupedPresentation.flatMap(({ orderedKeys }) => orderedKeys
        .map((key) => this._itemRegistry.keyToIndex.get(key))
        .filter((index): index is number => index !== undefined));
      this._renderPlan = this._createLegacyRenderPlan(groupedIndices, groupedPresentation);
      filteredIndicesForScope = this._renderPlan.filteredIndices;
      this._registerShadowItems(filteredIndicesForScope);
      this._refreshVirtualizationScope(filteredIndicesForScope);
      this._renderPlan.groupedPresentation.forEach(({ group, groupIndex, orderedKeys }) => {
        let header: HTMLElement;
        if (this.groupHeaderRenderer) {
          header = this.groupHeaderRenderer(group, groupIndex);
          // make sure the returned element has the correct semantics so
          // people can style it. we add the class/part even if the renderer
          // returned something else to ensure backward compatibility.
          if (!(header instanceof HTMLElement)) {
            // fall back to default if API is misused
            header = document.createElement('div');
            header.textContent = String(group.label);
          }
        } else {
          header = document.createElement('div');
          header.textContent = group.label;
        }

        header.classList.add('group-header');
        if (this._config.styles.classNames?.groupHeader) {
          header.classList.add(...this._config.styles.classNames.groupHeader.split(' ').filter(Boolean));
        }
        if (!header.hasAttribute('role')) {
          header.setAttribute('role', 'presentation');
        }
        header.setAttribute('part', 'group-header');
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
      if (this._guardedVirtualizationRequested && !this._guardedVirtualizer) {
        this._ensureGuardedVirtualizer(this._renderPlan.filteredKeys);
        this._guardedVirtualViewportHeight = this._resolveGuardedViewportHeight();
        // A data reorder/filter may have invalidated the old virtualizer, but
        // the physical position is still available before the DOM is cleared.
        this._guardedVirtualScrollTop = scrollTopBeforeRender;
      }
      if (this._guardedVirtualizer) {
        const virtualizer = this._ensureGuardedVirtualizer(this._renderPlan.filteredKeys);
        const measuredViewportHeight = this._resolveGuardedViewportHeight();
        if (measuredViewportHeight > 0) {
          this._guardedVirtualViewportHeight = measuredViewportHeight;
        }
        const scrollTop = this._clampGuardedScrollPosition(
          this._renderPlan.filteredKeys.length,
          this._guardedVirtualViewportHeight,
        );
        guardedScrollTopToRestore = scrollTop;
        const update = virtualizer.updateWindow(
          scrollTop,
          this._guardedVirtualViewportHeight,
        );
        if (update) {
          this._applyGuardedWindowUpdate(update, this._guardedVirtualOverscan);
        } else {
          this._guardedVirtualWindow = null;
        }
      }
      if (this._guardedVirtualWindow) {
        this._renderPlan = this._createVirtualRenderPlan(
          this._guardedVirtualWindow.startIndex,
          this._guardedVirtualWindow.endIndex,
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
          !this._guardedVirtualizer
          && this._config.virtualize !== false
          && this._state.groupedItems.length === 0
          && filteredIndices.length > 300;

        if (shouldIncrementalRender) {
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
            if (renderCycleId !== this._renderCycleId) {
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
            this._syncRenderedOptionAccessibility();
            this._syncLegacyActiveAria();

            if (cursor < filteredIndices.length) {
              if (
                this._busyPresentationVisible
                && this._config.busyBucket.enabled
                && !this._optionsContainer.querySelector('.busy-bucket')
              ) {
                this._appendBusyBucket();
              }
              this._requestLifecycleFrame(renderChunk);
            } else {
              if (renderCycleId !== this._renderCycleId) {
                this._resolveRenderCycle(renderCycleId, false);
                return;
              }

              if (!this._state.isBusy && this._shouldRenderLoadMoreTrigger()) {
                this._addLoadMoreTrigger();
              }

              this._finalizePerfMarks();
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
      }
      this._appendGuardedBottomSpacer();
    }
    
    this._refreshMountedVirtualizationScope();
    if (this._busyPresentationVisible && this._config.busyBucket.enabled) {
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
    if (renderCycleId < this._renderCycleId) return Promise.resolve(false);
    if (renderCycleId <= this._completedRenderCycleId) return Promise.resolve(true);
    return new Promise((resolve) => {
      this._renderCycleWaiters.set(renderCycleId, resolve);
      const timeout = window.setTimeout(() => this._resolveRenderCycle(renderCycleId, false), 120_000);
      this._renderCycleWaiterTimeouts.set(renderCycleId, timeout);
    });
  }

  private _resolveRenderCycle(renderCycleId: number, completed: boolean): void {
    if (completed) this._completedRenderCycleId = Math.max(this._completedRenderCycleId, renderCycleId);
    const resolve = this._renderCycleWaiters.get(renderCycleId);
    const timeout = this._renderCycleWaiterTimeouts.get(renderCycleId);
    if (timeout !== undefined) window.clearTimeout(timeout);
    this._renderCycleWaiterTimeouts.delete(renderCycleId);
    if (!resolve) return;
    this._renderCycleWaiters.delete(renderCycleId);
    resolve(completed);
  }

  private _resolvePendingRenderCycles(completed: boolean, beforeCycleId = Number.POSITIVE_INFINITY): void {
    for (const [renderCycleId, resolve] of this._renderCycleWaiters) {
      if (renderCycleId >= beforeCycleId) continue;
      const timeout = this._renderCycleWaiterTimeouts.get(renderCycleId);
      if (timeout !== undefined) window.clearTimeout(timeout);
      this._renderCycleWaiterTimeouts.delete(renderCycleId);
      this._renderCycleWaiters.delete(renderCycleId);
      resolve(completed);
    }
  }

  private _unobserveGuardedOptionResizeTargets(): void {
    for (const option of this._guardedObservedOptions) {
      this._guardedOptionResizeObserver?.unobserve(option);
    }
    this._guardedObservedOptions.clear();
  }

  private _renderSingleOption(
    item: any,
    index: number,
    getValue: (item: any) => any,
    getLabel: (item: any) => string,
    targetContainer: Node = this._optionsContainer,
  ) {
    const isSelected = this._state.selectedIndices.has(index);
    const isDisabled = Boolean((item as any)?.disabled);
    const disabledBehavior = this._getDisabledOptionBehavior();
    const optionId = `${this._uniqueId}-option-${index}`;

    if (this._optionRenderer) {
      const rendered = this._optionRenderer(item, index, this._rendererHelpers);
      // Ensure the returned element has the correct classes and listeners
      const optionElement = this._normalizeCustomOptionElement(rendered, {
        index,
        value: getValue(item),
        label: getLabel(item),
        selected: isSelected,
        active: this._state.activeIndex === index,
        disabled: isDisabled,
        disabledBehavior,
        id: optionId,
      });
      optionElement.setAttribute('dir', this._config.direction ?? 'ltr');
      targetContainer.appendChild(optionElement);
      return;
    }

    const option = new SelectOption({
      item,
      index,
      id: optionId,
      selected: isSelected,
      disabled: isDisabled,
      disabledBehavior,
      active: this._state.activeIndex === index,
      getValue,
      getLabel,
      showRemoveButton: this._config.selection.mode === 'multi' && this._config.selection.showRemoveButton,
      removeButtonIcon: this._config.selection.removeButtonIcon,
      classMap: this.classMap,
      className: this._config.styles?.classNames?.option,
    });

    if (this._config.styles?.classNames?.option) {
      option.classList.add(...this._config.styles.classNames.option.split(' ').filter(Boolean));
    }
    option.setAttribute('dir', this._config.direction ?? 'ltr');
    if (isSelected && this._config.styles?.classNames?.selectedOption) {
      option.classList.add(...this._config.styles.classNames.selectedOption.split(' ').filter(Boolean));
    }
    if (this._state.activeIndex === index && this._config.styles?.classNames?.activeOption) {
      option.classList.add(...this._config.styles.classNames.activeOption.split(' ').filter(Boolean));
    }
    if (isDisabled && this._config.styles.classNames?.disabledOption) {
      option.classList.add(...this._config.styles.classNames.disabledOption.split(' ').filter(Boolean));
    }

    // Valid part attribute on the web component host itself
    option.setAttribute('part', 'option');

    option.dataset.index = String(index);
    option.dataset.value = String(getValue(item));
    // New standard attributes on Host
    option.dataset.smIndex = String(index);
    if (!option.hasAttribute('data-sm-selectable')) {
        option.toggleAttribute('data-sm-selectable', true);
    }
    const val = getValue(item);
    if (val != null) {
        option.dataset.smValue = String(val);
    }

    option.id = option.id || optionId;

    // Do NOT bind a native click listener here for SelectOption elements.
    // Like custom rendered options, they are fully handled by the `handleOptionEvent` delegator 
    // on `this._optionsContainer` (line 1221).
    // Adding this listener causes the double-click toggle bug since both fire on selection!
    
    option.addEventListener('optionRemove', (event: Event) => {
      const detail = (event as CustomEvent).detail as { index?: number } | undefined;
      const targetIndex = detail?.index ?? index;
      this._handleOptionRemove(targetIndex);
    });

    targetContainer.appendChild(option);

    if (option instanceof SelectOption) {
      option.ensureRendered();
    }
  }

  /** Keep custom option active classes aligned with the engine, including previous class maps. */
  private _syncCustomOptionActiveClasses(option: HTMLElement, active: boolean): void {
    const mapped = (this.classMap?.active ?? 'active sm-active').split(/\s+/).filter(Boolean);
    const styled = (this._config.styles.classNames?.activeOption ?? '').split(/\s+/).filter(Boolean);
    const current = [...new Set([...mapped, ...styled, 'smilodon-option--active'])];
    const previous = this._customOptionManagedActiveClasses.get(option) ?? [];
    option.classList.remove(...new Set([...previous, ...current, 'active', 'sm-active', 'smilodon-option--active']));
    if (active) option.classList.add(...current);
    this._customOptionManagedActiveClasses.set(option, current);

    const states = new Set((option.dataset.smState ?? '').split(/\s+/).filter(Boolean));
    if (active) states.add('active');
    else states.delete('active');
    if (states.size) option.dataset.smState = [...states].join(' ');
    else delete option.dataset.smState;
  }

  private _normalizeCustomOptionElement(element: HTMLElement | null | undefined, meta: {
    index: number;
    value: unknown;
    label: string;
    selected: boolean;
    active: boolean;
    disabled: boolean;
    disabledBehavior: {
      selectable: boolean;
      hoverable: boolean;
      focusable: boolean;
    };
    id: string;
  }): HTMLElement {
    const optionEl = element instanceof HTMLElement ? element : document.createElement('div');

    // Add part attribute for styling
    if (!optionEl.hasAttribute('part')) {
      optionEl.setAttribute('part', 'option');
    }

    // Add both semantic namespaced classes and the legacy internal classes that CSS uses
    optionEl.classList.add('smilodon-option', 'option');
    if (this._config.styles.classNames?.option) {
      optionEl.classList.add(...this._config.styles.classNames.option.split(' ').filter(Boolean));
    }
    
    // Toggle state classes using classMap if available
    const isSelected = meta.selected;
    const isActive = meta.active;
    const isDisabled = meta.disabled;
    const isDisabledSelectable = isDisabled && meta.disabledBehavior.selectable;
    const isDisabledHoverable = isDisabled && meta.disabledBehavior.hoverable;
    const isDisabledFocusable = isDisabled && meta.disabledBehavior.focusable;
    const isDisabledInteractive = isDisabled && (isDisabledSelectable || isDisabledHoverable);

    // Resolve classes from classMap or defaults
    const selectedClasses = (this.classMap?.selected ?? 'selected sm-selected').split(' ').filter(Boolean);
    const disabledClasses = (this.classMap?.disabled ?? 'disabled sm-disabled').split(' ').filter(Boolean);

    if (isSelected) {
      optionEl.classList.add(...selectedClasses);
      optionEl.classList.add('smilodon-option--selected');
      if (this._config.styles.classNames?.selectedOption) {
        optionEl.classList.add(...this._config.styles.classNames.selectedOption.split(' ').filter(Boolean));
      }
    } else {
      optionEl.classList.remove(...selectedClasses);
      optionEl.classList.remove('smilodon-option--selected');
      if (this._config.styles.classNames?.selectedOption) {
        optionEl.classList.remove(...this._config.styles.classNames.selectedOption.split(' ').filter(Boolean));
      }
    }

    this._syncCustomOptionActiveClasses(optionEl, isActive);

    if (isDisabled) {
      optionEl.classList.add(...disabledClasses);
      optionEl.classList.add('smilodon-option--disabled');
      if (this._config.styles.classNames?.disabledOption) {
        optionEl.classList.add(...this._config.styles.classNames.disabledOption.split(' ').filter(Boolean));
      }
    } else {
      optionEl.classList.remove(...disabledClasses);
      optionEl.classList.remove('smilodon-option--disabled');
      if (this._config.styles.classNames?.disabledOption) {
        optionEl.classList.remove(...this._config.styles.classNames.disabledOption.split(' ').filter(Boolean));
      }
    }

    optionEl.classList.toggle('smilodon-option--disabled-interactive', isDisabledInteractive);
    optionEl.classList.toggle('smilodon-option--disabled-hoverable', isDisabledHoverable);
    optionEl.classList.toggle('smilodon-option--disabled-focusable', isDisabledFocusable);
    optionEl.classList.toggle('smilodon-option--disabled-selectable', isDisabledSelectable);

    // Data Attributes Contract
    const state = [];
    if (isSelected) state.push('selected');
    if (isActive) state.push('active');
    if (state.length) {
      optionEl.dataset.smState = state.join(' ');
    } else {
      delete optionEl.dataset.smState;
    }

    // Legacy data attribute support
    if (!optionEl.hasAttribute('data-selectable')) {
      optionEl.setAttribute('data-selectable', '');
    }
    // New delegation attribute
    if (!optionEl.hasAttribute('data-sm-selectable')) {
        optionEl.setAttribute('data-sm-selectable', '');
    }

    optionEl.dataset.index = String(meta.index);
    optionEl.dataset.value = String(meta.value);
    // New standard attributes
    optionEl.dataset.smIndex = String(meta.index);
    if (meta.value != null) {
        optionEl.dataset.smValue = String(meta.value);
    } else {
        delete optionEl.dataset.smValue;
    }
    
    // Refresh component-generated IDs when a renderer reuses an option node,
    // while preserving an ID that the renderer supplied itself.
    const previousNormalizedId = this._customOptionNormalizedIds.get(optionEl);
    if (!optionEl.id || (previousNormalizedId !== undefined && optionEl.id === previousNormalizedId)) {
      optionEl.id = meta.id;
      this._customOptionNormalizedIds.set(optionEl, meta.id);
    } else {
      this._customOptionNormalizedIds.delete(optionEl);
    }

    if (!optionEl.hasAttribute('tabindex')) {
      optionEl.tabIndex = -1;
    }

    if (!this._customOptionBoundElements.has(optionEl)) {
      // Intentionally NOT binding native option click listeners for custom options! 
      // All option interactions are globally handled by _optionsContainer.addEventListener('click', handleOptionEvent);
      // Re-attaching here causes the double-click toggle bug if a child component fails to stopPropagation.
      
      this._customOptionBoundElements.add(optionEl);
    }

    this._normalizeCustomOptionAccessibility(optionEl, {
      label: meta.label,
      disabled: meta.disabled,
    });

    return optionEl;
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
