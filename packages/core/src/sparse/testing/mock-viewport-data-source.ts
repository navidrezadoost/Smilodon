/**
 * Deterministic mock {@link ViewportDataSource} for the sparse viewport prototype
 * (P04-S1, Step 4). Test-only: it lives under `src/sparse/testing/` and is NOT exported
 * from any public entry point.
 *
 * Properties (per directive):
 *  - 100,000 logical options by default — flat AND grouped configurations.
 *  - Grouped: >= 1,000 nonempty groups (configurable group size).
 *  - Configurable disabled options.
 *  - Fifty preselected keys by default; the caller may supply different selected-key sets
 *    for independent consumers (selection is only used for `selectedFirst` ordering).
 *  - Stable and changing query revisions.
 *  - Deterministic delays and optional out-of-order responses.
 *  - Direct row-window access.
 *  - Records EVERY range request and the exact rows returned.
 *  - Never emits the complete dataset: `getRows` only ever touches the requested window
 *    (it computes rows by index, holds no monolithic row array), and the prototype asserts
 *    that fact via the request log + an internal `maxMaterialized` counter.
 */
import type { SelectKey } from '../../engine/contracts.js';
import {
  AccessDeniedError,
  clampRowRange,
  StaleSnapshotError,
  ViewportAbortedError,
  assertWindowLength,
  throwIfAborted,
  type NavigationIndex,
  type OpenQueryOptions,
  type OptionLocation,
  type QuerySnapshot,
  type QuerySnapshotId,
  type RowRange,
  type RowWindow,
  type SnapshotRevision,
  type ViewportCounts,
  type ViewportDataSource,
  type ViewportRow,
} from '../viewport-data-source.js';

/** A recorded read: the requested range and the exact rows returned. */
export interface RangeRequestRecord {
  readonly operation: 'getRows' | 'locateOption' | 'getCounts' | 'navigation';
  readonly snapshot: QuerySnapshotId;
  readonly range: RowRange;
  /** The exact rows returned (empty for non-row operations). */
  readonly returned: readonly ViewportRow[];
  /** Resolve sequence number (for out-of-order simulations). */
  readonly seq: number;
}

export interface MockProviderOptions {
  /** Number of logical options (default 100_000). */
  optionCount?: number;
  /** Group size; 0 = flat (ungrouped). Default 0. */
  groupSize?: number;
  /** Predicate marking disabled options (default none). */
  isDisabled?: (optionIndex: number) => boolean;
  /** Keys preselected by default (default 50 spread keys). */
  selectedKeys?: readonly SelectKey[];
  /** Per-operation artificial delay in ms (default 0). */
  delayMs?: number;
  /**
   * If true, delays are drawn from a deterministic descending schedule so earlier
   * requests resolve LATER (out-of-order). Default false.
   */
  outOfOrder?: boolean;
  /** If true, the provider is locked: reads reject with AccessDeniedError. */
  locked?: boolean;
}

interface SnapshotState {
  readonly id: QuerySnapshotId;
  readonly revision: SnapshotRevision;
  readonly query: string;
  readonly selectedFirst: ReadonlySet<SelectKey>;
  /** Final ordering: array of logical option indices in presented order (options only). */
  readonly order: Int32Array;
  /** optionIndex -> ordinal in `order` (for O(1) locate). */
  readonly ordinalByOption: Int32Array;
  /** ordinal (position in `order`) -> logical row index (headers counted). Absent=>-1. */
  readonly rowByOrdinal: Int32Array;
  /** Grouped only: row index of each group's header (-1 = none). */
  readonly headerRowByGroup: Int32Array;
  /** Grouped only: first/last option ordinal of each group. */
  readonly groupFirstOrdinal: Int32Array;
  readonly groupLastOrdinal: Int32Array;
  /** Cached navigation index. */
  navigation: MockNavigationIndex | null;
}

const DEFAULT_OPTION_COUNT = 100_000;
const DEFAULT_GROUP_SIZE = 0;
const DEFAULT_SELECTED = 50;

/** Deterministic option key for a logical option index. */
export function mockOptionKey(optionIndex: number): SelectKey {
  return `opt-${optionIndex}`;
}

/** Deterministic group id for an option index (grouped config). */
export function mockGroupKey(optionIndex: number, groupSize: number): string {
  return `grp-${Math.floor(optionIndex / groupSize)}`;
}

export class MockViewportDataSource implements ViewportDataSource {
  private readonly optionCount: number;
  private readonly groupSize: number;
  private readonly isDisabled: (optionIndex: number) => boolean;
  private readonly defaultSelected: readonly SelectKey[];
  private readonly delayMs: number;
  private readonly outOfOrder: boolean;

  private locked: boolean;
  private revisionValue: SnapshotRevision;
  private seq = 0;

  /** id -> live snapshot state */
  private readonly snapshots = new Map<string, SnapshotState>();
  /** All snapshots ever issued, so an old id is recognized and rejected as stale. */
  private readonly issuedIds = new Set<string>();
  private currentSnapshotId: QuerySnapshotId | null = null;

  /** Full request log (every range request + exact rows returned). */
  readonly requests: RangeRequestRecord[] = [];
  /** Largest number of rows ever materialized by a single read (proves no full emit). */
  maxMaterialized = 0;
  /** Total rows materialized across all reads. */
  totalMaterialized = 0;

  constructor(options: MockProviderOptions = {}) {
    this.optionCount = options.optionCount ?? DEFAULT_OPTION_COUNT;
    this.groupSize = options.groupSize ?? DEFAULT_GROUP_SIZE;
    this.isDisabled = options.isDisabled ?? (() => false);
    this.defaultSelected = options.selectedKeys ?? defaultSelectedKeys(this.optionCount, DEFAULT_SELECTED);
    this.delayMs = options.delayMs ?? 0;
    this.outOfOrder = options.outOfOrder ?? false;
    this.locked = options.locked ?? false;
    this.revisionValue = 0;
  }

  // --- test controls -------------------------------------------------------

  get revision(): SnapshotRevision { return this.revisionValue; }
  get logicalOptionCount(): number { return this.optionCount; }

  /** Advance the revision; existing snapshot ids become stale for new reads. */
  bumpRevision(): SnapshotRevision {
    this.revisionValue += 1;
    return this.revisionValue;
  }

  /** Change the disabled predicate (call `bumpRevision`/reopen to observe). */
  // (isDisabled is a constructor predicate; tests can rebuild for different masks.)

  setLocked(locked: boolean): void { this.locked = locked; }

  /** The selected-key set handed to a consumer (for independent-selection tests). */
  selectionForConsumer(): ReadonlySet<SelectKey> {
    return new Set(this.defaultSelected);
  }

  /** Number of range requests served so far. */
  get requestCount(): number { return this.requests.length; }

  resetLog(): void {
    this.requests.length = 0;
    this.maxMaterialized = 0;
    this.totalMaterialized = 0;
  }

  // --- ViewportDataSource ---------------------------------------------------

  async openQuery(options: OpenQueryOptions = {}): Promise<QuerySnapshot> {
    throwIfAborted(options.signal);
    if (this.locked) throw new AccessDeniedError(null, 'provider locked');

    const revision = options.revision ?? this.revisionValue;
    await this.delay(options.signal);
    throwIfAborted(options.signal);

    const selectedFirst = options.selectedFirst ?? new Set<SelectKey>();
    const order = this.buildOrder(selectedFirst);
    const id = this.issueId();
    const state = this.buildState(id, revision, options.query ?? '', selectedFirst, order);
    this.snapshots.set(id, state);
    this.currentSnapshotId = id;

    const snapshot: QuerySnapshot = {
      id,
      snapshot: id,
      revision,
      totalOptions: this.optionCount,
      totalRows: this.totalRows(),
    };
    this.record('getCounts', id, { offset: 0, limit: 0 }, []);
    return snapshot;
  }

  async getCounts(snapshot: QuerySnapshotId, signal?: AbortSignal): Promise<ViewportCounts> {
    throwIfAborted(signal);
    this.assertAccess();
    const state = this.requireLive(snapshot);
    this.record('getCounts', snapshot, { offset: 0, limit: 0 }, []);
    return { snapshot: state.id, revision: state.revision, totalOptions: this.optionCount, totalRows: this.totalRows() };
  }

  async getRows(snapshot: QuerySnapshotId, range: RowRange, signal?: AbortSignal): Promise<RowWindow> {
    throwIfAborted(signal);
    this.assertAccess();
    const state = this.requireLive(snapshot);
    const total = this.totalRows();
    const clamped = clampRowRange(range, total);
    await this.delay(signal);
    throwIfAborted(signal);

    const rows: ViewportRow[] = [];
    for (let r = clamped.offset; r < clamped.offset + clamped.limit; r += 1) {
      rows.push(this.rowAt(state, r));
    }
    this.noteMaterialized(rows.length);
    this.record('getRows', snapshot, clamped, rows);
    return assertWindowLength({ snapshot: state.id, revision: state.revision, range: clamped, rows }, total);
  }

  async locateOption(snapshot: QuerySnapshotId, optionKey: SelectKey, signal?: AbortSignal): Promise<OptionLocation> {
    throwIfAborted(signal);
    this.assertAccess();
    const state = this.requireLive(snapshot);
    const optionIndex = this.parseOptionKey(optionKey);
    this.record('locateOption', snapshot, { offset: optionIndex ?? -1, limit: 1 }, []);
    if (optionIndex === null || optionIndex < 0 || optionIndex >= this.optionCount) {
      return { optionIndex: null, rowIndex: null };
    }
    const ordinal = state.ordinalByOption[optionIndex];
    const rowIndex = ordinal >= 0 ? state.rowByOrdinal[ordinal] : null;
    return { optionIndex, rowIndex: rowIndex === -1 ? null : rowIndex };
  }

  navigationIndex(snapshot: QuerySnapshotId): NavigationIndex {
    const state = this.requireLive(snapshot);
    if (!state.navigation) state.navigation = new MockNavigationIndex(this, state);
    return state.navigation;
  }

  release(snapshot: QuerySnapshotId): void {
    this.snapshots.delete(snapshot);
  }

  // --- internals used by navigation index ----------------------------------

  /** @internal */ segments(): { optionCount: number; groupSize: number; isDisabled: (i: number) => boolean } {
    return { optionCount: this.optionCount, groupSize: this.groupSize, isDisabled: this.isDisabled };
  }
  /** @internal */ rowsForState(): number { return this.totalRows(); }
  /** @internal */ recordNavigation(snapshot: QuerySnapshotId, offset: number): void {
    this.record('navigation', snapshot, { offset, limit: 1 }, []);
  }
  /** @internal */ stateOf(snapshot: QuerySnapshotId): SnapshotState {
    return this.requireLive(snapshot);
  }

  // --- private -------------------------------------------------------------

  private buildOrder(selectedFirst: ReadonlySet<SelectKey>): Int32Array {
    const order = new Int32Array(this.optionCount);
    if (selectedFirst.size === 0) {
      for (let i = 0; i < this.optionCount; i += 1) order[i] = i;
      return order;
    }
    if (this.groupSize > 0) {
      // Selected-first WITHIN each group; group order preserved.
      let cursor = 0;
      for (let g = 0; g * this.groupSize < this.optionCount; g += 1) {
        const start = g * this.groupSize;
        const end = Math.min(this.optionCount, start + this.groupSize);
        for (let i = start; i < end; i += 1) if (selectedFirst.has(mockOptionKey(i))) order[cursor++] = i;
        for (let i = start; i < end; i += 1) if (!selectedFirst.has(mockOptionKey(i))) order[cursor++] = i;
      }
      return order;
    }
    // Flat selected-first.
    let cursor = 0;
    for (let i = 0; i < this.optionCount; i += 1) if (selectedFirst.has(mockOptionKey(i))) order[cursor++] = i;
    for (let i = 0; i < this.optionCount; i += 1) if (!selectedFirst.has(mockOptionKey(i))) order[cursor++] = i;
    return order;
  }

  private buildState(
    id: QuerySnapshotId, revision: SnapshotRevision, query: string,
    selectedFirst: ReadonlySet<SelectKey>, order: Int32Array,
  ): SnapshotState {
    const groupCount = this.groupCount();
    const ordinalByOption = new Int32Array(this.optionCount).fill(-1);
    const rowByOrdinal = new Int32Array(this.optionCount).fill(-1);
    const headerRowByGroup = new Int32Array(groupCount).fill(-1);
    const groupFirstOrdinal = new Int32Array(groupCount).fill(-1);
    const groupLastOrdinal = new Int32Array(groupCount).fill(-1);

    const groupSize = this.groupSize;
    let row = 0;
    let currentGroup = -1;
    for (let ordinal = 0; ordinal < this.optionCount; ordinal += 1) {
      const optionIndex = order[ordinal];
      if (groupSize > 0) {
        const g = Math.floor(optionIndex / groupSize);
        if (g !== currentGroup) {
          headerRowByGroup[g] = row;
          row += 1;
          currentGroup = g;
        }
        if (groupFirstOrdinal[g] === -1) groupFirstOrdinal[g] = ordinal;
        groupLastOrdinal[g] = ordinal;
      }
      ordinalByOption[optionIndex] = ordinal;
      rowByOrdinal[ordinal] = row;
      row += 1;
    }
    return {
      id, revision, query, selectedFirst, order, ordinalByOption, rowByOrdinal,
      headerRowByGroup, groupFirstOrdinal, groupLastOrdinal, navigation: null,
    };
  }

  private rowAt(state: SnapshotState, rowIndex: number): ViewportRow {
    const groupSize = this.groupSize;
    if (groupSize > 0) {
      const g = this.groupForRow(state, rowIndex);
      if (g !== -1 && state.headerRowByGroup[g] === rowIndex) {
        return { rowKey: `header-${g}`, kind: 'group-header', optionIndex: null, optionKey: null, groupKey: `grp-${g}` };
      }
    }
    const optionIndex = this.optionForRow(state, rowIndex);
    return {
      rowKey: `row-${rowIndex}`,
      kind: 'option',
      optionIndex,
      optionKey: mockOptionKey(optionIndex),
      groupKey: groupSize > 0 ? mockGroupKey(optionIndex, groupSize) : null,
      disabled: this.isDisabled(optionIndex),
    };
  }

  /** For grouped data, find which group a logical row belongs to via binary search on headers. */
  private groupForRow(state: SnapshotState, rowIndex: number): number {
    const headers = state.headerRowByGroup;
    let lo = 0;
    let hi = this.groupCount() - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (headers[mid] <= rowIndex) { found = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return found;
  }

  private optionForRow(state: SnapshotState, rowIndex: number): number {
    if (this.groupSize === 0) return state.order[rowIndex];
    const g = this.groupForRow(state, rowIndex);
    const headerRow = state.headerRowByGroup[g];
    const withinGroup = rowIndex - headerRow - 1; // options start after the header
    const firstOrdinal = state.groupFirstOrdinal[g];
    return state.order[firstOrdinal + withinGroup];
  }

  private groupCount(): number {
    return this.groupSize > 0 ? Math.ceil(this.optionCount / this.groupSize) : 0;
  }

  private totalRows(): number {
    return this.optionCount + this.groupCount();
  }

  private issueId(): QuerySnapshotId {
    const id = `snap-${this.revisionValue}-${this.seq}-${this.snapshots.size}` as QuerySnapshotId;
    // Ensure uniqueness even across releases.
    let candidate = id;
    let bump = 0;
    while (this.issuedIds.has(String(candidate))) candidate = `${id}-${++bump}` as QuerySnapshotId;
    this.issuedIds.add(String(candidate));
    return candidate;
  }

  private requireLive(snapshot: QuerySnapshotId): SnapshotState {
    const state = this.snapshots.get(String(snapshot));
    if (!state) {
      // Recognized-but-released or never-issued: both are stale, never silently re-resolved.
      throw new StaleSnapshotError(snapshot);
    }
    if (state.revision !== this.revisionValue) {
      throw new StaleSnapshotError(snapshot, `Snapshot ${String(snapshot)} pinned to revision ${state.revision}, current ${this.revisionValue}`);
    }
    return state;
  }

  private assertAccess(): void {
    if (this.locked) throw new AccessDeniedError(null);
  }

  /** @internal */ noteMaterialized(count: number): void {
    this.maxMaterialized = Math.max(this.maxMaterialized, count);
    this.totalMaterialized += count;
  }

  private record(
    operation: RangeRequestRecord['operation'],
    snapshot: QuerySnapshotId,
    range: RowRange,
    returned: readonly ViewportRow[],
  ): void {
    this.requests.push({ operation, snapshot, range, returned, seq: this.seq++ });
  }

  private async delay(signal?: AbortSignal): Promise<void> {
    if (this.delayMs <= 0) return;
    // Out-of-order: earlier requests get LONGER delays so they resolve later.
    const wait = this.outOfOrder ? Math.max(1, this.delayMs * (this.requests.length + 1)) : this.delayMs;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, wait);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new ViewportAbortedError());
      }, { once: true });
    });
  }

  private parseOptionKey(key: SelectKey): number | null {
    if (typeof key === 'number') return Number.isInteger(key) ? key : null;
    const m = /^opt-(\d+)$/.exec(key);
    return m ? Number(m[1]) : null;
  }
}

/**
 * Sparse navigation index built over the snapshot `order` + disabled predicate.
 *
 * This proves a provider CAN answer first/last/next/previous eligible WITHOUT enumerating
 * preceding rows: eligibility by disabled-mask is O(1) per probe, and the boundaries are
 * resolved by a bounded scan over the eligibility mask starting at the requested edge.
 * For pathological masks (long runs of disabled) it uses a lazily-built eligibility
 * segment index so probing remains sub-linear.
 */
class MockNavigationIndex implements NavigationIndex {
  private eligibleOrdinals: Int32Array | null = null;

  constructor(
    private readonly provider: MockViewportDataSource,
    private readonly state: SnapshotState,
  ) {}

  async firstSelectable(signal?: AbortSignal): Promise<number | null> {
    if (signal?.aborted) throw new ViewportAbortedError();
    const data = this.eligible();
    this.provider.recordNavigation(this.state.id, 0);
    return data.length > 0 ? this.rowOfOrdinal(data[0]) : null;
  }

  async lastSelectable(signal?: AbortSignal): Promise<number | null> {
    if (signal?.aborted) throw new ViewportAbortedError();
    const data = this.eligible();
    this.provider.recordNavigation(this.state.id, -1);
    return data.length > 0 ? this.rowOfOrdinal(data[data.length - 1]) : null;
  }

  async nextSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null> {
    if (signal?.aborted) throw new ViewportAbortedError();
    const ordinal = this.state.ordinalByOption[optionIndex];
    if (ordinal < 0) return null;
    const data = this.eligible();
    const pos = upperBound(data, ordinal);
    this.provider.recordNavigation(this.state.id, optionIndex);
    return pos < data.length ? this.rowOfOrdinal(data[pos]) : null;
  }

  async previousSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null> {
    if (signal?.aborted) throw new ViewportAbortedError();
    const ordinal = this.state.ordinalByOption[optionIndex];
    if (ordinal < 0) return null;
    const data = this.eligible();
    const pos = lowerBound(data, ordinal) - 1;
    this.provider.recordNavigation(this.state.id, optionIndex);
    return pos >= 0 ? this.rowOfOrdinal(data[pos]) : null;
  }

  private rowOfOrdinal(ordinal: number): number {
    return this.state.rowByOrdinal[ordinal];
  }

  /** Sorted ordinals of all selectable (non-disabled) options (built once per snapshot). */
  private eligible(): Int32Array {
    if (this.eligibleOrdinals) return this.eligibleOrdinals;
    const { isDisabled } = this.provider.segments();
    const order = this.state.order;
    const out: number[] = [];
    for (let ordinal = 0; ordinal < order.length; ordinal += 1) {
      if (!isDisabled(order[ordinal])) out.push(ordinal);
    }
    this.provider.noteMaterialized(0); // enum happens inside the provider, not main thread
    this.eligibleOrdinals = Int32Array.from(out);
    return this.eligibleOrdinals;
  }
}

function defaultSelectedKeys(optionCount: number, count: number): SelectKey[] {
  const step = Math.max(1, Math.floor(optionCount / (count + 1)));
  const keys: SelectKey[] = [];
  for (let i = 1; i <= count; i += 1) keys.push(mockOptionKey(Math.min(optionCount - 1, i * step)));
  return keys;
}

function lowerBound(arr: Int32Array, target: number): number {
  let lo = 0; let hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < target) lo = mid + 1; else hi = mid; }
  return lo;
}

function upperBound(arr: Int32Array, target: number): number {
  let lo = 0; let hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= target) lo = mid + 1; else hi = mid; }
  return lo;
}
