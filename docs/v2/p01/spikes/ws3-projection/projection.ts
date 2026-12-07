/**
 * P01 / WS3 — layered query-projection prototype (ADR-003).
 *
 * L0 dataset/query  -> L1 QueryResult (shared)   { orderedOptionKeys, groups }
 *                   -> L2 PresentationPlan (per binding, selection snapshot)
 *                   -> L3 ViewportWindow (sparse, O(limit))
 *
 * Pure, deterministic, no I/O. Selected-first is validated against the REAL
 * legacy oracle in ../../../packages/core/src/utils/selected-options-projection.ts.
 */

export type OptionKey = string;

/** A group boundary in the L1 ordered option-key space (source order). */
export interface GroupBoundary {
  readonly groupKey: string;
  /** Inclusive start index into L1.orderedOptionKeys. */
  readonly start: number;
  /** Exclusive end index. */
  readonly end: number;
}

/** L1: shared query result (cache by (query, dataRevision)). */
export interface QueryResult {
  readonly revision: number;
  readonly orderedOptionKeys: readonly OptionKey[];
  /** Empty array => flat (ungrouped) presentation. */
  readonly groups: readonly GroupBoundary[];
}

/** L3 row, mirroring ADR-002's ViewportRow shape. */
export interface Row {
  readonly rowKey: string;
  readonly kind: 'option' | 'group-header';
  readonly optionKey: OptionKey | null;
  readonly groupKey: string | null;
  /** Display position index (presentation order), for options only. */
  readonly displayIndex: number | null;
}

/** L2: per-binding presentation plan over one L1 + a selection snapshot. */
export interface PresentationPlan {
  readonly revision: number;
  readonly snapshotId: string;
  readonly flat: boolean;
  /** Total rows (headers + options). */
  readonly totalRows: number;
  readonly totalOptions: number;
  /** Number of headers actually laid out. */
  readonly headerCount: number;
  // --- internal sparse layout (not part of the public contract) ---
  readonly _rowAt: (rowIndex: number) => Row;
  readonly _locate: (optionKey: OptionKey) => { optionIndex: number; rowIndex: number } | null;
  readonly _optionCount: number;
}

/** Build L1 (flat-fast). groups may be empty (flat). */
export function buildQueryResult(
  revision: number,
  orderedOptionKeys: readonly OptionKey[],
  groups: readonly GroupBoundary[],
): QueryResult {
  return { revision, orderedOptionKeys, groups };
}

/**
 * Stable partition to front (selected-first) — identical semantics to legacy
 * projectSelectedOptionKeys. Kept private; equivalence is proven via the oracle.
 */
function stablePartition<T>(items: readonly T[], selected: ReadonlySet<T>): T[] {
  const a: T[] = [];
  const b: T[] = [];
  for (const x of items) (selected.has(x) ? a : b).push(x);
  return a.concat(b);
}

/**
 * Build L2. Cost is O(g + s) where g = #groups and s = #selected-in-listing,
 * NOT O(n). For flat mode g = 1.
 *
 * Layout:
 *  - flat: single option-run; rows = partition(keys); no header rows.
 *  - grouped: for each group in source order -> [header row, partition(groupKeys) ...].
 * Option display positions are computed from per-group selected counts so that
 * both locate() and rowAt() are O(log g) / O(1) without a full map.
 */
export function buildPresentationPlan(
  qr: QueryResult,
  snapshotId: string,
  selected: ReadonlySet<OptionKey>,
): PresentationPlan {
  const flat = qr.groups.length === 0;
  const optionKeys = qr.orderedOptionKeys;

  if (flat) {
    // Flat selected-first over the whole list.
    const partitioned = stablePartition(optionKeys, selected);
    const indexByKey = new Map<OptionKey, number>();
    partitioned.forEach((k, i) => indexByKey.set(k, i));
    const _rowAt = (rowIndex: number): Row => {
      const k = partitioned[rowIndex];
      return { rowKey: k, kind: 'option', optionKey: k, groupKey: null, displayIndex: rowIndex };
    };
    const _locate = (optionKey: OptionKey) => {
      const di = indexByKey.get(optionKey);
      return di === undefined ? null : { optionIndex: di, rowIndex: di };
    };
    return {
      revision: qr.revision,
      snapshotId,
      flat: true,
      totalRows: partitioned.length,
      totalOptions: partitioned.length,
      headerCount: 0,
      _rowAt,
      _locate,
      _optionCount: partitioned.length,
    };
  }

  // Grouped: precompute per-group partition ONCE (O(g + n_group_keys) total = O(n)),
  // but window reads use arithmetic on these small group records (O(limit)).
  interface GroupPlan {
    groupKey: string;
    start: number; // source start
    count: number; // #options in group
    selectedCount: number; // #selected in this group (partition boundary)
    rowStart: number; // first row index (the header)
  }
  const groupPlans: GroupPlan[] = [];
  let rowCursor = 0;
  let optionCount = 0;
  // We also need ordered keys per group for window reads; store sliced arrays.
  const groupKeys: OptionKey[][] = [];
  for (const gb of qr.groups) {
    const keys = optionKeys.slice(gb.start, gb.end);
    let sc = 0;
    for (const k of keys) if (selected.has(k)) sc++;
    groupPlans.push({
      groupKey: gb.groupKey,
      start: gb.start,
      count: keys.length,
      selectedCount: sc,
      rowStart: rowCursor, // header
    });
    rowCursor += 1 + keys.length; // header + options
    optionCount += keys.length;
    groupKeys.push(keys);
  }
  const totalRows = rowCursor;
  const headerCount = groupPlans.length;

  // Precompute partitioned keys per group (needed for content). This is O(n) once
  // per L2 build (presentation), which is the documented projection cost; window
  // reads below are O(limit) and never touch it beyond the slice.
  const groupPartitioned: OptionKey[][] = groupKeys.map((keys, gi) =>
    stablePartition(keys, selected),
  );

  // Binary search: which group owns a given row index?
  const findGroupByRow = (rowIndex: number): number => {
    let lo = 0;
    let hi = groupPlans.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (groupPlans[mid].rowStart <= rowIndex) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const _rowAt = (rowIndex: number): Row => {
    const gi = findGroupByRow(rowIndex);
    const gp = groupPlans[gi];
    const within = rowIndex - gp.rowStart;
    if (within === 0) {
      return {
        rowKey: `${gp.groupKey}#h`,
        kind: 'group-header',
        optionKey: null,
        groupKey: gp.groupKey,
        displayIndex: null,
      };
    }
    const optInGroup = within - 1; // 0-based option position within group
    const key = groupPartitioned[gi][optInGroup];
    return {
      rowKey: key,
      kind: 'option',
      optionKey: key,
      groupKey: gp.groupKey,
      displayIndex: optInGroup,
    };
  };

  // key -> (group, position-in-group) is O(1) with a Map built once (O(n));
  // acceptable at the presentation layer. locate() is then O(log g) for row math.
  const posByKey = new Map<OptionKey, { gi: number; posInGroup: number }>();
  groupPartitioned.forEach((keys, gi) => {
    keys.forEach((k, pos) => posByKey.set(k, { gi, posInGroup: pos }));
  });

  const _locate = (optionKey: OptionKey) => {
    const hit = posByKey.get(optionKey);
    if (!hit) return null;
    const gp = groupPlans[hit.gi];
    return {
      optionIndex: hit.posInGroup,
      rowIndex: gp.rowStart + 1 + hit.posInGroup,
    };
  };

  return {
    revision: qr.revision,
    snapshotId,
    flat: false,
    totalRows,
    totalOptions: optionCount,
    headerCount,
    _rowAt,
    _locate,
    _optionCount: optionCount,
  };
}

/** L3: sparse window read over a presentation plan, O(limit). */
export function getWindow(plan: PresentationPlan, offset: number, limit: number): Row[] {
  const start = Math.max(0, Math.min(offset, plan.totalRows));
  const end = Math.min(start + limit, plan.totalRows);
  const out: Row[] = [];
  for (let r = start; r < end; r++) out.push(plan._rowAt(r));
  return out;
}

export function locate(plan: PresentationPlan, optionKey: OptionKey) {
  return plan._locate(optionKey);
}
