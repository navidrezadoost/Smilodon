/**
 * SM-144-ADR-01-R1 — Item presentation refresh / dataset replacement contracts.
 *
 * These are the public, framework-agnostic shapes for the two Issue #144 APIs
 * exposed by `EnhancedSelect` and forwarded by the React `SelectHandle`. They
 * describe *intent* only; the component owns orchestration and the
 * `DataRequestCoordinator`/projector own authoritative state and settlement.
 */
import type { SelectKey } from '../engine/contracts.js';

/**
 * A record handed to the consumer-supplied resolver. It exposes identity and
 * the current presentation so the resolver can produce a replacement item
 * (typically a new localized label) or report that the record is unchanged.
 */
export interface ItemPresentationRecord {
  readonly key: SelectKey;
  readonly value: unknown;
  readonly item: unknown;
  readonly label: string;
  readonly disabled: boolean;
  readonly groupKey: string | null;
}

/**
 * Synchronous, side-effect-free presentation resolver.
 *
 * - `{ item }` supplies a replacement item record (label/value/group/disabled
 *   are re-derived from it by the item adapter).
 * - `{ unchanged: true }` leaves the record exactly as-is. An unchanged record
 *   is permitted but must NOT be treated as evidence a translation refreshed.
 * - `{ error }` rejects the whole refresh (no authoritative mutation).
 *
 * Returning anything else (or throwing) is treated as `{ error }` by Core.
 */
export type ItemPresentationResolver = (
  record: Readonly<ItemPresentationRecord>,
) =>
  | { item: unknown }
  | { unchanged: true }
  | { error: string };

export interface PresentationRefreshOptions {
  /**
   * Caller-supplied monotonic revision. It MUST increase across subsequent
   * refreshes for the lifetime of a single Core instance, and MUST NOT reset
   * when a consumer subscription rebinds. A refresh whose revision is not
   * strictly greater than the last applied revision is reported `stale`.
   */
  readonly revision: number;
}

export type PresentationRefreshResult =
  | { status: 'applied'; revision: number }
  | { status: 'stale' }
  | { status: 'invalid'; errors: readonly string[] }
  | { status: 'unsupported'; reason: string }
  | {
      status: 'failed';
      phase: 'commit' | 'projection';
      committed: boolean;
      reason: string;
    };

export interface DatasetReplacement {
  readonly items: readonly unknown[];
  /** Explicit page the supplied records represent. Core never infers it. */
  readonly initialPage: number;
  readonly hasMore: boolean;
}

export type DatasetReplacementResult =
  | { status: 'applied' }
  | { status: 'stale' }
  | { status: 'unsupported'; reason: string }
  | { status: 'invalid'; errors: readonly string[] }
  | {
      status: 'failed';
      phase: 'commit' | 'projection';
      committed: boolean;
      reason: string;
    };
