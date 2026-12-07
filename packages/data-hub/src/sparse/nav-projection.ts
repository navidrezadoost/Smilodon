/**
 * P04-S2 — Compact navigation projection (Worker-owned representation).
 *
 * A projection is a *prepared*, query-configuration-specific view of one published revision
 * that lets the sparse provider answer navigation (Home/End/arrow) and deep ordinal→row
 * resolution WITHOUT scanning or transferring the full dataset.
 *
 * Design (directive Step 3):
 *  - Internal **ordinals** are dense 0-based integers into `order`, a `Uint32Array` of
 *    *source indices* (position in the key-sorted record stream). `Uint32Array` is used only
 *    for these numeric positions — NEVER for arbitrary application primary keys.
 *  - The relationship ordinal ⇄ stable key is a **key table** (chunked strings) owned by the
 *    projection, so a `Uint32Array` ordinal maps to a real `OptionKey` without storing keys
 *    in the typed array.
 *  - **Eligibility** is a `Uint8Array` mask parallel to `order` (1 = eligible, 0 = disabled or
 *    filtered out). Group headers are not in `order` at all; `groupHeaders` records the logical
 *    ROW offset of each header and `headerForOrdinal[o]` the header index that precedes ordinal o.
 *  - `visualRowByOrdinal: Uint32Array` maps ordinal → logical row index (headers counted); its
 *    inverse `ordinalByVisualRow` is a sparse map (only option rows have ordinals).
 *  - A compact **precomputed eligibility ladder** (`eligibleRanks` + `eligibleOrdinals`) supports
 *    O(1) `firstEligible`/`lastEligible` and O(log k) `seekEligible`.
 *
 * Everything here is pure data + pure functions; it is built once (lazily) and serialized into
 * the additive `nav` object store as transferable-friendly arrays.
 */

/** Wire/serialized form persisted in the `nav` store and transferred Worker↔Main. */
export interface NavProjectionData {
  /** Schema tag for forward compatibility. */
  readonly v: 1;
  /** Dataset revision this projection pins. */
  readonly revision: number;
  /** Query fingerprint (filter/sort/group/selected-first/open-time presentation). */
  readonly fingerprint: string;
  /** Total options (ordinals). */
  readonly totalOptions: number;
  /** Total logical rows including group headers. */
  readonly totalRows: number;
  /** Eligible (selectable, not filtered) option count. */
  readonly eligibleOptions: number;
  /** Number of group headers. */
  readonly groupCount: number;
  /**
   * Source indices in final visual order (ordinal → source index). Length === totalOptions.
   * NOTE: this array is NOT the key table; keys are resolved separately.
   */
  readonly order: Uint32Array;
  /**
   * Option keys in ordinal order (ordinal → stable key). Parallel to `order`. This is the
   * key table that lets a dense ordinal refer to a real application primary key.
   */
  readonly keysByOrdinal: readonly string[];
  /** Eligibility mask (ordinal → 1 eligible / 0 not). Length === totalOptions. */
  readonly eligibility: Uint8Array;
  /** Sorted ordinals that are eligible; supports rank queries. Length === eligibleOptions. */
  readonly eligibleOrdinals: Uint32Array;
  /** Logical row index for each option ordinal (headers counted). */
  readonly visualRowByOrdinal: Uint32Array;
  /**
   * Logical row offset of each group header, in ascending order. A row index equal to one of
   * these is a header row (never selectable).
   */
  readonly groupHeaderRows: Uint32Array;
  /** Group key per header row (parallel to `groupHeaderRows`). */
  readonly groupKeys: readonly string[];
}

/** A resolved navigation target (richer than the P04-S1 row-index form). */
export interface DataHubNavigationTarget {
  readonly key: string;
  readonly rowOffset: number;
  readonly optionOrdinal: number;
}

/** Counts surfaced by the richer data-hub navigation index. */
export interface DataHubNavCounts {
  readonly totalRows: number;
  readonly totalOptions: number;
  readonly eligibleOptions: number;
}

/** True if `row` is a group-header row within this projection. */
export function isHeaderRow(p: NavProjectionData, row: number): boolean {
  const rows = p.groupHeaderRows;
  let lo = 0;
  let hi = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = rows[mid];
    if (v === row) return true;
    if (v < row) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

/** Rank (position in `eligibleOrdinals`) of an eligible ordinal, or -1 if not eligible. */
export function eligibleRank(p: NavProjectionData, ordinal: number): number {
  if (ordinal < 0 || ordinal >= p.totalOptions) return -1;
  if (p.eligibility[ordinal] !== 1) return -1;
  // Count eligible ordinals strictly less than `ordinal` via binary search on the ladder.
  const arr = p.eligibleOrdinals;
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < ordinal) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Build a `NavigationTarget` from an option ordinal (assumes ordinal is valid + eligible). */
export function targetOf(p: NavProjectionData, ordinal: number): DataHubNavigationTarget {
  return {
    key: p.keysByOrdinal[ordinal],
    rowOffset: p.visualRowByOrdinal[ordinal],
    optionOrdinal: ordinal,
  };
}

/**
 * First eligible option at or before/after a source row, in visual-row space.
 *
 * `fromRow` is a logical row index. `includeCurrent` treats a row that is itself an eligible
 * option row as a candidate. Group headers and ineligible options are skipped. Returns null when
 * no eligible option exists in the requested direction.
 */
export function seekEligibleFromRow(
  p: NavProjectionData,
  fromRow: number,
  direction: 'forward' | 'backward',
  includeCurrent: boolean,
): DataHubNavigationTarget | null {
  if (p.eligibleOptions === 0) return null;
  // Resolve the nearest eligible ordinal by visual row, using visualRowByOrdinal (monotonic in
  // ordinal because the final order is the visual order for options).
  const ord = ordinalNearestRow(p, fromRow, direction, includeCurrent);
  return ord === null ? null : targetOf(p, ord);
}

/**
 * Binary search over `visualRowByOrdinal` (strictly increasing across ordinals). Returns the
 * eligible ordinal nearest `fromRow` in `direction`, honoring `includeCurrent`.
 */
function ordinalNearestRow(
  p: NavProjectionData,
  fromRow: number,
  direction: 'forward' | 'backward',
  includeCurrent: boolean,
): number | null {
  const rows = p.visualRowByOrdinal;
  const n = rows.length;
  if (n === 0) return null;
  // lowerBound: first ordinal whose row >= fromRow.
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid] < fromRow) lo = mid + 1;
    else hi = mid;
  }
  let start: number;
  if (direction === 'forward') {
    start = lo;
    // If the row at `lo` is an OPTION row equal to fromRow and !includeCurrent, step past it.
    if (!includeCurrent && start < n && rows[start] === fromRow) start += 1;
    for (let o = start; o < n; o += 1) if (p.eligibility[o] === 1) return o;
    return null;
  }
  // backward: greatest ordinal whose row <= fromRow.
  let idx = lo - 1;
  if (!includeCurrent && idx >= 0 && rows[idx] === fromRow) idx -= 1;
  // But `lo-1` may point at an option row whose visual row equals fromRow only if fromRow is an
  // option row; header rows have no ordinal so this naturally skips them.
  for (let o = idx; o >= 0; o -= 1) if (p.eligibility[o] === 1) return o;
  return null;
}

/** Locate a key by ordinal table (linear hash-free binary search over the ordinal→key map). */
export function locateKeyInProjection(p: NavProjectionData, key: string): DataHubNavigationTarget | null {
  // keysByOrdinal is in ordinal order, not key order, so a direct scan would be O(n). Instead,
  // callers should use the persisted reverse index; this is a guarded fallback.
  for (let o = 0; o < p.keysByOrdinal.length; o += 1) {
    if (p.keysByOrdinal[o] === key) {
      return { key, rowOffset: p.visualRowByOrdinal[o], optionOrdinal: o };
    }
  }
  return null;
}
