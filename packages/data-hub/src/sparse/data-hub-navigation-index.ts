/**
 * P04-S2 — Data-hub navigation index over a loaded {@link NavProjectionData}.
 *
 * Two faces:
 *  - {@link DataHubNavigationIndex} — the richer, data-hub-native API: resolves navigation
 *    TARGETS (key + row offset + option ordinal), exposes counts, and can locate a key. This is
 *    the real capability (directive Step 3); it is NOT part of the frozen P04-S1 interface.
 *  - {@link toP04S1NavigationIndex} — an adapter projecting it onto the FROZEN P04-S1
 *    `NavigationIndex` (logical ROW indices) so the existing Core sparse controller consumes it
 *    unchanged. The P04-S1 contract therefore stays stable while the provider gains a richer
 *    internal index.
 *
 * All queries are O(1) or O(log n) over precomputed arrays — no predecessor enumeration.
 */

import type {
  DataHubNavigationTarget,
  DataHubNavCounts,
  NavProjectionData,
} from './nav-projection';
import {
  eligibleRank,
  seekEligibleFromRow,
  targetOf,
} from './nav-projection';
import type { NavigationIndex } from './spi';

export class DataHubNavigationIndex {
  /** Reverse map key → ordinal, built lazily on first `locateKey` (O(N) once, then O(1)). */
  private keyToOrdinal: Map<string, number> | null = null;

  constructor(private readonly p: NavProjectionData) {}

  /** Exact counts for the projection. */
  getCounts(): DataHubNavCounts {
    return {
      totalRows: this.p.totalRows,
      totalOptions: this.p.totalOptions,
      eligibleOptions: this.p.eligibleOptions,
    };
  }

  /** First eligible (selectable) option in visual order, or null. O(1). */
  firstEligible(): DataHubNavigationTarget | null {
    if (this.p.eligibleOptions === 0) return null;
    return targetOf(this.p, this.p.eligibleOrdinals[0]);
  }

  /** Last eligible option in visual order, or null. O(1). */
  lastEligible(): DataHubNavigationTarget | null {
    if (this.p.eligibleOptions === 0) return null;
    const last = this.p.eligibleOrdinals[this.p.eligibleOptions - 1];
    return targetOf(this.p, last);
  }

  /** First eligible option strictly after the given option ordinal, or null. O(log n). */
  nextEligibleAfter(ordinal: number): DataHubNavigationTarget | null {
    const rank = eligibleRank(this.p, ordinal);
    // If `ordinal` is eligible, next is rank+1; if not eligible, the insertion point is the
    // first eligible ordinal strictly greater than `ordinal`.
    const startRank = rank >= 0 ? rank + 1 : insertionRank(this.p, ordinal);
    if (startRank >= this.p.eligibleOptions) return null;
    return targetOf(this.p, this.p.eligibleOrdinals[startRank]);
  }

  /** Last eligible option strictly before the given option ordinal, or null. O(log n). */
  previousEligibleBefore(ordinal: number): DataHubNavigationTarget | null {
    const rank = eligibleRank(this.p, ordinal);
    const endRank = rank >= 0 ? rank - 1 : insertionRank(this.p, ordinal) - 1;
    if (endRank < 0) return null;
    return targetOf(this.p, this.p.eligibleOrdinals[endRank]);
  }

  /**
   * Nearest eligible option at/after (`forward`) or at/before (`backward`) a visual ROW.
   * Used by the P04-S1 adapter, which speaks in logical rows (headers counted).
   */
  seekFromRow(
    row: number,
    direction: 'forward' | 'backward',
    includeCurrent: boolean,
  ): DataHubNavigationTarget | null {
    return seekEligibleFromRow(this.p, row, direction, includeCurrent);
  }

  /** Locate a key → target (key + row + ordinal), or null when absent. O(1) after first call. */
  locateKey(key: string): DataHubNavigationTarget | null {
    let map = this.keyToOrdinal;
    if (!map) {
      map = new Map<string, number>();
      const keys = this.p.keysByOrdinal;
      for (let o = 0; o < keys.length; o += 1) {
        // First occurrence wins (keys are unique per revision at publish time).
        if (!map.has(keys[o])) map.set(keys[o], o);
      }
      this.keyToOrdinal = map;
    }
    const ord = map.get(key);
    if (ord === undefined) return null;
    return targetOf(this.p, ord);
  }

  /** Option ordinal occupying a given visual row, or null if the row is a header / empty. */
  ordinalAtRow(row: number): number | null {
    const rows = this.p.visualRowByOrdinal;
    let lo = 0;
    let hi = rows.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid] === row) return mid;
      if (rows[mid] < row) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  /** The projection (for tests/inspection). */
  projection(): NavProjectionData {
    return this.p;
  }

  /** Key at an ordinal. */
  keyAtOrdinal(ordinal: number): string {
    return this.p.keysByOrdinal[ordinal];
  }
}

/**
 * Adapter to the FROZEN P04-S1 `NavigationIndex` (logical ROW indices for eligible options).
 * Semantics per the P04-S1 contract:
 *  - `firstSelectable`/`lastSelectable` → row index of first/last ELIGIBLE option;
 *  - `nextSelectable(optionIndex)` → row of the next ELIGIBLE option STRICTLY AFTER optionIndex;
 *  - `previousSelectable(optionIndex)` → row of the previous ELIGIBLE option STRICTLY BEFORE.
 *    `optionIndex` is an option ORDINAL (matching `ViewportRow.optionIndex`), not a row.
 */
export function toP04S1NavigationIndex(index: DataHubNavigationIndex): NavigationIndex {
  const p = index.projection();
  return {
    async firstSelectable(): Promise<number | null> {
      const t = index.firstEligible();
      return t ? t.rowOffset : null;
    },
    async lastSelectable(): Promise<number | null> {
      const t = index.lastEligible();
      return t ? t.rowOffset : null;
    },
    async nextSelectable(optionIndex: number): Promise<number | null> {
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= p.totalOptions) {
        return null;
      }
      const t = index.nextEligibleAfter(optionIndex);
      return t ? t.rowOffset : null;
    },
    async previousSelectable(optionIndex: number): Promise<number | null> {
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= p.totalOptions) {
        return null;
      }
      const t = index.previousEligibleBefore(optionIndex);
      return t ? t.rowOffset : null;
    },
  };
}

/** First rank (position in `eligibleOrdinals`) whose ordinal is strictly greater than `ordinal`. */
function insertionRank(p: NavProjectionData, ordinal: number): number {
  const arr = p.eligibleOrdinals;
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= ordinal) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
