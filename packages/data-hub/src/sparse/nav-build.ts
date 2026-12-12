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
 *
 * This is the SYNCHRONOUS facade. It is O(N) and runs to completion on the calling thread, so a
 * main-thread caller that must stay responsive should use {@link buildNavProjectionOffThread}
 * instead (which either runs in a Worker or yields between chunks). Both paths share the exact
 * same phase implementations in {@link runBuild}, guaranteeing identical output.
 */
export function buildNavProjection(
  records: Iterable<SourceRecord>,
  cfg: NavBuildConfig,
): NavProjectionData {
  return runBuild(Array.isArray(records) ? records : Array.from(records), cfg);
}

/**
 * Phase-sliced projection builder: the SAME algorithm as {@link buildNavProjection} but split into
 * resumable steps so it can be cooperatively scheduled (yield to the event loop between slices of
 * the record array) without ever changing its output. `records` must be an array (materialized
 * upstream by streaming — the streaming itself is already async and non-blocking).
 *
 * `sliceSize` bounds how many source records are processed per synchronous step. Smaller slices
 * mean shorter per-task work (smaller Long Tasks) at the cost of more scheduling overhead.
 */
export interface PhasedBuild {
  /** Advance one slice; returns true when the build is complete. */
  step(sliceSize: number): boolean;
  /** The finished projection (valid only once `step` returned true). */
  result(): NavProjectionData;
  /** Fraction [0,1] of source-work completed (for progress UIs). */
  progress(): number;
}

export function createPhasedBuild(records: readonly SourceRecord[], cfg: NavBuildConfig): PhasedBuild {
  return new BuildPhases(records, cfg);
}

/**
 * Internal phase machine shared by the synchronous facade and the phased/off-thread build.
 * Phases: FILTER (over records) → ORDER (group/select partition) → ASSIGN (ordinal ladder).
 * Each phase is resumable at a record boundary so we never hold the whole pass synchronously.
 */
function runBuild(records: readonly SourceRecord[], cfg: NavBuildConfig): NavProjectionData {
  const phases = new BuildPhases(records, cfg);
  // Finish everything in one synchronous pass (the facade's contract).
  while (!phases.step(Number.MAX_SAFE_INTEGER)) {
    /* run to completion */
  }
  return phases.result();
}

type BuildPhase = 'filter' | 'order' | 'assign' | 'done';

class BuildPhases implements PhasedBuild {
  private readonly records: readonly SourceRecord[];
  private readonly cfg: NavBuildConfig;

  private phase: BuildPhase = 'filter';
  private cursor = 0;
  private readonly total: number;

  // filter phase state
  private readonly matched: SourceRecord[] = [];
  private readonly disabledByKey = new Map<string, boolean>();

  // order phase state
  private readonly orderSourceIdx: number[] = [];
  private readonly headerGroups: string[] = [];
  private readonly headerBeforeOrdinal: number[] = [];

  // group partition cursor (order phase)
  private groupStart = 0;
  private currentGroup: string | null = null;
  private grouping: boolean;

  // Resumable selected-first emitter state (order phase). Bounded ordering construction means the
  // partition [rangeStart, rangeEnd) is emitted over MULTIPLE steps without reordering: `emitPass`
  // is the sub-pass (0 = selected keys, 1 = unselected) and `emitPos` the position within it. This
  // replaces the former single-shot `appendOrderedIndices(0, N)` which processed a whole (possibly
  // dataset-sized) range in one step. When not emitting, `emitPass === -1`.
  private emitActive = false;
  private emitPass = 0;
  private emitPos = 0;
  private emitStart = 0;
  private emitEnd = 0;
  /** Working budget left in the CURRENT synchronous step (reset each `stepOrder`). */
  private orderBudget = 0;

  // assign phase state
  private ord = 0;
  private row = 0;
  private eligibleCount = 0;
  private order!: Uint32Array;
  private keysByOrdinal!: string[];
  private eligibility!: Uint8Array;
  private visualRowByOrdinal!: Uint32Array;
  private readonly groupHeaderRows: number[] = [];
  private readonly groupKeys: string[] = [];
  private readonly eligibleOrdinals: number[] = [];
  private headersByBefore!: Map<number, number>;
  /** Cursor into `headerBeforeOrdinal` while folding header-map construction into `stepAssign`. */
  private headerPtr = 0;
  private resultData: NavProjectionData | null = null;
  private orderInitialized = false;

  constructor(records: readonly SourceRecord[], cfg: NavBuildConfig) {
    this.records = records;
    this.cfg = cfg;
    this.total = records.length;
    this.grouping = cfg.groupOf !== undefined;
  }

  step(sliceSize: number): boolean {
    const slice = Math.max(1, Math.trunc(sliceSize)) || 1;
    const phase = this.phase;
    if (phase === 'done') return true;
    if (phase === 'filter') {
      const end = Math.min(this.total, this.cursor + slice);
      for (; this.cursor < end; this.cursor += 1) {
        const rec = this.records[this.cursor];
        if (this.cfg.filter && !this.cfg.filter(rec)) continue;
        this.matched.push(rec);
        if (this.cfg.isDisabled) this.disabledByKey.set(rec.key, this.cfg.isDisabled(rec));
      }
      if (this.cursor >= this.total) {
        this.phase = 'order';
        this.cursor = 0; // reset for the order phase, which walks `matched`
      }
    } else if (phase === 'order') {
      this.stepOrder(slice);
    } else if (phase === 'assign') {
      this.stepAssign(slice);
    }
    return this.phase === 'done';
  }

  progress(): number {
    if (this.phase === 'done') return 1;
    // Weight each phase by its share of work.
    const filterShare = this.total === 0 ? 0 : this.cursor / this.total;
    if (this.phase === 'filter') return filterShare * 0.5;
    if (this.phase === 'order') {
      const n = this.matched.length;
      if (n === 0) return 0.75;
      // Flat: emission visits each index twice (selected pass, then unselected pass).
      // Grouped: group scan progress dominates; emission resumption is short-lived.
      const done = this.grouping
        ? this.cursor / n
        : (this.emitStart + Math.min(this.emitPos, this.emitEnd) + (this.emitPass === 1 ? 0 : this.emitEnd - this.emitStart)) / (2 * n);
      return 0.5 + 0.25 * Math.min(1, Math.max(0, done));
    }
    const n = this.matched.length;
    return 0.75 + (n === 0 ? 0.25 : (this.ord / n) * 0.25);
  }

  result(): NavProjectionData {
    if (!this.resultData) throw new Error('build not complete');
    return this.resultData;
  }

  // --- order phase -----------------------------------------------------------

  /**
   * Order phase, bounded by `slice`. Produces the exact same `orderSourceIdx` / header metadata as
   * the original single-pass algorithm, but consumes at most ~`slice` units of work per call and
   * RESUMES across calls:
   *
   *  - Flat: the whole `[0, matched.length)` range is emitted selected-first, resuming the
   *    selected/unselected sub-passes across steps (a 250k selection is never processed at once).
   *  - Grouped: groups are scanned within the budget; a group boundary finalizes the previous
   *    group (its header recorded exactly once) and its range is emitted selected-first, resuming
   *    across steps. A SINGLE giant group is therefore emitted in bounded chunks; MANY small groups
   *    are scanned only until the budget is spent, not all at once.
   *
   * When the entire order phase is done, {@link beginAssign} transitions to the assign phase.
   * Item (SM-200-R1 §2) — this consumes the slice budget that the previous `stepOrder(_slice)`
   * ignored.
   */
  private stepOrder(slice: number): void {
    this.orderBudget = Math.max(1, Math.trunc(slice)) || 1;
    if (!this.grouping) {
      // Flat: one range [0, matched.length), emitted selected-first across steps.
      if (!this.orderInitialized) {
        this.orderInitialized = true;
        this.beginEmit(0, this.matched.length);
      }
      this.continueEmit();
      if (!this.emitActive) this.beginAssign();
      return;
    }
    const groupOf = this.cfg.groupOf!;
    // Resume any in-progress group emission first.
    this.continueEmit();
    while (!this.emitActive && this.orderBudget > 0) {
      if (this.cursor < this.matched.length) {
        // Bounded group scan: spend one budget unit per record examined.
        const g = groupOf(this.matched[this.cursor]);
        this.orderBudget -= 1;
        this.cursor += 1;
        if (this.currentGroup === null) {
          this.currentGroup = g;
          this.groupStart = this.cursor - 1;
        } else if (g !== this.currentGroup) {
          // Boundary at `this.cursor - 1`: finalize the just-closed group [groupStart, boundary),
          // then open the next group starting at `boundary`.
          const boundary = this.cursor - 1;
          this.openGroup(boundary, this.currentGroup, this.groupStart);
          this.currentGroup = g;
          this.groupStart = boundary;
          this.continueEmit();
        }
      } else {
        // End of stream: finalize the last open group (if any), then assign.
        if (this.currentGroup !== null) {
          this.openGroup(this.matched.length, this.currentGroup, this.groupStart);
          this.currentGroup = null;
          this.continueEmit();
        }
        if (!this.emitActive) this.beginAssign();
        return;
      }
    }
    // Budget exhausted mid-scan or mid-emit: resume on the next step.
    if (!this.emitActive && this.cursor >= this.matched.length && this.currentGroup === null) {
      this.beginAssign();
    }
  }

  /** Record a group's header (once) and start emitting its [start, end) range selected-first. */
  private openGroup(end: number, groupKey: string, start: number): void {
    this.headerBeforeOrdinal.push(this.orderSourceIdx.length);
    this.headerGroups.push(groupKey);
    this.beginEmit(start, end);
  }

  /** Begin a selected-first emission over `matched[start, end)`. */
  private beginEmit(start: number, end: number): void {
    this.emitActive = true;
    this.emitPass = 0;
    this.emitPos = start;
    this.emitStart = start;
    this.emitEnd = end;
  }

  /**
   * Continue the active emission, spending at most `orderBudget` units (one unit per examined
   * source index), resuming across calls with byte-for-byte identical output. Emits selected keys
   * (pass 0) first, then the unselected (pass 1), each in source order.
   */
  private continueEmit(): void {
    if (!this.emitActive) return;
    const selectedFirst = this.cfg.selectedFirst;
    while (this.orderBudget > 0) {
      if (this.emitPass === 0) {
        if (this.emitPos >= this.emitEnd) {
          // Selected pass complete: restart at range start for the unselected pass.
          this.emitPass = 1;
          this.emitPos = this.emitStart;
          continue;
        }
        const i = this.emitPos;
        this.emitPos += 1;
        this.orderBudget -= 1;
        if (selectedFirst && selectedFirst.has(this.matched[i].key)) this.orderSourceIdx.push(i);
      } else {
        if (this.emitPos >= this.emitEnd) {
          this.emitActive = false;
          return;
        }
        const i = this.emitPos;
        this.emitPos += 1;
        this.orderBudget -= 1;
        if (!(selectedFirst && selectedFirst.has(this.matched[i].key))) this.orderSourceIdx.push(i);
      }
    }
    // Budget spent but emission incomplete: resume on the next step.
  }

  // --- assign phase ----------------------------------------------------------

  /**
   * Enter the assign phase. Header-lookup map construction is NOT done here (it could be
   * dataset-sized when there are many groups) — it is folded into the bounded {@link stepAssign}
   * pass so no dataset-sized synchronous operation runs outside the slice budget.
   */
  private beginAssign(): void {
    const totalOptions = this.matched.length;
    this.order = new Uint32Array(totalOptions);
    this.keysByOrdinal = new Array(totalOptions);
    this.eligibility = new Uint8Array(totalOptions);
    this.visualRowByOrdinal = new Uint32Array(totalOptions);
    this.headersByBefore = new Map();
    this.headerPtr = 0;
    this.ord = 0;
    this.row = 0;
    this.phase = 'assign';
    if (totalOptions === 0) this.finishAssign();
  }

  private stepAssign(slice: number): void {
    const totalOptions = this.matched.length;
    const end = Math.min(totalOptions, this.ord + Math.max(1, slice));
    // Fold the bounded header-lookup map construction into this pass: for every option ordinal we
    // visit, record any header that precedes it. Total work across the phase is O(totalOptions +
    // headers), all inside the slice budget.
    if (this.grouping) {
      let h = this.headerPtr;
      for (; this.ord < end; this.ord += 1) {
        const o = this.ord;
        // Headers before `o` are exactly those whose before-ordinal pointer is <= o.
        while (h < this.headerBeforeOrdinal.length && this.headerBeforeOrdinal[h] <= o) {
          this.headersByBefore.set(this.headerBeforeOrdinal[h], h);
          h += 1;
        }
        const hIdx = this.headersByBefore.get(o);
        if (hIdx !== undefined) {
          this.groupHeaderRows.push(this.row);
          this.groupKeys.push(this.headerGroups[hIdx]);
          this.row += 1;
        }
        const srcIdx = this.orderSourceIdx[o];
        this.order[o] = srcIdx;
        this.keysByOrdinal[o] = this.matched[srcIdx].key;
        const disabled = this.disabledByKey.get(this.matched[srcIdx].key) === true;
        this.eligibility[o] = disabled ? 0 : 1;
        if (!disabled) {
          this.eligibleCount += 1;
          this.eligibleOrdinals.push(o);
        }
        this.visualRowByOrdinal[o] = this.row;
        this.row += 1;
      }
      this.headerPtr = h;
    } else {
      for (; this.ord < end; this.ord += 1) {
        const o = this.ord;
        const srcIdx = this.orderSourceIdx[o];
        this.order[o] = srcIdx;
        this.keysByOrdinal[o] = this.matched[srcIdx].key;
        const disabled = this.disabledByKey.get(this.matched[srcIdx].key) === true;
        this.eligibility[o] = disabled ? 0 : 1;
        if (!disabled) {
          this.eligibleCount += 1;
          this.eligibleOrdinals.push(o);
        }
        this.visualRowByOrdinal[o] = this.row;
        this.row += 1;
      }
    }
    if (this.ord >= totalOptions) this.finishAssign();
  }

  private finishAssign(): void {
    this.resultData = {
      v: 1,
      revision: this.cfg.revision,
      fingerprint: this.cfg.fingerprint,
      totalOptions: this.matched.length,
      totalRows: this.row,
      eligibleOptions: this.eligibleCount,
      groupCount: this.groupKeys.length,
      order: this.order ?? new Uint32Array(0),
      keysByOrdinal: this.keysByOrdinal ?? [],
      eligibility: this.eligibility ?? new Uint8Array(0),
      eligibleOrdinals: Uint32Array.from(this.eligibleOrdinals),
      visualRowByOrdinal: this.visualRowByOrdinal ?? new Uint32Array(0),
      groupHeaderRows: Uint32Array.from(this.groupHeaderRows),
      groupKeys: this.groupKeys,
    };
    this.phase = 'done';
  }
}
