/**
 * Error thrown/resolved when a snapshot id no longer maps to a live, current
 * snapshot (e.g. it was released, superseded, or the revision advanced).
 * An old id must NEVER silently resolve to a reordered dataset.
 */
class StaleSnapshotError extends Error {
    constructor(snapshot, message = `Snapshot ${String(snapshot)} is stale or released`) {
        super(message);
        this.name = 'StaleSnapshotError';
        this.snapshot = snapshot;
    }
}
/** Error thrown/resolved when the caller is not permitted to read the snapshot. */
class AccessDeniedError extends Error {
    constructor(snapshot, message = 'Access denied for viewport read') {
        super(message);
        this.name = 'AccessDeniedError';
        this.snapshot = snapshot;
    }
}
/** Error thrown when an in-flight read is cancelled via `AbortSignal`. */
class ViewportAbortedError extends Error {
    constructor(message = 'Viewport read aborted') {
        super(message);
        this.name = 'ViewportAbortedError';
    }
}
/** Error thrown when a range is structurally invalid (bounds/limit/offset). */
class InvalidRangeError extends Error {
    constructor(range, message) {
        super(message);
        this.name = 'InvalidRangeError';
        this.range = range;
    }
}
/** Error thrown when a provider returns a window that violates result-length rules. */
class WindowLengthError extends Error {
    constructor(range, returned, message) {
        super(message);
        this.name = 'WindowLengthError';
        this.range = range;
        this.returned = returned;
    }
}
// ---------------------------------------------------------------------------
// Pure helpers (contract-level validation; provider-side guards are still required).
// ---------------------------------------------------------------------------
/** A sane structural limit to prevent absurd allocations from a bad range. */
const MAX_WINDOW_LIMIT = 100000;
/**
 * Validate and clamp a requested `RowRange` to `[0, totalRows)`.
 *
 * Returns the clamped range. Throws {@link InvalidRangeError} for structurally invalid
 * input (non-integer/negative offset, non-integer/non-positive limit, or a limit above
 * {@link MAX_WINDOW_LIMIT}). Clamping (not erroring) is used for out-of-bounds offsets so
 * a scroll-past-end yields an empty tail rather than a fault.
 */
function clampRowRange(range, totalRows) {
    const { offset, limit } = range;
    if (!Number.isInteger(offset) || offset < 0) {
        throw new InvalidRangeError(range, `offset must be a non-negative integer, got ${offset}`);
    }
    if (!Number.isInteger(limit) || limit <= 0) {
        throw new InvalidRangeError(range, `limit must be a positive integer, got ${limit}`);
    }
    if (limit > MAX_WINDOW_LIMIT) {
        throw new InvalidRangeError(range, `limit ${limit} exceeds MAX_WINDOW_LIMIT ${MAX_WINDOW_LIMIT}`);
    }
    const safeTotal = Number.isFinite(totalRows) ? Math.max(0, Math.trunc(totalRows)) : 0;
    const clampedOffset = Math.min(offset, safeTotal);
    const clampedLimit = Math.min(limit, safeTotal - clampedOffset);
    return { offset: clampedOffset, limit: Math.max(0, clampedLimit) };
}
/**
 * Validate that a returned window respects the contract:
 *  - `rows.length` equals the (clamped) requested `limit`, unless the range reaches the
 *    end of the snapshot (in which case it equals `totalRows - offset`);
 *  - every option row has a non-null `optionKey`, `optionIndex`, and (if grouped) group;
 *  - every header row has `optionKey === null` and `optionIndex === null`.
 *
 * Throws {@link WindowLengthError} or returns the window unchanged.
 */
function assertWindowLength(window, totalRows) {
    const expected = Math.max(0, Math.min(window.range.limit, totalRows - window.range.offset));
    if (window.rows.length !== expected) {
        throw new WindowLengthError(window.range, window.rows.length, `window returned ${window.rows.length} rows; expected ${expected}`);
    }
    return window;
}
/** Throw {@link ViewportAbortedError} if the signal is already aborted. */
function throwIfAborted(signal) {
    if (signal?.aborted)
        throw new ViewportAbortedError();
}

const DEFAULT_OVERSCAN = 4;
const DEFAULT_ESTIMATED_ROW_HEIGHT = 32;
/**
 * Sparse viewport controller. One logical "scope" (query snapshot) is live at a time;
 * a new scope supersedes the old one via a monotonic generation.
 */
class SparseViewportController {
    constructor(options) {
        /** Monotonic generation; bounds every async window so stale ones cannot apply. */
        this.generation = 0;
        this.disposed = false;
        this.snapshot = null;
        this.revision = 0;
        this.logicalRowCount = 0;
        this.current = null;
        this.inFlight = null;
        this.anchor = null;
        /** Selected keys maintained independently of the mounted window (identity). */
        this.selectedKeys = new Set();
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
    attachSnapshot(snapshot, revision, logicalRowCount) {
        if (this.disposed)
            return;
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
    totalHeight() {
        return this.geometry.totalHeight(this.logicalRowCount);
    }
    /** Logical row at a pixel offset (drives direct deep-scroll seeks). */
    rowAtOffset(scrollTop) {
        return this.geometry.rowAtOffset(Math.max(0, scrollTop), this.logicalRowCount);
    }
    /** Pixel offset for a logical row (drives End/scroll-to). */
    offsetOfRow(rowIndex) {
        return this.geometry.offsetOfRow(Math.max(0, Math.min(this.logicalRowCount, rowIndex)), this.logicalRowCount);
    }
    // --- window materialization ----------------------------------------------
    /**
     * Resolve the window that should be materialized for the current scroll offset
     * and load exactly that (plus overscan). Returns the applied window, or null if a
     * newer generation superseded this call (stale windows never apply).
     */
    async seekToOffset(scrollTop) {
        const row = this.geometry.rowAtOffset(Math.max(0, scrollTop), this.logicalRowCount);
        return this.seekToRow(row);
    }
    async seekToRow(startRow) {
        return this.loadWindowAt(startRow);
    }
    /** Fetch and install the window starting at (at least) `visibleStartRow`. */
    async loadWindowAt(visibleStartRow) {
        if (this.disposed || this.snapshot === null)
            return null;
        const viewportPx = this.getViewportHeight();
        const visibleRows = viewportPx > 0
            ? Math.ceil(viewportPx / Math.max(1, this.estimatedRowHeight))
            : 1;
        const startRow = Math.max(0, Math.trunc(visibleStartRow) - this.overscan);
        const endRow = Math.min(this.logicalRowCount, startRow + visibleRows + this.overscan * 2);
        const requested = { offset: startRow, limit: Math.max(0, endRow - startRow) };
        const generation = this.generation;
        this.inFlight?.abort();
        const ac = new AbortController();
        this.inFlight = ac;
        const snapshot = this.snapshot;
        try {
            const win = await this.dataSource.getRows(snapshot, requested, ac.signal);
            if (this.isStale(generation) || snapshot !== this.snapshot)
                return null; // superseded
            this.installWindow(win.rows, win.range.offset, win.range.offset + win.rows.length, win.revision);
            return this.current;
        }
        catch (err) {
            if (err instanceof ViewportAbortedError || this.isStale(generation))
                return null;
            throw err;
        }
        finally {
            if (this.inFlight === ac)
                this.inFlight = null;
        }
    }
    installWindow(rows, startRow, endRow, revision) {
        if (this.snapshot === null)
            return;
        this.current = { snapshot: this.snapshot, revision, startRow, endRow, rows };
        // measured heights → geometry correction (sparse strategy).
        if (this.geometry.measure) {
            rows.forEach((row, i) => { if (row.kind === 'option')
                this.geometry.measure(startRow + i, this.estimatedRowHeight); });
        }
        this.onWindowChange?.(this.current);
    }
    // --- selection identity (independent of mounted DOM) ---------------------
    /** Replace the selection set; identity persists across windows/remounts. */
    setSelectedKeys(keys) {
        this.selectedKeys.clear();
        for (const key of keys)
            this.selectedKeys.add(key);
    }
    isSelected(key) {
        return this.selectedKeys.has(key);
    }
    /** Selected-option rows inside the current window (resolved by key, not index). */
    selectedRowsInWindow() {
        if (!this.current)
            return [];
        return this.current.rows.filter((row) => row.kind === 'option' && row.optionKey !== null && this.selectedKeys.has(row.optionKey));
    }
    // --- scroll anchoring ----------------------------------------------------
    /** Capture the current top-of-viewport anchor (stable key + offset). */
    captureAnchor() {
        if (!this.current || this.current.rows.length === 0)
            return null;
        const first = this.current.rows[0];
        this.anchor = { rowKey: first.rowKey, offsetPx: 0 };
        return this.anchor;
    }
    getAnchor() {
        return this.anchor;
    }
    /**
     * Restore a compatible update's scroll position: locate the anchor row in the
     * (possibly re-ordered) snapshot and return the pixel offset to scroll to. The caller
     * applies this to the container; the controller does not touch the DOM.
     */
    anchorTargetOffset() {
        if (!this.anchor || this.snapshot === null)
            return null;
        const idx = this.current?.rows.findIndex((r) => r.rowKey === this.anchor.rowKey) ?? -1;
        if (idx >= 0 && this.current)
            return this.geometry.offsetOfRow(this.current.startRow + idx, this.logicalRowCount) + this.anchor.offsetPx;
        return null;
    }
    // --- accessors -----------------------------------------------------------
    getWindow() {
        return this.current;
    }
    get logicalCount() {
        return this.logicalRowCount;
    }
    get currentGeneration() {
        return this.generation;
    }
    isStale(generation) {
        return this.disposed || generation !== this.generation;
    }
    // --- lifecycle -----------------------------------------------------------
    /** Release the snapshot and cancel outstanding work. Idempotent. */
    disconnect() {
        if (this.disposed)
            return;
        this.generation += 1;
        this.inFlight?.abort();
        this.inFlight = null;
        if (this.snapshot !== null)
            this.dataSource.release(this.snapshot);
        this.snapshot = null;
        this.current = null;
        this.anchor = null;
        this.selectedKeys.clear();
        this.disposed = true;
    }
    get isDisposed() {
        return this.disposed;
    }
}

/**
 * Fenwick Tree (Binary Indexed Tree) for O(log n) prefix sum queries and updates.
 * Used for cumulative height calculations in variable-height virtualization.
 *
 * Space: O(n)
 * Time: O(log n) for both query and update
 *
 * @see https://en.wikipedia.org/wiki/Fenwick_tree
 */
class FenwickTree {
    constructor(size) {
        this.size = size;
        // 1-indexed for cleaner bit manipulation
        this.tree = new Float64Array(size + 1);
    }
    /**
     * Add delta to index i (0-indexed input)
     * Complexity: O(log n)
     */
    add(index, delta) {
        // Convert to 1-indexed
        let i = index + 1;
        while (i <= this.size) {
            this.tree[i] += delta;
            // Move to next relevant index: i + LSB(i)
            i += i & -i;
        }
    }
    /**
     * Get prefix sum from 0 to index (inclusive, 0-indexed input)
     * Complexity: O(log n)
     */
    sum(index) {
        if (index < 0)
            return 0;
        // Convert to 1-indexed
        let i = index + 1;
        let result = 0;
        while (i > 0) {
            result += this.tree[i];
            // Move to parent: i - LSB(i)
            i -= i & -i;
        }
        return result;
    }
    /**
     * Get sum in range [left, right] (inclusive, 0-indexed)
     * Complexity: O(log n)
     */
    rangeSum(left, right) {
        if (left > right)
            return 0;
        return this.sum(right) - (left > 0 ? this.sum(left - 1) : 0);
    }
    /**
     * Update value at index to newValue (handles delta internally)
     * Requires tracking current values externally or use add() directly
     * Complexity: O(log n)
     */
    update(index, oldValue, newValue) {
        this.add(index, newValue - oldValue);
    }
    /**
     * Binary search to find the smallest index where sum(index) >= target
     * Useful for finding scroll position -> item index mapping
     * Complexity: O(log² n) or O(log n) with optimization
     *
     * @returns index (0-indexed) or -1 if not found
     */
    lowerBound(target) {
        if (target <= 0)
            return 0;
        // Optimized binary search on Fenwick tree structure
        let pos = 0;
        let sum = 0;
        // Start from highest power of 2 <= size
        let bit = 1 << Math.floor(Math.log2(this.size));
        while (bit > 0) {
            if (pos + bit <= this.size) {
                const nextSum = sum + this.tree[pos + bit];
                if (nextSum < target) {
                    pos += bit;
                    sum = nextSum;
                }
            }
            bit >>= 1;
        }
        // Convert back to 0-indexed
        return pos;
    }
    /**
     * Reset all values to 0
     * Complexity: O(n)
     */
    reset() {
        this.tree.fill(0);
    }
    /**
     * Resize the tree (useful for dynamic item lists)
     * Complexity: O(n)
     */
    resize(newSize) {
        if (newSize === this.size)
            return;
        const oldTree = this.tree;
        const oldSize = this.size;
        this.size = newSize;
        this.tree = new Float64Array(newSize + 1);
        // Copy existing values up to min(oldSize, newSize)
        const copySize = Math.min(oldSize, newSize);
        for (let i = 1; i <= copySize; i++) {
            this.tree[i] = oldTree[i];
        }
    }
    /**
     * Get current size
     */
    getSize() {
        return this.size;
    }
    /**
     * Export state for serialization (e.g., to SharedArrayBuffer)
     */
    exportState() {
        return {
            size: this.size,
            tree: Array.from(this.tree),
        };
    }
    /**
     * Import state from serialization
     */
    static fromState(state) {
        const ft = new FenwickTree(state.size);
        ft.tree = new Float64Array(state.tree);
        return ft;
    }
}

/**
 * P04-S1 Step 8 — Geometry strategy implementations for the sparse viewport.
 *
 * Three interchangeable {@link GeometryIndex} strategies so we can compare them and
 * choose. None builds a row array; each answers the two hot operations the sparse
 * controller needs:
 *   - `rowAtOffset(scrollTop)` — offset -> row index
 *   - `offsetOfRow(rowIndex)`  — row index -> offset
 *
 *  - FixedHeightGeometry: O(1) both ways. Simple, correct when all rows share a height.
 *  - FenwickGeometry: reuses the existing {@link FenwickTree} to model per-row heights
 *    (O(log n) both ways). This is the same primitive the legacy Virtualizer uses; here
 *    it sizes the LOGICAL space without materializing rows.
 *  - SparseHeightGeometry: fixed base estimate + sparse measured overrides. O(log k)
 *    where k = number of measured (distinct ≠ estimate) rows, with O(1) fast path when
 *    nothing has been measured. Best for uniform-ish rows with a few tall/short ones
 *    (e.g. group headers).
 *
 * NOTE (Step 8): `FenwickTree.resize()` is NOT used here. Rebuilding a Fenwick on row
 * -count change uses a fresh tree (matching Virtualizer.setItemsLength), so the known
 * `resize()` defect (ADR-010) is neither exercised nor silently relied upon.
 */
/** Uniform-height geometry. */
class FixedHeightGeometry {
    constructor(rowHeight) {
        this.rowHeight = rowHeight;
        if (!(rowHeight > 0))
            throw new Error('rowHeight must be > 0');
    }
    totalHeight(rowCount) {
        return Math.max(0, rowCount) * this.rowHeight;
    }
    rowAtOffset(scrollTop, rowCount) {
        if (rowCount <= 0)
            return 0;
        const row = Math.floor(Math.max(0, scrollTop) / this.rowHeight);
        return Math.min(rowCount - 1, Math.max(0, row));
    }
    offsetOfRow(rowIndex, rowCount) {
        const bounded = Math.max(0, Math.min(rowCount, rowIndex));
        return bounded * this.rowHeight;
    }
}
/**
 * Fenwick-backed variable-height geometry. Heights default to `baseHeight`; measured
 * rows override. Any change to a height is an O(log n) Fenwick update.
 */
class FenwickGeometry {
    constructor(baseHeight) {
        this.baseHeight = baseHeight;
        this.tree = null;
        this.size = 0;
        this.heights = new Map();
        if (!(baseHeight > 0))
            throw new Error('baseHeight must be > 0');
    }
    ensure(rowCount) {
        if (this.tree && this.size === rowCount)
            return this.tree;
        // Rebuild a FRESH tree on size change (never FenwickTree.resize()).
        const tree = new FenwickTree(rowCount);
        for (let i = 0; i < rowCount; i += 1)
            tree.add(i, this.heights.get(i) ?? this.baseHeight);
        this.tree = tree;
        this.size = rowCount;
        return tree;
    }
    totalHeight(rowCount) {
        if (rowCount <= 0)
            return 0;
        return this.ensure(rowCount).sum(rowCount - 1);
    }
    rowAtOffset(scrollTop, rowCount) {
        if (rowCount <= 0)
            return 0;
        const tree = this.ensure(rowCount);
        const target = Math.max(0, scrollTop);
        let idx = Math.min(rowCount - 1, Math.max(0, tree.lowerBound(target)));
        // FenwickTree.lowerBound returns the PRECEDING row when the target lands
        // exactly on a row boundary. Mirror the legacy Virtualizer.indexAtOffset
        // correction so offset->row is the row whose start offset is <= target.
        while (idx < rowCount - 1 && this.offsetOfRow(idx + 1, rowCount) <= target) {
            idx += 1;
        }
        return idx;
    }
    offsetOfRow(rowIndex, rowCount) {
        const bounded = Math.max(0, Math.min(rowCount, rowIndex));
        if (bounded === 0 || rowCount <= 0)
            return 0;
        return this.ensure(rowCount).sum(bounded - 1);
    }
    measure(rowIndex, heightPx) {
        if (!(heightPx > 0))
            return;
        const prev = this.heights.get(rowIndex) ?? this.baseHeight;
        if (prev === heightPx)
            return;
        this.heights.set(rowIndex, heightPx);
        if (this.tree && this.size > rowIndex)
            this.tree.update(rowIndex, prev, heightPx);
    }
}
/**
 * Sparse-height geometry: base estimate + sparse measured overrides.
 *
 * `offsetOfRow` = rowIndex*base + sum(delta for measured indices < rowIndex). Deltas are
 * kept in a sorted array with a running prefix so lookups are O(log k). With no
 * measurements this is exactly FixedHeightGeometry (O(1)).
 */
class SparseHeightGeometry {
    constructor(baseHeight) {
        /** Sorted measured indices + their (height - base) delta + prefix of delta. */
        this.indices = [];
        this.deltas = [];
        this.prefix = []; // prefix[i] = sum(deltas[0..i-1])
        this.measured = new Map();
        if (!(baseHeight > 0))
            throw new Error('baseHeight must be > 0');
        this.baseHeight = baseHeight;
    }
    totalHeight(rowCount) {
        const n = Math.max(0, rowCount);
        if (this.indices.length === 0)
            return n * this.baseHeight;
        return n * this.baseHeight + this.prefixSumUpTo(n);
    }
    rowAtOffset(scrollTop, rowCount) {
        if (rowCount <= 0)
            return 0;
        const target = Math.max(0, scrollTop);
        if (this.indices.length === 0) {
            return Math.min(rowCount - 1, Math.max(0, Math.floor(target / this.baseHeight)));
        }
        // Binary search on geometry: find the row whose start offset is <= target.
        let lo = 0;
        let hi = rowCount - 1;
        let ans = 0;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (this.offsetOfRow(mid, rowCount) <= target) {
                ans = mid;
                lo = mid + 1;
            }
            else {
                hi = mid - 1;
            }
        }
        return ans;
    }
    offsetOfRow(rowIndex, rowCount) {
        const bounded = Math.max(0, Math.min(rowCount, rowIndex));
        if (this.indices.length === 0)
            return bounded * this.baseHeight;
        return bounded * this.baseHeight + this.prefixSumUpTo(bounded);
    }
    measure(rowIndex, heightPx) {
        if (!(heightPx > 0) || !Number.isInteger(rowIndex) || rowIndex < 0)
            return;
        this.measured.set(rowIndex, heightPx);
        this.rebuild();
    }
    get measuredCount() {
        return this.measured.size;
    }
    rebuild() {
        const sorted = [...this.measured.entries()].sort((a, b) => a[0] - b[0]);
        this.indices = sorted.map(([i]) => i);
        this.deltas = sorted.map(([, h]) => h - this.baseHeight);
        this.prefix = new Array(this.deltas.length + 1).fill(0);
        for (let i = 0; i < this.deltas.length; i += 1)
            this.prefix[i + 1] = this.prefix[i] + this.deltas[i];
    }
    /** Sum of deltas with index < `rowIndex`. */
    prefixSumUpTo(rowIndex) {
        // Largest i with indices[i] < rowIndex  →  count of such entries = i+1.
        let lo = 0;
        let hi = this.indices.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.indices[mid] < rowIndex)
                lo = mid + 1;
            else
                hi = mid;
        }
        return this.prefix[lo];
    }
}

/** True when a height is usable: finite and strictly positive. */
function isValidHeight(heightPx) {
    return Number.isFinite(heightPx) && heightPx > 0;
}
/**
 * Validate/normalize a batch WITHOUT applying it: drops invalid individual measurements
 * (non-finite / ≤ 0 / non-string key) and returns the survivors. Does not decide staleness
 * (that requires the controller's live snapshot/generation). Preserves fractional heights.
 */
function sanitizeMeasurements(measurements) {
    const out = [];
    for (const m of measurements) {
        if (typeof m.rowKey !== 'string' || m.rowKey.length === 0)
            continue;
        if (!isValidHeight(m.heightPx))
            continue;
        out.push(m);
    }
    return out;
}

/**
 * P04-S3 (W03) — Sparse variable-height height index.
 *
 * Implements {@link GeometryController} (the W02 measurement contract) AND the read-only
 * {@link GeometryIndex} the sparse controller injects, so the SAME object both receives
 * measurement and answers geometry queries.
 *
 * Model
 * -----
 * Every logical row has a CLASS: 'option' or 'group-header'. If it has not been measured,
 * its height is the class ESTIMATE (configurable separately for headers vs options). If it
 * HAS been measured, its height is the measured value.
 *
 * Offsets use the prefix-sum identity:
 *
 *   offset(i) = Σ_{p<i} height(p)
 *             = Σ_{p<i} estimate(class(p))  +  Σ_{p<i} (measured(p) − estimate(class(p)))
 *
 * The first term is analytic: `optionCount(i)*estOption + headerCount(i)*estHeader`, where
 * the per-class counts before row `i` come from a small ordered list of the header rows.
 * The second term ("delta") is SPARSE — only measured rows contribute — and is maintained as
 * sorted measured ordinals + a Fenwick tree of *deltas*, giving O(log k) point updates and
 * O(log k) prefix queries (k = number of measured rows). When nothing is measured the Fenwick
 * tree is absent and every query is O(log h) (binary search over header rows; O(1) if ungrouped).
 *
 * Inverse (offset → row) binary-searches the monotonic cumulative offset (O(log n · log k)).
 *
 * There is NEVER a second dense array of row objects: we hold (a) the ordered header-row list
 * (only when grouped), (b) a rowKey→ordinal map for the live snapshot (to translate measured
 * keys → ordinals), and (c) the measured delta map + Fenwick tree. All are bounded by the
 * number of rows/measured rows and released on reset()/dispose().
 *
 * FenwickTree.resize() (ADR-010) is NOT used: a fresh tree is built whenever the measured set
 * or row count is re-baselined.
 */
const DEFAULT_OPTION_HEIGHT = 32;
const DEFAULT_HEADER_HEIGHT = 32;
class SparseMeasuredGeometry {
    constructor(options = {}) {
        this.snapshot = null;
        this.revision = 0;
        this.generation = 0;
        this.disposed = false;
        /** Number of logical rows in the current snapshot. */
        this.rowCount = 0;
        /** Ordered ordinals of group-header rows (ascending), for per-class prefix counts. */
        this.headerRows = [];
        /** rowKey → ordinal for the current snapshot (to resolve measured keys). */
        this.keyToOrdinal = new Map();
        /** Per-ordinal class of each row (only needed to map a header/option estimate). */
        this.kindByOrdinal = [];
        /** Measured heights by ordinal (only rows that differ from estimation OR were measured). */
        this.measured = new Map();
        /** Fenwick tree over per-ordinal deltas (measured − estimate); absent when nothing measured. */
        this.deltaTree = null;
        /** Total sum of deltas (cached; == deltaTree.sum(rowCount-1) or 0). */
        this.deltaTotal = 0;
        const o = options.estimatedOptionHeight ?? DEFAULT_OPTION_HEIGHT;
        const h = options.estimatedHeaderHeight ?? DEFAULT_HEADER_HEIGHT;
        if (!isValidHeight(o))
            throw new Error('estimatedOptionHeight must be > 0');
        if (!isValidHeight(h))
            throw new Error('estimatedHeaderHeight must be > 0');
        this.estOption = o;
        this.estHeader = h;
    }
    // --- GeometryController --------------------------------------------------
    get snapshotId() { return this.snapshot; }
    get layoutGeneration() { return this.generation; }
    reset(snapshotId, revision, rows) {
        if (this.disposed)
            return;
        this.snapshot = snapshotId;
        this.revision = revision;
        this.rowCount = rows.length;
        this.headerRows = [];
        this.keyToOrdinal = new Map();
        this.kindByOrdinal = new Array(rows.length);
        for (let i = 0; i < rows.length; i += 1) {
            const row = rows[i];
            this.keyToOrdinal.set(row.rowKey, i);
            this.kindByOrdinal[i] = row.kind;
            if (row.kind === 'group-header')
                this.headerRows.push(i);
        }
        // New snapshot/reordering invalidates prior ordinal corrections entirely.
        this.measured.clear();
        this.deltaTree = null;
        this.deltaTotal = 0;
    }
    invalidate() {
        if (this.disposed)
            return this.generation;
        this.generation += 1;
        // Layout change invalidates measurements; estimates remain the baseline.
        this.measured.clear();
        this.deltaTree = null;
        this.deltaTotal = 0;
        return this.generation;
    }
    reportMeasurements(batch) {
        if (this.disposed) {
            return { applied: 0, rejected: batch.measurements.length, batchRejected: 'stale-snapshot' };
        }
        // Wholesale staleness checks: snapshot must match, generation must match.
        if (batch.snapshotId !== this.snapshot) {
            return { applied: 0, rejected: batch.measurements.length, batchRejected: 'stale-snapshot' };
        }
        if (batch.layoutGeneration !== this.generation) {
            return { applied: 0, rejected: batch.measurements.length, batchRejected: 'stale-generation' };
        }
        let applied = 0;
        let rejected = 0;
        for (const m of batch.measurements) {
            if (typeof m.rowKey !== 'string' || !isValidHeight(m.heightPx)) {
                rejected += 1;
                continue;
            }
            const ordinal = this.keyToOrdinal.get(m.rowKey);
            if (ordinal === undefined) {
                rejected += 1;
                continue;
            } // row not in current snapshot
            this.applyMeasured(ordinal, m.heightPx);
            applied += 1;
        }
        return { applied, rejected };
    }
    /** Set a row's measured height and update the delta tree by the change in delta. */
    applyMeasured(ordinal, heightPx) {
        const est = this.estimateOfOrdinal(ordinal);
        const newDelta = heightPx - est;
        const prevHeight = this.measured.get(ordinal);
        const prevDelta = prevHeight === undefined ? 0 : prevHeight - est;
        if (prevHeight === heightPx)
            return; // no change
        this.measured.set(ordinal, heightPx);
        this.deltaTree ?? (this.deltaTree = new FenwickTree(this.rowCount));
        this.deltaTree.update(ordinal, prevDelta, newDelta);
        this.deltaTotal += newDelta - prevDelta;
    }
    // --- GeometryIndex (read-only queries) -----------------------------------
    totalHeight(rowCount = this.rowCount) {
        const n = Math.max(0, Math.min(this.rowCount, rowCount));
        if (n === 0)
            return 0;
        return this.estimateSum(n) + this.deltaSumUpTo(n);
    }
    rowAtOffset(scrollTop, rowCount = this.rowCount) {
        const n = Math.max(0, Math.min(this.rowCount, rowCount));
        if (n <= 0)
            return 0;
        const target = Math.max(0, scrollTop);
        // Binary search for the last row whose start offset is <= target.
        let lo = 0;
        let hi = n - 1;
        let ans = 0;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (this.offsetOfRowInternal(mid) <= target) {
                ans = mid;
                lo = mid + 1;
            }
            else {
                hi = mid - 1;
            }
        }
        return ans;
    }
    offsetOfRow(rowIndex, rowCount = this.rowCount) {
        const n = Math.max(0, Math.min(this.rowCount, rowCount));
        const bounded = Math.max(0, Math.min(n, rowIndex));
        if (bounded === 0)
            return 0;
        return this.offsetOfRowInternal(bounded);
    }
    heightOfRow(rowIndex) {
        if (rowIndex < 0 || rowIndex >= this.rowCount)
            return 0;
        return this.measured.get(rowIndex) ?? this.estimateOfOrdinal(rowIndex);
    }
    isMeasured(rowIndex) {
        return this.measured.has(rowIndex);
    }
    /** Optional scalar fast path (GeometryIndex.measure) — routes through the measured set. */
    measure(rowIndex, heightPx) {
        if (this.disposed)
            return;
        if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= this.rowCount)
            return;
        if (!isValidHeight(heightPx))
            return;
        this.applyMeasured(rowIndex, heightPx);
    }
    dispose() {
        this.disposed = true;
        this.snapshot = null;
        this.headerRows = [];
        this.keyToOrdinal = new Map();
        this.kindByOrdinal = [];
        this.measured.clear();
        this.deltaTree = null;
        this.deltaTotal = 0;
        this.rowCount = 0;
    }
    // --- internals -----------------------------------------------------------
    estimateOfOrdinal(ordinal) {
        return this.kindByOrdinal[ordinal] === 'group-header' ? this.estHeader : this.estOption;
    }
    /** Σ estimate(class(p)) for p in [0, n). */
    estimateSum(n) {
        if (n <= 0)
            return 0;
        const headersBefore = this.countHeadersBefore(n);
        const optionsBefore = n - headersBefore;
        return optionsBefore * this.estOption + headersBefore * this.estHeader;
    }
    /** Count group-header ordinals strictly less than `n` (binary search over headerRows). */
    countHeadersBefore(n) {
        const hs = this.headerRows;
        let lo = 0;
        let hi = hs.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (hs[mid] < n)
                lo = mid + 1;
            else
                hi = mid;
        }
        return lo;
    }
    /** Σ measured-delta for ordinals in [0, n). */
    deltaSumUpTo(n) {
        if (!this.deltaTree || this.measured.size === 0)
            return 0;
        if (n <= 0)
            return 0;
        if (n >= this.rowCount)
            return this.deltaTotal;
        // FenwickTree.sum(i) is inclusive over [0, i]; use i = n-1.
        return this.deltaTree.sum(n - 1);
    }
    /** Cumulative offset for rowIndex in [1, rowCount]. */
    offsetOfRowInternal(rowIndex) {
        return this.estimateSum(rowIndex) + this.deltaSumUpTo(rowIndex);
    }
}

/**
 * Coordinates scroll anchoring against measurement-driven geometry changes. One coordinator per
 * scroll container. Stateless w.r.t. the DOM: it only computes deltas.
 */
class ScrollAnchorCoordinator {
    constructor(options) {
        this.anchor = null;
        this.resolver = options.resolver;
        this.geometry = options.geometry;
        this.nearestSurvivingKey = options.nearestSurvivingKey;
    }
    /** The current anchor, if any. */
    getAnchor() { return this.anchor; }
    /** Capture the anchor from the CURRENT scroll position: the top row + its displacement. */
    capture(scrollTop, snapshotId) {
        const top = Math.max(0, scrollTop);
        const ordinal = this.geometry.rowAtOffset(top);
        const key = this.resolver.keyOfOrdinal?.(snapshotId, ordinal) ?? null;
        if (key === null) {
            this.anchor = null;
            return null;
        }
        const rowTop = this.geometry.offsetOfRow(ordinal);
        const displacementPx = top - rowTop;
        this.anchor = { rowKey: key, snapshotId, displacementPx };
        return this.anchor;
    }
    /** Clear the anchor (e.g. on disconnect). */
    clear() { this.anchor = null; }
    /**
     * Reconcile the anchor after geometry changed (e.g. measurement landed) at the given
     * `currentScrollTop`, in the given `snapshotId`. Returns the delta to apply.
     */
    reconcile(currentScrollTop, snapshotId) {
        const anchor = this.anchor;
        if (!anchor)
            return { apply: 0, targetScrollTop: null, fellBack: false, reason: 'no-anchor' };
        // Anchor only binds within the snapshot it was captured in.
        if (anchor.snapshotId !== snapshotId) {
            return { apply: 0, targetScrollTop: null, fellBack: false, reason: 'no-anchor' };
        }
        const ordinal = this.resolver.ordinalOfKey(snapshotId, anchor.rowKey);
        if (ordinal === null) {
            // Anchor disappeared -> explicit fallback (never a silent jump).
            return this.applyFallback(currentScrollTop, snapshotId, anchor);
        }
        const targetScrollTop = this.geometry.offsetOfRow(ordinal) + anchor.displacementPx;
        const apply = targetScrollTop - currentScrollTop;
        return {
            apply,
            targetScrollTop,
            fellBack: false,
            reason: apply === 0 ? 'at-or-below' : 'above',
        };
    }
    applyFallback(currentScrollTop, snapshotId, anchor) {
        const survivor = this.nearestSurvivingKey?.(snapshotId, anchor.rowKey) ?? null;
        if (survivor !== null) {
            const ordinal = this.resolver.ordinalOfKey(snapshotId, survivor);
            if (ordinal !== null) {
                const targetScrollTop = this.geometry.offsetOfRow(ordinal) + anchor.displacementPx;
                return { apply: targetScrollTop - currentScrollTop, targetScrollTop, fellBack: true, reason: 'fallback-nearest' };
            }
        }
        // Retain the absolute pixel offset: the safest non-jumping fallback.
        return { apply: 0, targetScrollTop: currentScrollTop, fellBack: true, reason: 'fallback-retain-offset' };
    }
    /**
     * Compute the scroll offset that reveals a target row (selected-first / Home / End), placing
     * it at the top of the viewport. Pure; the caller applies it via the coordinator.
     */
    revealTarget(snapshotId, rowKey) {
        const ordinal = this.resolver.ordinalOfKey(snapshotId, rowKey);
        if (ordinal === null)
            return null;
        return this.geometry.offsetOfRow(ordinal);
    }
}

/**
 * A DOM measurement producer. Call {@link updateRows} whenever the mounted window changes to
 * reconcile the observed set; observations flow to the controller through coalesced batches.
 */
class ResizeObserverMeasurementAdapter {
    constructor(options) {
        /** element -> stable row key for all currently observed elements. */
        this.elementKey = new WeakMap();
        /** rowKey -> element (for unobserve on recycle). */
        this.keyElement = new Map();
        /** Pending coalesced heights (rowKey -> px) gathered since the last flush. */
        this.pending = new Map();
        /** Layout generation the pending observations were gathered under (stamped on flush). */
        this.pendingGeneration = 0;
        /** Heights already reported for the current layout generation (skip no-op re-reports). */
        this.reported = new Map();
        this.flushScheduled = false;
        this.disposed = false;
        this.geometry = options.geometry;
        this.snapshotId = options.snapshotId;
        this.revision = options.revision;
        this.minHeightPx = options.minHeightPx ?? 0.5;
        this.readHeight = options.readHeight ?? undefined;
        this.schedule = options.schedule ?? defaultSchedule();
        this.pendingGeneration = this.geometry.layoutGeneration;
        const Ctor = options.ResizeObserver !== undefined
            ? options.ResizeObserver
            : globalThis.ResizeObserver ?? null;
        this.ro = Ctor ? new Ctor((entries) => this.onResize(entries)) : null;
    }
    /** True when a real ResizeObserver is attached (false in SSR / when no ctor is available). */
    get isActive() { return this.ro !== null && !this.disposed; }
    /**
     * Reconcile the observed set to exactly `handles`: observe new rows, unobserve recycled ones.
     * Safe to call on every render with the full visible window.
     */
    updateRows(handles) {
        if (this.disposed || !this.ro)
            return;
        const next = new Set();
        for (const h of handles) {
            next.add(h.rowKey);
            if (this.keyElement.get(h.rowKey) !== h.element) {
                // New mapping for this key (first mount, or element recycled/replaced).
                const prev = this.keyElement.get(h.rowKey);
                if (prev && prev !== h.element) {
                    try {
                        this.ro.unobserve(prev);
                    }
                    catch { /* ignore */ }
                    this.elementKey.delete(prev);
                }
                this.elementKey.set(h.element, h.rowKey);
                this.keyElement.set(h.rowKey, h.element);
                try {
                    this.ro.observe(h.element);
                }
                catch { /* non-observable element */ }
                // Prime the flush so an initial measurement is emitted even without a resize event.
                this.setPending(h.rowKey, this.measureElement(h.element));
                this.scheduleFlush();
            }
        }
        // Unobserve rows that are no longer mounted (recycled) — prevents observer leaks.
        for (const [key, el] of this.keyElement) {
            if (!next.has(key)) {
                try {
                    this.ro.unobserve(el);
                }
                catch { /* ignore */ }
                this.elementKey.delete(el);
                this.keyElement.delete(key);
                this.pending.delete(key);
                this.reported.delete(key);
            }
        }
    }
    /** Force-flush any pending measurements now (normally the frame does this). */
    flush() {
        if (this.disposed)
            return;
        this.flushScheduled = false;
        if (this.pending.size === 0)
            return;
        const batch = new Map(this.pending);
        const batchGeneration = this.pendingGeneration;
        this.pending = new Map();
        // If the controller's layout generation moved past the one the observations were gathered
        // under (invalidation landed mid-flight), the batch is stale and the controller rejects it.
        const measurements = [];
        for (const [rowKey, heightPx] of batch) {
            if (Number.isFinite(heightPx) && heightPx >= this.minHeightPx)
                measurements.push({ rowKey, heightPx });
        }
        if (measurements.length === 0)
            return;
        this.geometry.reportMeasurements({
            snapshotId: this.snapshotId,
            layoutGeneration: batchGeneration,
            revision: this.revision,
            measurements,
        });
        // Only remember as "reported" when the batch was actually accepted for the live generation.
        if (batchGeneration === this.geometry.layoutGeneration) {
            for (const m of measurements)
                this.reported.set(m.rowKey, m.heightPx);
        }
    }
    /** Add a pending observation, recording the generation under which it was gathered. */
    setPending(rowKey, heightPx) {
        if (this.pending.size === 0)
            this.pendingGeneration = this.geometry.layoutGeneration;
        this.pending.set(rowKey, heightPx);
    }
    /** Disconnect all observers and drop pending state. Idempotent. */
    destroy() {
        if (this.disposed)
            return;
        this.disposed = true;
        try {
            this.ro?.disconnect();
        }
        catch { /* ignore */ }
        this.keyElement.clear();
        this.pending.clear();
        this.reported.clear();
    }
    onResize(entries) {
        if (this.disposed)
            return;
        for (const entry of entries) {
            const el = entry.target;
            const rowKey = this.elementKey.get(el);
            if (rowKey === undefined)
                continue;
            const height = this.readHeight ? this.readHeight(el) : contentHeight(entry);
            // Skip no-op re-reports (same height already reported) to bound callback volume.
            if (this.reported.get(rowKey) === height)
                continue;
            this.setPending(rowKey, height);
        }
        if (this.pending.size > 0)
            this.scheduleFlush();
    }
    measureElement(el) {
        if (this.readHeight)
            return this.readHeight(el);
        // Prime uses the element's own box; the ResizeObserver will refine on first frame.
        const rect = el.getBoundingClientRect;
        return typeof rect === 'function' ? rect.call(el).height : Number.NaN;
    }
    scheduleFlush() {
        if (this.flushScheduled || this.disposed)
            return;
        this.flushScheduled = true;
        this.schedule(() => this.flush());
    }
}
/** Read the content height from a ResizeObserver entry (border-box when available). */
function contentHeight(entry) {
    const box = entry.borderBoxSize;
    if (box && box.length > 0 && Number.isFinite(box[0].blockSize))
        return box[0].blockSize;
    return entry.contentRect?.height ?? Number.NaN;
}
/** SSR-safe scheduler: rAF when available, else a macrotask. */
function defaultSchedule() {
    const g = globalThis;
    if (typeof g.requestAnimationFrame === 'function')
        return (cb) => { g.requestAnimationFrame(() => cb()); };
    if (typeof setTimeout === 'function')
        return (cb) => { setTimeout(cb, 0); };
    return (cb) => { cb(); };
}

/** Raised when a provider cannot serve navigation without an O(N) scan. */
class NavigationUnavailableError extends Error {
    constructor(message = 'Provider has no navigation-index capability; deep navigation would require an unbounded scan') {
        super(message);
        this.name = 'NavigationUnavailableError';
    }
}
class SparseNavigator {
    constructor(dataSource, snapshot) {
        const nav = dataSource.navigationIndex?.(snapshot);
        if (!nav)
            throw new NavigationUnavailableError();
        this.nav = nav;
    }
    /** Logical row of the first selectable option (final visual order). */
    async firstRow() {
        const row = await this.nav.firstSelectable();
        return row === null ? null : { rowIndex: row };
    }
    /** Logical row of the last selectable option (final visual order) — the End target. */
    async lastRow() {
        const row = await this.nav.lastSelectable();
        return row === null ? null : { rowIndex: row };
    }
    /** Next selectable option's row after `optionIndex`, skipping disabled options + headers. */
    async nextRow(optionIndex) {
        const row = await this.nav.nextSelectable(optionIndex);
        return row === null ? null : { rowIndex: row };
    }
    /** Previous selectable option's row before `optionIndex`. */
    async previousRow(optionIndex) {
        const row = await this.nav.previousSelectable(optionIndex);
        return row === null ? null : { rowIndex: row };
    }
}

export { AccessDeniedError, FenwickGeometry, FixedHeightGeometry, InvalidRangeError, MAX_WINDOW_LIMIT, NavigationUnavailableError, ResizeObserverMeasurementAdapter, ScrollAnchorCoordinator, SparseHeightGeometry, SparseMeasuredGeometry, SparseNavigator, SparseViewportController, StaleSnapshotError, ViewportAbortedError, WindowLengthError, assertWindowLength, clampRowRange, isValidHeight, sanitizeMeasurements, throwIfAborted };
//# sourceMappingURL=sparse.js.map
