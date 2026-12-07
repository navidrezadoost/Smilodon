/**
 * P04-S3 (W04) — Scroll-anchor coordination.
 *
 * The single place that decides how a **measurement correction** or a **compatible update**
 * translates into a scroll-position change. Per ADR-011 the scroll coordinator is the ONE
 * authority allowed to move the scroll position; this class computes the *delta* to apply and
 * lets the caller (adapter, W05) apply it exactly once per frame. It never touches the DOM.
 *
 * Anchor identity (per ADR-011 boundary table):
 *   - stable row KEY (optionKey / group-header key), NOT a DOM node or index
 *   - the query SNAPSHOT the anchor was taken in (so a foreign snapshot can't resolve it)
 *   - the intra-row DISPLACEMENT (px from the row top to the viewport top)
 *
 * Behaviors (P04-S3 W04):
 *   - A measurement that grows/shrinks rows ABOVE the anchor leaves the anchor visually fixed
 *     (the correction delta is added back), so the content under the viewport does not jump.
 *   - A measurement BELOW the anchor produces no scroll change.
 *   - When the anchor row is no longer present in the (re-ordered) snapshot, an EXPLICIT
 *     fallback is used (retain a nearest-surviving key if provided, else keep the pixel offset)
 *     — never silently jump to the top or to a stale ordinal.
 *   - Reporting measurements never changes selection / active key / revision (this class only
 *     reads geometry, never selection).
 */
import type { QuerySnapshotId } from './viewport-data-source.js';

/** The scroll anchor: stable key + snapshot + intra-row displacement. */
export interface AnchorState {
  /** Stable row identity (optionKey / group-header key). */
  readonly rowKey: string;
  /** Snapshot the anchor was captured in. */
  readonly snapshotId: QuerySnapshotId;
  /** Pixel displacement of the row top relative to the viewport top at capture time. */
  readonly displacementPx: number;
}

/**
 * Resolves stable keys <-> logical ordinals for a snapshot WITHOUT materializing rows.
 * The viewport controller / provider supplies this (e.g. via `locateOption`). Returning
 * `null` means "not present in this snapshot" -> triggers the fallback path.
 *
 * `keyOfOrdinal` is OPTIONAL but STRONGLY recommended: without it the coordinator cannot
 * capture an anchor (capture needs to know which key is at the top-of-viewport ordinal).
 * The reverse (`ordinalOfKey`) is required to re-locate the anchor after updates.
 */
export interface AnchorRowResolver {
  /** Logical row ordinal of `rowKey` in `snapshotId`, or null if absent. */
  ordinalOfKey(snapshotId: QuerySnapshotId, rowKey: string): number | null;
  /** Stable row key at logical ordinal `o` in `snapshotId`, or null if out of range. */
  keyOfOrdinal?(snapshotId: QuerySnapshotId, ordinal: number): string | null;
}

/** Geometry surface the coordinator reads (a subset of GeometryIndex / GeometryController). */
export interface AnchorGeometry {
  offsetOfRow(rowIndex: number): number;
  rowAtOffset(scrollTop: number): number;
}

/**
 * Result of an anchor-preserving reconciliation.
 * - `apply`: the delta (px) to add to `scrollTop` (0 = no change).
 * - `targetScrollTop`: the absolute scroll top the coordinator recommends (when known).
 * - `fellBack`: true when the anchor key was absent and the fallback policy was used.
 * - `reason`: diagnostic.
 */
export interface AnchorReconciliation {
  readonly apply: number;
  readonly targetScrollTop: number | null;
  readonly fellBack: boolean;
  readonly reason:
    | 'above'
    | 'at-or-below'
    | 'fallback-retain-offset'
    | 'fallback-nearest'
    | 'no-anchor';
}

export interface ScrollAnchorCoordinatorOptions {
  /** The row resolver (key<->ordinal). Required to re-locate the anchor after updates. */
  readonly resolver: AnchorRowResolver;
  /** The geometry the coordinator reads offsets from. */
  readonly geometry: AnchorGeometry;
  /**
   * Called to find the nearest SURVIVING key when the anchor key disappears. Optional; when
   * omitted, the fallback retains the absolute pixel offset (no jump). When provided it returns
   * a surviving rowKey (e.g. the nearest selected/active row that is still present).
   */
  readonly nearestSurvivingKey?: (snapshotId: QuerySnapshotId, lostKey: string) => string | null;
}

/**
 * Coordinates scroll anchoring against measurement-driven geometry changes. One coordinator per
 * scroll container. Stateless w.r.t. the DOM: it only computes deltas.
 */
export class ScrollAnchorCoordinator {
  private readonly resolver: AnchorRowResolver;
  private readonly geometry: AnchorGeometry;
  private readonly nearestSurvivingKey?: (snapshotId: QuerySnapshotId, lostKey: string) => string | null;
  private anchor: AnchorState | null = null;

  constructor(options: ScrollAnchorCoordinatorOptions) {
    this.resolver = options.resolver;
    this.geometry = options.geometry;
    this.nearestSurvivingKey = options.nearestSurvivingKey;
  }

  /** The current anchor, if any. */
  getAnchor(): AnchorState | null { return this.anchor; }

  /** Capture the anchor from the CURRENT scroll position: the top row + its displacement. */
  capture(scrollTop: number, snapshotId: QuerySnapshotId): AnchorState | null {
    const top = Math.max(0, scrollTop);
    const ordinal = this.geometry.rowAtOffset(top);
    const key = this.resolver.keyOfOrdinal?.(snapshotId, ordinal) ?? null;
    if (key === null) { this.anchor = null; return null; }
    const rowTop = this.geometry.offsetOfRow(ordinal);
    const displacementPx = top - rowTop;
    this.anchor = { rowKey: key, snapshotId, displacementPx };
    return this.anchor;
  }

  /** Clear the anchor (e.g. on disconnect). */
  clear(): void { this.anchor = null; }

  /**
   * Reconcile the anchor after geometry changed (e.g. measurement landed) at the given
   * `currentScrollTop`, in the given `snapshotId`. Returns the delta to apply.
   */
  reconcile(currentScrollTop: number, snapshotId: QuerySnapshotId): AnchorReconciliation {
    const anchor = this.anchor;
    if (!anchor) return { apply: 0, targetScrollTop: null, fellBack: false, reason: 'no-anchor' };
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

  private applyFallback(currentScrollTop: number, snapshotId: QuerySnapshotId, anchor: AnchorState): AnchorReconciliation {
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
  revealTarget(snapshotId: QuerySnapshotId, rowKey: string): number | null {
    const ordinal = this.resolver.ordinalOfKey(snapshotId, rowKey);
    if (ordinal === null) return null;
    return this.geometry.offsetOfRow(ordinal);
  }
}
