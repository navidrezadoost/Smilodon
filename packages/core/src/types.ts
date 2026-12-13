// Public types and contracts for the smilodon select component
import type { KnownLimitationId, LimitationControlMode, LimitationPolicy } from './types/limitation.js';
import type { SelectionReason } from './engine/selection-policy.js';

export type { KnownLimitationId, LimitationControlMode, LimitationPolicy } from './types/limitation.js';

export type Placement =
  | 'top' | 'bottom' | 'left' | 'right'
  | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end'
  | 'left-start' | 'left-end' | 'right-start' | 'right-end';

export type Strategy = 'fixed' | 'absolute';

export interface GroupedItem {
  label: string;
  options: unknown[];
}

/**
 * Renderer callback used by the core element to create custom group headers.
 * Similar to `OptionRenderer` but receives the entire group object.
 */
export type GroupHeaderRenderer = (group: GroupedItem, index: number) => HTMLElement;

export interface RemoteConfig {
  endpoint: string;
  pageSize?: number;
  headers?: Record<string, string>;
  transformer?: (resp: unknown) => unknown[] | Promise<unknown[]>;
  cacheTTL?: number;
}

export interface ClassMap {
  selected?: string;
  active?: string;
  disabled?: string;
  [key: string]: string | undefined;
}

// Event payloads: frozen contract for Phase 0
export interface SelectEventDetail<T = unknown> {
  item: T;
  index: number;
  value: unknown;
  label: string;
  selected: boolean;
  multi?: boolean;
}

export interface OpenEventDetail { }
export interface CloseEventDetail { }
export interface SearchEventDetail { 
  query: string;
  results?: unknown[];
  count?: number;
}
export interface PageLoadedEventDetail { page: number; count: number }
export interface ErrorEventDetail { message: string; cause?: unknown }
/**
 * Selection-change provenance (SM-201). Describes *who* produced a `change`
 * event so a host can attribute the event without inferring it from the
 * payload:
 * - `reason` — the engine's selection reason (`pointer`, `keyboard`,
 *   `programmatic`, `external-value-sync`). User interaction proposals carry
 *   `pointer`/`keyboard`; host-initiated writes (`setSelectedValues`) carry
 *   `external-value-sync`.
 * - `operationId` — present only when the change completes a specific
 *   programmatic operation that supplied one (`setSelectedValues(values,
 *   { operationId })`). A user-initiated proposal never carries one.
 *
 * Both fields are optional and additive so existing listeners reading only the
 * selection payload are unaffected.
 */
export interface ChangeEventProvenance {
  reason?: SelectionReason;
  operationId?: string;
}

export interface ChangeEventDetail extends ChangeEventProvenance {
  selectedItems: unknown[];
  selectedValues: unknown[];
  selectedIndices: number[];
}
export interface LoadMoreEventDetail { page: number; items: unknown[] }
export interface RemoveEventDetail { item: unknown; index: number }
export interface ClearEventDetail {
  clearedSelection: boolean;
  clearedSearch: boolean;
}

export type EmptyStateReason = 'no-options' | 'no-results';

export interface EmptyStateContext {
  readonly query: string;
  readonly reason: EmptyStateReason;
}

export interface EmptyStateChangeDetail {
  readonly context: EmptyStateContext | null;
}

export type LimitationPolicyMap = Partial<Record<KnownLimitationId, LimitationPolicy>>;

export interface LimitationState {
  id: KnownLimitationId;
  title: string;
  description: string;
  mode: LimitationControlMode;
  status: 'active' | 'mitigated' | 'suppressed';
  workaround?: string;
}

export interface TrackingEntry {
  timestamp: number;
  source: 'event' | 'style' | 'limitation';
  name: string;
  detail?: unknown;
}

export interface TrackingSnapshot {
  events: TrackingEntry[];
  styles: TrackingEntry[];
  limitations: TrackingEntry[];
}

export interface SelectCapabilitiesReport {
  styling: {
    classMap: boolean;
    optionRenderer: boolean;
    groupHeaderRenderer: boolean;
    emptyStateSlot: boolean;
    cssCustomProperties: boolean;
    shadowParts: boolean;
    globalStyleMirroring: boolean;
  };
  events: {
    emitted: SelectEventName[];
    diagnosticEvent: boolean;
  };
  functionality: {
    multiSelect: boolean;
    searchable: boolean;
    infiniteScroll: boolean;
    loadMore: boolean;
    clearControl: boolean;
    groupedItems: boolean;
    serverSideSelection: boolean;
    runtimeModeSwitchMitigation: boolean;
  };
  limitations: LimitationState[];
}

export interface DiagnosticEventDetail {
  timestamp: number;
  source: 'event' | 'style' | 'limitation';
  name: string;
  detail?: unknown;
}

/** Options for `setSelectedValues`. See {@link ChangeEventProvenance}. */
export interface SetSelectedValuesOptions {
  /** Tags the emitted `change` event so the caller can attribute it to this operation. */
  operationId?: string;
}

export interface SelectEventsDetailMap {
  select: SelectEventDetail;
  open: OpenEventDetail;
  close: CloseEventDetail;
  search: SearchEventDetail;
  pageLoaded: PageLoadedEventDetail;
  error: ErrorEventDetail;
  change: ChangeEventDetail;
  loadMore: LoadMoreEventDetail;
  remove: RemoveEventDetail;
  clear: ClearEventDetail;
  emptyStateChange: EmptyStateChangeDetail;
  diagnostic: DiagnosticEventDetail;
}

export type SelectEventName = keyof SelectEventsDetailMap;

export interface RendererHelpers {
  onSelect: (item: unknown, index: number) => void;
  getIndex: (node: Element | null) => number | null;
  keyboardFocus: (index: number) => void;
}

export interface NativeSelectOptions {
  placement?: Placement;
  strategy?: Strategy;
  portal?: boolean; // false => portal-less mode
  offset?: [number, number]; // [skidding, distance]
  flip?: boolean;
  shift?: boolean;
  boundary?: Element | Document; // overflow boundary
  optionRenderer?: (item: unknown, index: number, helpers: RendererHelpers) => HTMLElement;
  optionTemplate?: (item: unknown, index: number) => string;
  remote?: RemoteConfig | null;
  loadMode?: 'full' | 'lazy';
  infinite?: boolean;
  virtualize?: boolean;
  estimatedItemHeight?: number;
  bufferSize?: number;
}

// Attribute ↔ property mapping (documentation reference)
// - placement (attr) ↔ options.placement (prop)
// - strategy (attr) ↔ options.strategy (prop)
// - portal (attr) ↔ options.portal (prop)
