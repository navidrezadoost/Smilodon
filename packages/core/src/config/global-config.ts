/**
 * Global Configuration System for Select Components
 * Allows users to define default behaviors that can be overridden at component level
 */

import type { KnownLimitationId, LimitationPolicy } from '../types/limitation.js';
import { validateSelectedOptionsConfigUpdate } from './public-config.js';

export type SelectedOptionsPlacement = 'original' | 'selected-first';
export type SelectedOptionsGroupedPlacement = 'within-group';
export type ScrollToSelectedOnOpen = 'preserve' | 'reveal' | 'align';

export interface SelectedOptionsConfig {
  /** Presentation order; does not mutate the caller's source collection. */
  placement: SelectedOptionsPlacement;
  /** Selected-item presentation policy when source options are grouped. */
  groupedPlacement: SelectedOptionsGroupedPlacement;
}

type ScrollToSelectedBehavior = 'auto' | 'instant' | 'smooth';
type ScrollToSelectedBlock = 'start' | 'center' | 'end' | 'nearest';

export interface ScrollToSelectedConfig {
  /** Whether to scroll to selected item when dropdown opens/closes */
  enabled: boolean;
  /** Which selected item to scroll to in multi-select mode: 'first' | 'last' */
  multiSelectTarget: 'first' | 'last';
  /** Positioning policy when the dropdown opens. */
  onOpen: ScrollToSelectedOnOpen;
  /** Scroll behavior */
  behavior?: ScrollToSelectedBehavior;
  /** Scroll block alignment */
  block?: ScrollToSelectedBlock;
}

export interface LoadMoreConfig {
  /** Enable load more functionality */
  enabled: boolean;
  /** Number of items to load per increment */
  itemsPerLoad: number;
  /** Threshold (in pixels from bottom) to trigger auto-load */
  threshold?: number;
  /** Show loading indicator */
  showLoader?: boolean;
  /** Visible label for the manual load-more action; defaults to `Load N more`. */
  label?: string;
}

export interface BusyBucketConfig {
  /** Enable busy/loading state bucket */
  enabled: boolean;
  /** Show spinner in bucket */
  showSpinner?: boolean;
  /** Show the built-in loading message */
  showMessage?: boolean;
  /** Custom loading message */
  message?: string;
  /** Minimum visual display time (ms); does not delay request completion */
  minDisplayTime?: number;
  /** Append custom loading content or replace the built-in presentation */
  contentMode?: 'append' | 'replace';
}

export interface ExpandableConfig {
  /** Enable expandable dropdown height */
  enabled: boolean;
  /** Height when collapsed (default) */
  collapsedHeight?: string;
  /** Height when expanded */
  expandedHeight?: string;
  /** Label for the expand button */
  expandLabel?: string;
  /** Label for the collapse button */
  collapseLabel?: string;
}

export interface DropdownPlacementConfig {
  /** Preferred dropdown placement mode */
  mode: 'bottom' | 'top' | 'auto';
}

export type SelectDirection = 'ltr' | 'rtl';

export interface ClearControlConfig {
  /** Enable clear control button inside input container */
  enabled: boolean;
  /** Clear selected values when button is clicked */
  clearSelection?: boolean;
  /** Clear search query when button is clicked */
  clearSearch?: boolean;
  /** Hide clear control when there is nothing to clear */
  hideWhenEmpty?: boolean;
  /** Accessible label for clear control */
  ariaLabel?: string;
  /** Text/icon content shown inside the clear control */
  icon?: string;
}

export interface SelectionConfig {
  /** Single or multi-select mode */
  mode: 'single' | 'multi';
  /** Allow deselection in single-select mode */
  allowDeselect?: boolean;
  /** Control how visually disabled (dimmed) options behave */
  disabledOptionBehavior?: DisabledOptionBehaviorConfig;
  /** Maximum selections in multi-select (0 = unlimited) */
  maxSelections?: number;
  /** Show remove button on selected options in multi-select */
  showRemoveButton?: boolean;
  /** Show the selected-state side indicator on lightweight/custom-rendered options */
  showSelectedIndicator?: boolean;
  /** Custom icon/markup for multi-select remove buttons (chips and selected option remove buttons) */
  removeButtonIcon?: string;
  /** Close dropdown after selection in single-select */
  closeOnSelect?: boolean;
  /** Allow repeated trigger clicks to toggle the dropdown open/closed */
  toggleOnTriggerClick?: boolean;
}

export interface DisabledOptionBehaviorConfig {
  /** Allow visually disabled options to be selected */
  selectable?: boolean;
  /** Allow visually disabled options to receive hover styling */
  hoverable?: boolean;
  /** Allow visually disabled options to receive keyboard active/focus styling */
  focusable?: boolean;
  /** Close the dropdown when a disabled option is clicked while selection is blocked; defaults to false. */
  closeOnClick?: boolean;
}

export interface MultiSelectDisplayConfig {
  /** Layout mode for selected chips in multi-select mode */
  mode: 'wrap' | 'vertical' | 'horizontal';
  /** Maximum visible height of the selected-chip area */
  maxHeight?: string;
  /** Horizontal overflow behavior for the chip area */
  overflowX?: 'auto' | 'scroll' | 'hidden';
  /** Vertical overflow behavior for the chip area */
  overflowY?: 'auto' | 'scroll' | 'hidden';
  /** Enable drag-to-scroll interactions in horizontal mode */
  dragScroll?: boolean;
  /** Scroll the chip viewport to newly added selections, without moving it on removal. */
  scrollToLatestChip?: boolean;
  /** Scrolling behavior for a newly selected chip; reduced-motion users get instant movement. */
  scrollToLatestChipBehavior?: 'auto' | 'smooth';
  /**
   * #142: how the horizontal chip viewport corrects its offset when removing a
   * chip reduces the scrollable range below the current offset (the browser
   * would otherwise clamp `scrollLeft` abruptly in a single frame).
   *
   * - `'auto'`   — apply the correction immediately (no intermediate motion).
   * - `'smooth'` — move smoothly to the nearest valid offset (default).
   *
   * Only applies to horizontal multi-select with horizontal scrolling, is
   * independent of {@link scrollToLatestChip}/{@link scrollToLatestChipBehavior}
   * (which govern a *newly added* chip), and preserves the current offset when
   * it is still valid. `prefers-reduced-motion` forces the instant correction.
   */
  scrollOnChipRemovalBehavior?: 'auto' | 'smooth';
}

/**
 * Plain CSS style object for component part configuration.
 * Accepts standard CSS properties and custom properties (e.g. `--select-*`).
 */
export type StyleObject = Record<string, string | number | undefined>;

export interface StyleConfig {
  /** Container styles */
  container?: StyleObject;
  /** Dropdown styles */
  dropdown?: StyleObject;
  /** Option item styles */
  option?: StyleObject;
  /** Selected option styles */
  selectedOption?: StyleObject;
  /** Disabled option styles */
  disabledOption?: StyleObject;
  /** Hover option styles */
  hoverOption?: StyleObject;
  /** Active option styles */
  activeOption?: StyleObject;
  /** Selected indicator bar styles for lightweight/custom-rendered options */
  selectedIndicator?: StyleObject;
  /** Input field styles */
  input?: StyleObject;
  /** Multi-select badge styles */
  badge?: StyleObject;
  /** Multi-select badge hover styles */
  badgeHover?: StyleObject;
  /** Multi-select badge active styles */
  badgeActive?: StyleObject;
  /** Multi-select badge label styles */
  badgeLabel?: StyleObject;
  /** Multi-select badge remove button styles */
  badgeRemove?: StyleObject;
  /** Multi-select badge remove icon styles */
  badgeRemoveIcon?: StyleObject;
  /** Multi-select badge remove button hover styles */
  badgeRemoveHover?: StyleObject;
  /** Multi-select badge remove button active styles */
  badgeRemoveActive?: StyleObject;
  /** Group header styles */
  groupHeader?: StyleObject;
  /** Shared visual styles for busy and searching state containers */
  loader?: StyleObject;
  /** Custom CSS class names */
  classNames?: {
    container?: string;
    dropdown?: string;
    option?: string;
    selectedOption?: string;
    disabledOption?: string;
    activeOption?: string;
    input?: string;
    loader?: string;
    removeButton?: string;
    badge?: string;
    badgeLabel?: string;
    badgeRemove?: string;
    badgeRemoveIcon?: string;
    groupHeader?: string;
  };
}

export interface ServerSideConfig {
  /** Enable server-side data management */
  enabled: boolean;
  /** Initial selected value(s) from server */
  initialSelectedValues?: unknown[];
  /** Initial selected indices from server */
  initialSelectedIndices?: number[];
  /** Function to fetch pre-selected items not in current page */
  fetchSelectedItems?: (values: unknown[]) => Promise<unknown[]>;
  /** Value accessor function */
  getValueFromItem?: (item: unknown) => unknown;
  /** Label accessor function */
  getLabelFromItem?: (item: unknown) => string;
}

export interface InfiniteScrollConfig {
  /** Enable infinite scroll */
  enabled: boolean;
  /** Page size for pagination */
  pageSize: number;
  /** Initial page */
  initialPage?: number;
  /** Cache loaded pages */
  cachePages?: boolean;
  /** Maximum cached pages (LRU eviction) */
  maxCachedPages?: number;
  /** Preload adjacent pages */
  preloadAdjacent?: boolean;
  /** Scroll restoration strategy for selected items on distant pages */
  scrollRestoration?: 'auto' | 'manual' | 'disabled';
}

export interface CallbackConfig {
  /** Called when option is selected/deselected */
  onSelect?: (data: { item: unknown; index: number; value: unknown; label: string; selected: boolean }) => void;
  /** Called when dropdown opens */
  onOpen?: () => void;
  /** Called when dropdown closes */
  onClose?: () => void;
  /** Called when search query changes */
  onSearch?: (query: string) => void;
  /** Called when more items are loaded */
  onLoadMore?: (page: number) => void;
  /** Called when selection changes */
  onChange?: (selectedItems: unknown[], selectedValues: unknown[]) => void;
  /** Called when clear control is used */
  onClear?: (detail: { clearedSelection: boolean; clearedSearch: boolean }) => void;
  /** Called on error */
  onError?: (error: Error) => void;
}

export interface TrackingConfig {
  /** Master switch for runtime tracking */
  enabled: boolean;
  /** Track emitted events */
  events: boolean;
  /** Track styling-related changes */
  styling: boolean;
  /** Track limitations and policy changes */
  limitations: boolean;
  /** Emit `diagnostic` events for tracking entries */
  emitDiagnostics: boolean;
  /** Maximum retained entries per tracking channel */
  maxEntries: number;
}

export interface LimitationsConfig {
  /** Policy map for known limitations */
  policies: Partial<Record<KnownLimitationId, LimitationPolicy>>;
  /** Auto-reset selection state when mode changes single <-> multi */
  autoMitigateRuntimeModeSwitch: boolean;
}

export interface GlobalSelectConfig {
  /** Selection behavior */
  selection: SelectionConfig;
  /** Text and layout direction for the select */
  direction: SelectDirection;
  /** Dropdown placement behavior */
  dropdownPlacement: DropdownPlacementConfig;
  /** Multi-select chip display behavior */
  multiSelectDisplay: MultiSelectDisplayConfig;
  /** Scroll to selected configuration */
  scrollToSelected: ScrollToSelectedConfig;
  /** Selected-option presentation policy */
  selectedOptions: SelectedOptionsConfig;
  /** Load more configuration */
  loadMore: LoadMoreConfig;
  /** Busy bucket configuration */
  busyBucket: BusyBucketConfig;
  /** Style customization */
  styles: StyleConfig;
  /** Server-side configuration */
  serverSide: ServerSideConfig;
  /** Infinite scroll configuration */
  infiniteScroll: InfiniteScrollConfig;
  /** Expandable dropdown configuration */
  expandable: ExpandableConfig;
  /** Clear control button configuration */
  clearControl: ClearControlConfig;
  /** Callbacks */
  callbacks: CallbackConfig;
  /** Runtime tracking controls */
  tracking: TrackingConfig;
  /** Known limitations controls */
  limitations: LimitationsConfig;
  /** Enable/disable entire component */
  enabled: boolean;
  /** Enable search/filter */
  searchable?: boolean;
  /** Placeholder text */
  placeholder?: string;
  /** Message announced and shown while a search request is pending. */
  searchingMessage?: string;
  /** Legacy chunked rendering toggle for large flat EnhancedSelect lists; not viewport windowing. */
  virtualize?: boolean;
  /** Estimated row height used by the guarded EnhancedSelect viewport-windowing test path. */
  estimatedItemHeight?: number;
}

/** Partial global/per-instance update shape for nested selected-option settings. */
export type SelectConfigUpdate = Omit<Partial<GlobalSelectConfig>, 'selectedOptions' | 'scrollToSelected'> & {
  selectedOptions?: Partial<SelectedOptionsConfig>;
  scrollToSelected?: Partial<ScrollToSelectedConfig>;
};

/**
 * Default global configuration
 */
const defaultConfig: GlobalSelectConfig = {
  selection: {
    mode: 'single',
    allowDeselect: false,
    disabledOptionBehavior: {
      selectable: false,
      hoverable: false,
      focusable: false,
      closeOnClick: false,
    },
    maxSelections: 0,
    showRemoveButton: true,
    showSelectedIndicator: true,
    removeButtonIcon: '×',
    closeOnSelect: true,
    toggleOnTriggerClick: true,
  },
  direction: 'ltr',
  dropdownPlacement: {
    mode: 'bottom',
  },
  multiSelectDisplay: {
    mode: 'wrap',
    maxHeight: '160px',
    overflowX: 'hidden',
    overflowY: 'auto',
    dragScroll: true,
    scrollToLatestChip: false,
    scrollToLatestChipBehavior: 'smooth',
    scrollOnChipRemovalBehavior: 'smooth',
  },
  scrollToSelected: {
    enabled: true,
    multiSelectTarget: 'first',
    onOpen: 'reveal',
    behavior: 'smooth',
    block: 'nearest',
  },
  selectedOptions: {
    placement: 'original',
    groupedPlacement: 'within-group',
  },
  loadMore: {
    enabled: false,
    itemsPerLoad: 3,
    threshold: 100,
    showLoader: true,
  },
  busyBucket: {
    enabled: true,
    showSpinner: true,
    showMessage: true,
    message: 'Loading...',
    minDisplayTime: 200,
    contentMode: 'append',
  },
  searchingMessage: 'Searching...',
  styles: {
    classNames: {},
  },
  serverSide: {
    enabled: false,
    getValueFromItem: (item: unknown) => (item as any)?.value ?? item,
    getLabelFromItem: (item: unknown) => (item as any)?.label ?? String(item),
  },
  infiniteScroll: {
    enabled: false,
    pageSize: 20,
    initialPage: 1,
    cachePages: true,
    maxCachedPages: 10,
    preloadAdjacent: true,
    scrollRestoration: 'auto',
  },
  expandable: {
    enabled: false,
    collapsedHeight: '300px',
    expandedHeight: '500px',
    expandLabel: 'Show more',
    collapseLabel: 'Show less',
  },
  clearControl: {
    enabled: false,
    clearSelection: true,
    clearSearch: true,
    hideWhenEmpty: true,
    ariaLabel: 'Clear selection and search',
    icon: '×',
  },
  callbacks: {},
  tracking: {
    enabled: false,
    events: true,
    styling: true,
    limitations: true,
    emitDiagnostics: false,
    maxEntries: 200,
  },
  limitations: {
    policies: {},
    autoMitigateRuntimeModeSwitch: true,
  },
  enabled: true,
  searchable: false,
  placeholder: 'Select an option...',
  virtualize: true,
  estimatedItemHeight: 48,
};

/**
 * Global configuration instance
 */
class SelectConfigManager {
  private config: GlobalSelectConfig;

  constructor() {
    this.config = this.deepClone(defaultConfig);
  }

  /**
   * Get current global configuration
   */
  getConfig(): Readonly<GlobalSelectConfig> {
    return this.config;
  }

  /**
   * Update global configuration (deep merge)
   */
  updateConfig(updates: SelectConfigUpdate): void {
    const acceptedUpdates = validateSelectedOptionsConfigUpdate(updates);
    this.config = this.deepMerge(this.config, acceptedUpdates as Partial<GlobalSelectConfig>);
  }

  /**
   * Reset to default configuration
   */
  resetConfig(): void {
    this.config = this.deepClone(defaultConfig);
  }

  /**
   * Merge component-level config with global config
   * Component-level config takes precedence
   */
  mergeWithComponentConfig(componentConfig: SelectConfigUpdate): GlobalSelectConfig {
    return this.deepMerge(this.deepClone(this.config), componentConfig as Partial<GlobalSelectConfig>);
  }

  private deepClone<T>(obj: T): T {
    return JSON.parse(JSON.stringify(obj));
  }

  private deepMerge<T extends Record<string, any>>(target: T, source: Partial<T>): T {
    const result: any = { ...target };
    
    // PERF: Avoid for...in, use Object.keys for predictable iteration
    const keys = Object.keys(source);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        const sourceValue = (source as any)[key];
        const targetValue = result[key];
        
        if (sourceValue && typeof sourceValue === 'object' && !Array.isArray(sourceValue)) {
          result[key] = this.deepMerge(
            targetValue && typeof targetValue === 'object' ? targetValue : {},
            sourceValue
          );
        } else {
          result[key] = sourceValue;
        }
      }
    }
    
    return result as T;
  }
}

/**
 * Singleton instance
 */
export const selectConfig = new SelectConfigManager();

/**
 * Helper function to configure select globally
 */
export function configureSelect(config: SelectConfigUpdate): void {
  selectConfig.updateConfig(config);
}

/**
 * Helper function to reset select configuration
 */
export function resetSelectConfig(): void {
  selectConfig.resetConfig();
}
