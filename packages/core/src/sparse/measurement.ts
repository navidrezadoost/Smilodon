/**
 * P04-S3 (W02) — Revision-aware measurement contract.
 *
 * Variable-height rows are measured in the BROWSER (via a ResizeObserver adapter, W05) and
 * must flow back into the core geometry subsystem in a controlled, batched way. This file
 * defines the ONLY public shape by which measurement enters core geometry:
 *
 *   - {@link RowMeasurement}   — one row's measured height, identified by a STABLE row key
 *                                (never a DOM node, never a positional index).
 *   - {@link MeasurementBatch} — a set of measurements stamped with the snapshot id AND the
 *                                layout generation they were taken under. A batch that does
 *                                not match the live snapshot / layout generation is STALE and
 *                                must be rejected wholesale.
 *   - {@link GeometryController} — the capability a geometry strategy exposes to receive
 *                                batches and answer the geometry queries the viewport needs.
 *
 * Design rules (P04-S3 W02 requirements 1–10):
 *   1. Identity is the stable row key (optionKey / group-header key), NOT the DOM node and
 *      NOT a positional index — DOM nodes are recycled, indices shift as measurement lands.
 *   2. A batch carries `snapshotId` + `layoutGeneration`; a controller MUST reject a batch
 *      whose snapshot or generation does not match the current one (no cross-snapshot leaks).
 *   3. Non-finite / zero / negative heights are rejected (invalid measurements never enter).
 *   4. Fractional pixel heights are preserved (sub-pixel layout is real).
 *   5. Group-header and option rows may have DISTINCT baseline estimates.
 *   6. Invalidation (font/width/density/renderer/policy change) bumps `layoutGeneration`,
 *      making any in-flight measurement batch stale.
 *   7. Unmounted rows keep their estimate (only measured rows carry corrections).
 *   8. Reporting measurements MUST NOT change selection, active key, or revision.
 *   9. Geometry state is bounded (one entry per measured-but-not-estimate row) and disposable.
 *  10. Measurement never triggers a full hydration / row materialization.
 *
 * This entry is opt-in and additive; the legacy render path is untouched.
 */
import type { QuerySnapshotId, SnapshotRevision, ViewportRow, ViewportRowKind } from './viewport-data-source.js';

/** One measured row height, keyed by the row's stable identity (not a DOM node). */
export interface RowMeasurement {
  /** Stable row identity within a snapshot (`ViewportRow.rowKey`). */
  readonly rowKey: string;
  /** Measured content height in CSS pixels. Must be finite and > 0. */
  readonly heightPx: number;
  /**
   * Optional row kind, so a controller can validate the height against the correct
   * baseline (header vs option). When omitted the controller infers from its window.
   */
  readonly kind?: ViewportRowKind;
}

/** A batch of measurements taken under one snapshot + layout generation. */
export interface MeasurementBatch {
  /** Snapshot the measurements belong to; must match the controller's live snapshot. */
  readonly snapshotId: QuerySnapshotId;
  /** Monotonic layout generation the measurements were taken under (invalidated on relayout). */
  readonly layoutGeneration: number;
  /** Revision the snapshot was pinned to (for observability; must not be mutated by report). */
  readonly revision: SnapshotRevision;
  /** The measurements themselves (may be empty). */
  readonly measurements: readonly RowMeasurement[];
}

/** Result of applying a batch, for tests/telemetry. */
export interface MeasurementApplyResult {
  /** Measurements accepted into geometry (valid, current snapshot/generation, known row). */
  readonly applied: number;
  /** Measurements rejected (stale batch, invalid height, or unknown row). */
  readonly rejected: number;
  /** Why the whole batch was rejected, if it was (stale snapshot / stale generation). */
  readonly batchRejected?: 'stale-snapshot' | 'stale-generation';
}

/**
 * The capability a geometry strategy exposes to the viewport to receive measurement and
 * answer geometry queries. This is the single surface W03's height index implements.
 *
 * It is intentionally decoupled from {@link GeometryIndex} (which remains the read-only
 * `totalHeight`/`rowAtOffset`/`offsetOfRow` shape the controller already injects): a
 * geometry strategy MAY implement both, but the measurement input is this richer contract.
 */
export interface GeometryController {
  /** The snapshot this controller is currently measuring for (null before first attach). */
  readonly snapshotId: QuerySnapshotId | null;

  /** The layout generation measurements must match (bumped on invalidation). */
  readonly layoutGeneration: number;

  /**
   * Report a batch of measured heights. Returns how many were applied vs rejected.
   * MUST NOT throw on invalid individual measurements (they are counted as rejected);
   * MUST reject a stale batch wholesale (matching `MeasurementApplyResult.batchRejected`).
   */
  reportMeasurements(batch: MeasurementBatch): MeasurementApplyResult;

  /**
   * Re-baseline for a new snapshot / row set. Resets measured corrections (a new snapshot
   * can reorder rows, so old ordinal corrections are meaningless). Unmeasured rows use the
   * per-kind estimate.
   */
  reset(snapshotId: QuerySnapshotId, revision: SnapshotRevision, rows: readonly ViewportRow[]): void;

  /**
   * Invalidate all measurements and bump `layoutGeneration` (font/width/density/renderer/
   * policy change). Returns the NEW layout generation. Any in-flight batch a caller holds
   * from before this call becomes stale and will be rejected on report.
   */
  invalidate(): number;

  /** Total pixel height for the current row set (drives the scrollbar). */
  totalHeight(): number;

  /** First logical row intersecting pixel offset `scrollTop`. */
  rowAtOffset(scrollTop: number): number;

  /** Pixel offset (top) of logical row `rowIndex`. */
  offsetOfRow(rowIndex: number): number;

  /** A row's currently effective height (measured if known, else the class estimate). */
  heightOfRow(rowIndex: number): number;

  /** Whether a given logical row has been measured (vs still on its estimate). */
  isMeasured(rowIndex: number): boolean;

  /** Release all state (bounded teardown). Idempotent. */
  dispose(): void;
}

/** True when a height is usable: finite and strictly positive. */
export function isValidHeight(heightPx: number): boolean {
  return Number.isFinite(heightPx) && heightPx > 0;
}

/**
 * Validate/normalize a batch WITHOUT applying it: drops invalid individual measurements
 * (non-finite / ≤ 0 / non-string key) and returns the survivors. Does not decide staleness
 * (that requires the controller's live snapshot/generation). Preserves fractional heights.
 */
export function sanitizeMeasurements(measurements: readonly RowMeasurement[]): RowMeasurement[] {
  const out: RowMeasurement[] = [];
  for (const m of measurements) {
    if (typeof m.rowKey !== 'string' || m.rowKey.length === 0) continue;
    if (!isValidHeight(m.heightPx)) continue;
    out.push(m);
  }
  return out;
}
