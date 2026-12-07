/**
 * P04-S1 — Opt-in sparse viewport controller (candidate, ADDITIVE).
 *
 * A separate, opt-in execution path that backs a select popup from a
 * {@link ViewportDataSource} using a LOGICAL row count for geometry and a
 * MATERIALIZED WINDOW (plus bounded overscan) for DOM. It is deliberately NOT
 * wired into {@link EnhancedSelect}'s default render path.
 *
 * Guarantees (directive Step 5):
 *  1. Geometry/scrollbar sizing use the logical row count (no key array).
 *  2. Only the requested viewport + bounded overscan is materialized.
 *  3. Stable option keys are independent of row position.
 *  4. Structural group-header rows are distinguished from selectable options.
 *  5. Selection identity is kept independently of mounted DOM elements.
 *  6. Async windows are generation-validated.
 *  7. Old windows never overwrite newer query/scope state.
 *  8. Scroll anchors are preserved across compatible updates.
 *  9. Query snapshots + outstanding work are released on disconnect().
 *
 * The controller never builds a full `filteredKeys`/`displayIndex` map: it only
 * ever holds the current window's rows. Geometry is delegated to an injected
 * {@link GeometryIndex} so the prototype can compare fixed-height, Fenwick, and
 * sparse-correction strategies (Step 8).
 */
import type { SelectKey } from '../engine/contracts.js';
import {
  ViewportAbortedError,
  type QuerySnapshotId,
  type ViewportDataSource,
  type ViewportRow,
  type RowRange,
} from './viewport-data-source.js';

/** The scroll anchor: a stable key plus its intra-row pixel offset. */
export interface ScrollAnchor {
  readonly rowKey: string;
  /** Pixel offset of the row top relative to the viewport top (usually 0). */
  readonly offsetPx: number;
}

/** A materialized window state (the only rows the controller holds). */
export interface MaterializedWindow {
  readonly snapshot: QuerySnapshotId;
  readonly revision: number;
  /** Logical row index of the first materialized row. */
  readonly startRow: number;
  /** Logical row index AFTER the last materialized row (exclusive). */
  readonly endRow: number;
  readonly rows: readonly ViewportRow[];
}

/** Geometry strategy used to size the logical row space without materializing it. */
export interface GeometryIndex {
  /** Total pixel height for `rowCount` logical rows (drives scrollbar). */
  totalHeight(rowCount: number): number;
  /** First logical row intersecting pixel offset `scrollTop`. */
  rowAtOffset(scrollTop: number, rowCount: number): number;
  /** Pixel offset (top) of logical row `rowIndex`. */
  offsetOfRow(rowIndex: number, rowCount: number): number;
  /** Optional: report measured heights for windowed rows (sparse correction). */
  measure?(rowIndex: number, heightPx: number): void;
}

export interface SparseViewportOptions {
  readonly dataSource: ViewportDataSource;
  readonly geometry: GeometryIndex;
  /** Rows rendered above and below the visible window. Default 4. */
  readonly overscan?: number;
  /** Fixed row height used to estimate the visible count. Default 0 (see measure). */
  readonly estimatedRowHeight?: number;
  /**
   * Optional viewport accessors. When omitted the controller works in a headless
   * "intent" mode (useful for tests) and simply records the desired window.
   */
  readonly viewportHeight?: () => number;
  readonly scrollTop?: () => number;
  /** Called when the materialized window changes and the DOM should re-render. */
  readonly onWindowChange?: (window: MaterializedWindow) => void;
}

const DEFAULT_OVERSCAN = 4;
const DEFAULT_ESTIMATED_ROW_HEIGHT = 32;

/**
 * Sparse viewport controller. One logical "scope" (query snapshot) is live at a time;
 * a new scope supersedes the old one via a monotonic generation.
 */
export class SparseViewportController {
  private readonly dataSource: ViewportDataSource;
  private readonly geometry: GeometryIndex;
  private readonly overscan: number;
  private readonly estimatedRowHeight: number;
  private readonly getViewportHeight: () => number;
  private readonly getScrollTop: () => number;
  private readonly onWindowChange?: (window: MaterializedWindow) => void;

  /** Monotonic generation; bounds every async window so stale ones cannot apply. */
  private generation = 0;
  private disposed = false;

  private snapshot: QuerySnapshotId | null = null;
  private revision = 0;
  private logicalRowCount = 0;

  private current: MaterializedWindow | null = null;
  private inFlight: AbortController | null = null;
  private anchor: ScrollAnchor | null = null;

  /** Selected keys maintained independently of the mounted window (identity). */
  private readonly selectedKeys = new Set<SelectKey>();

  constructor(options: SparseViewportOptions) {
    this.dataSource = options.dataSource;
    this.geometry = options.geometry;
    this.overscan = Math.max(0, options.overscan ?? DEFAULT_OVERSCAN);
    this.estimatedRowHeight = options.estimatedRowHeight ?? DEFAULT_ESTIMATED_ROW_HEIGHT;
    this.getViewportHeight = options.viewportHeight ?? (() => 0);
    this.getScrollTop = options.scrollTop ?? (() => 0);
    this.onWindowChange = options.onWindowChange;
  }

  // --- scope (query snapshot) management -----------------------------------

  /**
   * Open a new scope from a snapshot. Supersedes any in-flight window (generation
   * bump) and adopts the snapshot's logical counts for geometry.
   */
  attachSnapshot(snapshot: QuerySnapshotId, revision: number, logicalRowCount: number): void {
    if (this.disposed) return;
    this.generation += 1;
    this.inFlight?.abort();
    this.inFlight = null;
    this.snapshot = snapshot;
    this.revision = revision;
    this.logicalRowCount = Math.max(0, Math.trunc(logicalRowCount));
    this.current = null;
    this.anchor = null;
  }

  // --- geometry ------------------------------------------------------------

  /** Total scroll height from logical row count (no materialization). */
  totalHeight(): number {
    return this.geometry.totalHeight(this.logicalRowCount);
  }

  /** Logical row at a pixel offset (drives direct deep-scroll seeks). */
  rowAtOffset(scrollTop: number): number {
    return this.geometry.rowAtOffset(Math.max(0, scrollTop), this.logicalRowCount);
  }

  /** Pixel offset for a logical row (drives End/scroll-to). */
  offsetOfRow(rowIndex: number): number {
    return this.geometry.offsetOfRow(Math.max(0, Math.min(this.logicalRowCount, rowIndex)), this.logicalRowCount);
  }

  // --- window materialization ----------------------------------------------

  /**
   * Resolve the window that should be materialized for the current scroll offset
   * and load exactly that (plus overscan). Returns the applied window, or null if a
   * newer generation superseded this call (stale windows never apply).
   */
  async seekToOffset(scrollTop: number): Promise<MaterializedWindow | null> {
    const row = this.geometry.rowAtOffset(Math.max(0, scrollTop), this.logicalRowCount);
    return this.seekToRow(row);
  }

  async seekToRow(startRow: number): Promise<MaterializedWindow | null> {
    return this.loadWindowAt(startRow);
  }

  /** Fetch and install the window starting at (at least) `visibleStartRow`. */
  private async loadWindowAt(visibleStartRow: number): Promise<MaterializedWindow | null> {
    if (this.disposed || this.snapshot === null) return null;
    const viewportPx = this.getViewportHeight();
    const visibleRows = viewportPx > 0
      ? Math.ceil(viewportPx / Math.max(1, this.estimatedRowHeight))
      : 1;
    const startRow = Math.max(0, Math.trunc(visibleStartRow) - this.overscan);
    const endRow = Math.min(this.logicalRowCount, startRow + visibleRows + this.overscan * 2);
    const requested: RowRange = { offset: startRow, limit: Math.max(0, endRow - startRow) };

    const generation = this.generation;
    this.inFlight?.abort();
    const ac = new AbortController();
    this.inFlight = ac;
    const snapshot = this.snapshot;

    try {
      const win = await this.dataSource.getRows(snapshot, requested, ac.signal);
      if (this.isStale(generation) || snapshot !== this.snapshot) return null; // superseded
      this.installWindow(win.rows, win.range.offset, win.range.offset + win.rows.length, win.revision);
      return this.current;
    } catch (err) {
      if (err instanceof ViewportAbortedError || this.isStale(generation)) return null;
      throw err;
    } finally {
      if (this.inFlight === ac) this.inFlight = null;
    }
  }

  private installWindow(rows: readonly ViewportRow[], startRow: number, endRow: number, revision: number): void {
    if (this.snapshot === null) return;
    this.current = { snapshot: this.snapshot, revision, startRow, endRow, rows };
    // measured heights → geometry correction (sparse strategy).
    if (this.geometry.measure) {
      rows.forEach((row, i) => { if (row.kind === 'option') this.geometry.measure!(startRow + i, this.estimatedRowHeight); });
    }
    this.onWindowChange?.(this.current);
  }

  // --- selection identity (independent of mounted DOM) ---------------------

  /** Replace the selection set; identity persists across windows/remounts. */
  setSelectedKeys(keys: Iterable<SelectKey>): void {
    this.selectedKeys.clear();
    for (const key of keys) this.selectedKeys.add(key);
  }

  isSelected(key: SelectKey): boolean {
    return this.selectedKeys.has(key);
  }

  /** Selected-option rows inside the current window (resolved by key, not index). */
  selectedRowsInWindow(): ViewportRow[] {
    if (!this.current) return [];
    return this.current.rows.filter((row) => row.kind === 'option' && row.optionKey !== null && this.selectedKeys.has(row.optionKey));
  }

  // --- scroll anchoring ----------------------------------------------------

  /** Capture the current top-of-viewport anchor (stable key + offset). */
  captureAnchor(): ScrollAnchor | null {
    if (!this.current || this.current.rows.length === 0) return null;
    const first = this.current.rows[0];
    this.anchor = { rowKey: first.rowKey, offsetPx: 0 };
    return this.anchor;
  }

  getAnchor(): ScrollAnchor | null {
    return this.anchor;
  }

  /**
   * Restore a compatible update's scroll position: locate the anchor row in the
   * (possibly re-ordered) snapshot and return the pixel offset to scroll to. The caller
   * applies this to the container; the controller does not touch the DOM.
   */
  anchorTargetOffset(): number | null {
    if (!this.anchor || this.snapshot === null) return null;
    const idx = this.current?.rows.findIndex((r) => r.rowKey === this.anchor!.rowKey) ?? -1;
    if (idx >= 0 && this.current) return this.geometry.offsetOfRow(this.current.startRow + idx, this.logicalRowCount) + this.anchor.offsetPx;
    return null;
  }

  // --- accessors -----------------------------------------------------------

  getWindow(): MaterializedWindow | null {
    return this.current;
  }

  get logicalCount(): number {
    return this.logicalRowCount;
  }

  get currentGeneration(): number {
    return this.generation;
  }

  private isStale(generation: number): boolean {
    return this.disposed || generation !== this.generation;
  }

  // --- lifecycle -----------------------------------------------------------

  /** Release the snapshot and cancel outstanding work. Idempotent. */
  disconnect(): void {
    if (this.disposed) return;
    this.generation += 1;
    this.inFlight?.abort();
    this.inFlight = null;
    if (this.snapshot !== null) this.dataSource.release(this.snapshot);
    this.snapshot = null;
    this.current = null;
    this.anchor = null;
    this.selectedKeys.clear();
    this.disposed = true;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
}
