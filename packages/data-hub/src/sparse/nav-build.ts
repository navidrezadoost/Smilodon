/**
 * P04-S2 — Navigation projection builder (pure, Worker-friendly).
 *
 * Turns the ORDERED record stream of one published revision (keys in source order — the store
 * yields `optionKey` lexicographic order per `readPage`) plus the effective query configuration
 * into a compact {@link NavProjectionData}.
 *
 * Pipeline (one pass over the order; cost O(N) for order/eligibility, payed once per snapshot
 * build — we do NOT claim O(1)/O(log N) construction):
 *   1. Filter the source order by an optional `filter` (query text → keep predicate).
 *   2. Apply selected-first ordering WITHIN groups when grouped, or globally when flat
 *      (selected options are promoted but never leave their group).
 *   3. Insert group headers when grouped (structural rows, never options).
 *   4. Compute eligibility (disabled options + filtered-out already excluded).
 *   5. Build the eligibility ladder + visual-row map + header rows.
 *
 * NOTE: because records are only ever produced by iteration, the provider materializes key
 * strings for the query's matching set — this is the unavoidable per-snapshot cost. It is
 * measured (Step 9), reported honestly, and is the reason a build policy exists.
 */

import type { NavProjectionData } from './nav-projection';

/** A record in source order (key + payload) as read from the published revision. */
export interface SourceRecord {
  readonly key: string;
  readonly value: unknown;
}

/** Configuration that a projection is pinned to (also hashed into its fingerprint). */
export interface NavBuildConfig {
  /** Query text (empty = whole dataset). Used by `filter` to build the matching set. */
  readonly query: string;
  /** Keep predicate over (key, value); default keep all. Filtered-out options are NOT eligible. */
  readonly filter?: (record: SourceRecord) => boolean;
  /** Disabled predicate over the SOURCE option (key + value). Disabled options ARE rows but ineligible. */
  readonly isDisabled?: (record: SourceRecord) => boolean;
  /** Group key derived from a source record; unset = flat (no headers). */
  readonly groupOf?: (record: SourceRecord) => string;
  /** Selected-first key set (ordering only; never persisted as selection truth). */
  readonly selectedFirst?: ReadonlySet<string>;
  /** Stable fingerprint (revision + effective config). Stored verbatim. */
  readonly fingerprint: string;
  /** Revision pinned. Stored verbatim. */
  readonly revision: number;
}

/** Deterministic fingerprint of an effective query configuration (for nav-key uniqueness). */
export function fingerprintOf(cfg: {
  query: string;
  grouping: string;
  selectedFirst: ReadonlySet<string>;
  sortKey: string;
  presentation: string;
}): string {
  // Selected-first set contributes sorted keys so two selects with different sets never share a row.
  const sel = [...cfg.selectedFirst].sort();
  const raw = JSON.stringify({
    q: cfg.query ?? '',
    g: cfg.grouping ?? '',
    s: sel,
    o: cfg.sortKey ?? '',
    p: cfg.presentation ?? '',
  });
  return fnv1a32Hex(raw);
}

/** Small, stable 32-bit FNV-1a hash (hex) — mirrors data-hub integrity for consistency. */
export function fnv1a32Hex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build a navigation projection from the ordered source records.
 *
 * `records` MUST already be in the query's source order (the provider streams them in key order;
 * an explicit sort, if any, is applied by the provider before this call).
 */
export function buildNavProjection(
  records: Iterable<SourceRecord>,
  cfg: NavBuildConfig,
): NavProjectionData {
  // 1) Materialize the matching set in source order, remembering disabled flags.
  const matched: SourceRecord[] = [];
  const disabledByKey = new Map<string, boolean>();
  for (const rec of records) {
    if (cfg.filter && !cfg.filter(rec)) continue; // filtered-out: not a row at all
    matched.push(rec);
    if (cfg.isDisabled) disabledByKey.set(rec.key, cfg.isDisabled(rec));
  }

  const totalOptions = matched.length;
  const grouping = cfg.groupOf !== undefined;
  const selectedFirst = cfg.selectedFirst;

  // 2) Determine the FINAL option order (ordinal order).
  //    - Flat: selected first globally, then the rest (both in source order).
  //    - Grouped: group boundaries follow SOURCE order; within each group, selected first.
  const orderSourceIdx: number[] = []; // source index into `matched` per ordinal
  const headerGroups: string[] = []; // group key per header, in header order
  // Map header sequence index -> ordinal boundary (the ordinal that the header precedes).
  const headerBeforeOrdinal: number[] = [];

  if (!grouping) {
    const sel: number[] = [];
    const rest: number[] = [];
    for (let i = 0; i < matched.length; i += 1) {
      if (selectedFirst && selectedFirst.has(matched[i].key)) sel.push(i);
      else rest.push(i);
    }
    orderSourceIdx.push(...sel, ...rest);
  } else {
    const groupOf = cfg.groupOf!;
    let groupStart = 0;
    let currentGroup: string | null = null;
    const flushGroup = (end: number, groupKey: string) => {
      headerBeforeOrdinal.push(orderSourceIdx.length);
      headerGroups.push(groupKey);
      const sel: number[] = [];
      const rest: number[] = [];
      for (let i = groupStart; i < end; i += 1) {
        if (selectedFirst && selectedFirst.has(matched[i].key)) sel.push(i);
        else rest.push(i);
      }
      orderSourceIdx.push(...sel, ...rest);
    };
    for (let i = 0; i < matched.length; i += 1) {
      const g = groupOf(matched[i]);
      if (currentGroup === null) {
        currentGroup = g;
        groupStart = i;
      } else if (g !== currentGroup) {
        flushGroup(i, currentGroup);
        currentGroup = g;
        groupStart = i;
      }
    }
    if (currentGroup !== null) flushGroup(matched.length, currentGroup);
  }

  // 3) Assign ordinals, keys, eligibility, visual rows.
  const order = new Uint32Array(totalOptions); // ordinal -> source index into matched
  const keysByOrdinal: string[] = new Array(totalOptions);
  const eligibility = new Uint8Array(totalOptions);
  const visualRowByOrdinal = new Uint32Array(totalOptions);
  const groupHeaderRows: number[] = [];
  const groupKeys: string[] = [];

  // Determine which header sits before which ordinal. When flat there are none.
  // Map: ordinal -> header sequence index for O(1) row accounting.
  const headersByBefore = new Map<number, number>();
  if (grouping) {
    for (let h = 0; h < headerBeforeOrdinal.length; h += 1) {
      headersByBefore.set(headerBeforeOrdinal[h], h);
    }
  }

  let row = 0;
  let eligibleCount = 0;
  const eligibleOrdinals: number[] = [];

  for (let o = 0; o < totalOptions; o += 1) {
    // Insert a header BEFORE this ordinal if one is scheduled here.
    const hIdx = grouping ? headersByBefore.get(o) : undefined;
    if (hIdx !== undefined) {
      groupHeaderRows.push(row);
      groupKeys.push(headerGroups[hIdx]);
      row += 1;
    }
    const srcIdx = orderSourceIdx[o];
    order[o] = srcIdx;
    keysByOrdinal[o] = matched[srcIdx].key;
    const disabled = disabledByKey.get(matched[srcIdx].key) === true;
    eligibility[o] = disabled ? 0 : 1;
    if (!disabled) {
      eligibleCount += 1;
      eligibleOrdinals.push(o);
    }
    visualRowByOrdinal[o] = row;
    row += 1;
  }
  // A trailing header cannot occur (headers precede group members), so `row` is totalRows.

  return {
    v: 1,
    revision: cfg.revision,
    fingerprint: cfg.fingerprint,
    totalOptions,
    totalRows: row,
    eligibleOptions: eligibleCount,
    groupCount: groupKeys.length,
    order,
    keysByOrdinal,
    eligibility,
    eligibleOrdinals: Uint32Array.from(eligibleOrdinals),
    visualRowByOrdinal,
    groupHeaderRows: Uint32Array.from(groupHeaderRows),
    groupKeys,
  };
}
