/**
 * P05-W05 — Revision consistency for Search / Navigation / Query integration.
 *
 * Enforces the P05 invariants at the boundaries where a consumer might otherwise *silently* mix
 * data from incompatible revisions:
 *
 *  - **Invariant #2 (no mixed-revision reads):** every read result is attributable to exactly one
 *    dataset revision, and the revision that was ACTIVE when the caller pinned it. When the active
 *    revision advances, an existing snapshot (query/nav) or a cached search index for the old
 *    revision is INVALID — reads must fail closed (or resolve through the new revision), never
 *    blend old rows with new navigation/search data.
 *
 *  - **Lazy invalidation, not eager rebuilds:** advancing the revision does NOT eagerly rebuild
 *    search indexes or nav projections. We only *invalidate* stale artifacts so they are never
 *    read; fresh ones are built lazily on the next demand. {@link RevisionTracker} records the
 *    active revision per (dataset, scope) and exposes whether a given artifact is stale. The
 *    persistent search index registry and nav store are keyed by revision, so observing a new
 *    active revision *logic-only* invalidates everything pinned to the old one.
 *
 * Framework-free, DOM-free, zero-`@smilodon/*`.
 */

import type { DatasetRef, DatasetRevision } from '../types';
import { syncIdentityKey } from './types';

/** Stable, dataset-scoped key (independent of definition version / revision). */
function datasetScopeKey(ref: DatasetRef): string {
  return `${ref.scopeIdentity}\u0000${ref.datasetKey}`;
}

export interface RevisionObservation {
  readonly previous: DatasetRevision | null;
  readonly active: DatasetRevision;
  readonly advanced: boolean;
}

export interface RevisionTrackerOptions {
  /** Observer fired whenever a dataset's active revision ADVANCES (or first becomes known). */
  readonly onChange?: (ref: DatasetRef, obs: RevisionObservation) => void;
}

/**
 * Tracks the active published revision per (dataset, scope) so consumers can determine whether
 * a revision-pinned artifact is stale WITHOUT touching storage. Purely in-memory bookkeeping; it
 * never persists anything and never mutates the dataset.
 */
export class RevisionTracker {
  private readonly active = new Map<string, DatasetRevision>();
  private readonly onChange?: (ref: DatasetRef, obs: RevisionObservation) => void;
  /** Counters (diagnostics): how many observations advanced / held. */
  readonly stats = { advanced: 0, held: 0 };

  constructor(opts: RevisionTrackerOptions = {}) {
    this.onChange = opts.onChange;
  }

  /** The last observed active revision for a dataset, or null if never observed. */
  current(ref: DatasetRef): DatasetRevision | null {
    return this.active.get(datasetScopeKey(ref)) ?? null;
  }

  /**
   * Record the active revision (e.g. after a sync commit). Returns whether it advanced past the
   * previously-observed revision. A `null` observation (no published revision) clears the record
   * without firing an advance.
   */
  observe(ref: DatasetRef, revision: DatasetRevision | null): RevisionObservation {
    const key = datasetScopeKey(ref);
    const previous = this.active.get(key) ?? null;
    if (revision === null) {
      this.active.delete(key);
      const obs: RevisionObservation = { previous, active: previous ?? 0, advanced: false };
      return obs;
    }
    const advanced = previous === null || revision > previous;
    this.active.set(key, revision);
    if (advanced) this.stats.advanced += 1;
    else this.stats.held += 1;
    const obs: RevisionObservation = { previous, active: revision, advanced };
    if (advanced && this.onChange) this.onChange(ref, obs);
    return obs;
  }

  /** True if an artifact pinned to `artifactRevision` is stale vs. the observed active revision. */
  isStale(ref: DatasetRef, artifactRevision: DatasetRevision): boolean {
    const current = this.current(ref);
    // Unknown active revision → cannot prove freshness; treat as NOT stale (caller decides). A
    // provenance assertion (see `assertRevisionMatches`) still requires an explicit match.
    if (current === null) return false;
    return artifactRevision !== current;
  }
}

/**
 * A stale revision was used where a revision-pinned result was required. This is the typed failure
 * that prevents a consumer from *silently* combining incompatible revisions.
 */
export class IncompatibleRevisionError extends Error {
  public readonly code = 'INCOMPATIBLE_REVISION';
  constructor(
    message: string,
    public readonly details: {
      readonly artifactRevision: DatasetRevision | null;
      readonly activeRevision: DatasetRevision | null;
      readonly kind: 'query' | 'search' | 'navigation';
    },
  ) {
    super(message);
    this.name = 'IncompatibleRevisionError';
  }
}

/**
 * Assert that the revision a result is attributed to equals the revision a consumer expects.
 * Use at the seam where search rows, nav targets, or query windows are combined: if the two
 * revisions differ, or either is unknown, fail closed with {@link IncompatibleRevisionError}
 * rather than returning a silently-mixed result.
 */
export function assertRevisionMatches(
  kind: 'query' | 'search' | 'navigation',
  expected: DatasetRevision | null,
  actual: DatasetRevision | null,
): void {
  if (expected === null || actual === null || expected !== actual) {
    throw new IncompatibleRevisionError(
      `cannot combine ${kind} data across revisions (expected ${String(expected)}, got ${String(actual)})`,
      { artifactRevision: actual, activeRevision: expected, kind },
    );
  }
}

/**
 * Validate that a set of artifacts (e.g. query revision + search identity revision + nav projection
 * revision) all agree. This is the guard that guarantees a single consumer action never silently
 * reads search results or navigation from a different revision than the window it is rendering.
 */
export function assertConsistentRevisions(
  parts: ReadonlyArray<{ kind: 'query' | 'search' | 'navigation'; revision: DatasetRevision | null }>,
): void {
  if (parts.length === 0) return;
  const first = parts[0];
  for (let i = 1; i < parts.length; i += 1) {
    const p = parts[i];
    if (p.revision !== first.revision || p.revision === null) {
      throw new IncompatibleRevisionError(
        `inconsistent revisions across ${first.kind}/${p.kind} (${String(first.revision)} vs ${String(p.revision)})`,
        { artifactRevision: p.revision, activeRevision: first.revision, kind: p.kind },
      );
    }
  }
}

// ---------------------------------------------------------------------------
// RevisionChangedSignal — a tiny observable used to notify consumers that a new revision is
// available so they can perform ONE logical invalidation (never an eager rebuild).
// ---------------------------------------------------------------------------

export type RevisionChangeListener = (ref: DatasetRef, obs: RevisionObservation) => void;

/**
 * Wraps a {@link RevisionTracker} with subscription support. Consumers (query controllers, search
 * UI) subscribe once and on a change lazily invalidate/rebuild; nobody eagerly rebuilds on commit.
 */
export class RevisionChangedSignal {
  readonly tracker: RevisionTracker;
  private readonly listeners = new Set<RevisionChangeListener>();

  constructor() {
    this.tracker = new RevisionTracker({
      onChange: (ref, obs) => {
        for (const l of this.listeners) l(ref, obs);
      },
    });
  }

  /** Subscribe; returns an unsubscribe fn. */
  subscribe(listener: RevisionChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Record a sync commit / observed active revision (fires subscribers only when it advances). */
  observe(ref: DatasetRef, revision: DatasetRevision | null): RevisionObservation {
    return this.tracker.observe(ref, revision);
  }
}

/** Build a sync-identity key from a ref + a definition version (helper for wiring sync → tracker). */
export function refSyncIdentityKey(ref: DatasetRef, definitionVersion: string): string {
  return syncIdentityKey({ ...ref, definitionVersion });
}
