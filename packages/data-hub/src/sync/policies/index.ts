/**
 * The five synchronization policies (P05-W02).
 *
 * Each policy is a {@link SyncStrategy} driven by the {@link SyncCoordinator}. They differ ONLY in
 * how they obtain a new revision from the backend; ALL of them persist through the SAME atomic
 * `SnapshotInstaller.install` / `applyDelta` path, so the P05 invariants hold uniformly:
 *  - a partially-applied sync never becomes active (installer staged→publish transaction);
 *  - authorization is re-checked before staging (`ctx.checkAccess()`) AND re-validated *inside* the
 *    atomic publish transaction by threading `ctx.authorization` into the installer (SEC-01 — the
 *    pre-publish `checkAccess()` alone is a pre-await check and cannot stop a commit that races a
 *    revoke/lock/re-auth landing during staging);
 *  - the checkpoint/etag commits atomically with the revision.
 *
 * Policies:
 *  1. snapshot-once         — full snapshot the first time; afterwards no-op (no revalidation).
 *  2. snapshot-ttl          — re-download a full snapshot when the committed data is older than TTL.
 *  3. conditional-snapshot  — full snapshot if no local data; otherwise If-None-Match (304 = no-change).
 *  4. incremental-since     — full snapshot if no local data; otherwise fetch changes since checkpoint.
 *  5. versioned-delta       — full snapshot if no local data; otherwise apply a versioned delta.
 */

import { SyncRevisionConflictError } from '../../errors';
import type { DatasetRef, DatasetRevision } from '../../types';
import type { SnapshotInstaller, DeltaOp } from '../../storage/installer';
import type { StrategyOutcome, StrategyRunContext, SyncStrategy } from '../coordinator';
import type {
  SyncBackend,
  SyncCheckpoint,
  SnapshotResponse,
  VersionedDeltaResponse,
  IncrementalChanges,
} from '../backend';
import type { SyncIdentity, SyncPolicyKind } from '../types';

/** Shared dependencies for every policy. */
export interface PolicyDeps {
  /** The installer that performs atomic staged→published persistence. */
  readonly installer: SnapshotInstaller;
  /** The backend that supplies snapshots / deltas. */
  readonly backend: SyncBackend;
  /** Clock injection for deterministic TTL tests (ms). */
  readonly now?: () => number;
}

/** What the policy knows about the currently-committed local state. */
interface CommittedState {
  readonly revision: DatasetRevision | null;
  readonly checkpoint: SyncCheckpoint | null;
  readonly etag: string | null;
  readonly createdAt: number | null;
}

async function readCommitted(installer: SnapshotInstaller, ref: DatasetRef): Promise<CommittedState> {
  const manifest = await installer.getActive(ref);
  if (!manifest) {
    return { revision: null, checkpoint: null, etag: null, createdAt: null };
  }
  const checkpointRaw = manifest.checkpoint as SyncCheckpoint | undefined;
  return {
    revision: manifest.datasetRevision,
    checkpoint: checkpointRaw && typeof checkpointRaw === 'object' ? checkpointRaw : null,
    etag: manifest.etag ?? null,
    createdAt: manifest.createdAt ?? null,
  };
}

/** Install a full snapshot atomically (shared by every policy's "no local data" path). */
async function installSnapshot(
  ctx: StrategyRunContext,
  installer: SnapshotInstaller,
  ref: DatasetRef,
  response: SnapshotResponse,
): Promise<StrategyOutcome> {
  ctx.enter('downloading', 'snapshot');
  // Validate authorization immediately before staging (fail closed).
  ctx.checkAccess();
  ctx.enter('applying', 'snapshot');
  // Verify authorization again immediately before the atomic publish.
  ctx.checkAccess();
  ctx.enter('publishing', 'snapshot');
  // SEC-01: thread the attempt's captured authorization into the installer so the atomic publish
  // transaction re-validates it *inside* the txn. `ctx.checkAccess()` above is a pre-await check; a
  // revoke/lock/re-auth landing during chunk staging is still caught at the commit boundary.
  const result = await installer.install(ref, response.chunks, {
    checkpoint: response.checkpoint,
    etag: response.etag,
    authorization: ctx.authorization,
  });
  return { kind: 'committed', via: 'full-snapshot', datasetRevision: result.datasetRevision };
}

/**
 * Apply a versioned delta atomically. `resync` fallback installs a fresh snapshot instead.
 */
async function applyDeltaOrResync(
  ctx: StrategyRunContext,
  deps: PolicyDeps,
  ref: DatasetRef,
  committed: CommittedState,
  response: VersionedDeltaResponse,
): Promise<StrategyOutcome> {
  if (response.kind === 'no-change') {
    return committed.revision !== null
      ? { kind: 'no-change', datasetRevision: committed.revision }
      : { kind: 'no-change', datasetRevision: 0 };
  }
  if (response.kind === 'resync-required') {
    const snap = await deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, deps.installer, ref, snap);
  }

  // Delta: the base must match the local committed revision (fail fast, resync otherwise).
  if (committed.revision === null || response.baseRevision !== committed.revision) {
    // Base no longer matches → recover by a full resync (never apply onto a wrong base).
    const snap = await deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, deps.installer, ref, snap);
  }

  ctx.enter('downloading', 'delta');
  ctx.checkAccess();
  ctx.enter('applying', 'delta');
  ctx.checkAccess();
  ctx.enter('publishing', 'delta');
  // SEC-01: authorization re-validated inside the delta publish transaction.
  const result = await deps.installer.applyDelta(ref, response.ops, {
    baseRevision: committed.revision,
    checkpoint: response.checkpoint,
    etag: response.etag,
    authorization: ctx.authorization,
  });
  return {
    kind: 'committed',
    via: 'delta',
    datasetRevision: result.datasetRevision,
    upserts: result.upserts,
    deletes: result.deletes,
    checkpoint: response.checkpoint,
  };
}

// ---------------------------------------------------------------------------
// 1. snapshot-once
// ---------------------------------------------------------------------------

export interface SnapshotOnceOptions extends PolicyDeps {}

/**
 * `snapshot-once`: download a full snapshot ONLY if there is no local data; afterwards the policy
 * is a no-op (it never revalidates). Suitable for immutable reference datasets.
 */
export class SnapshotOncePolicy implements SyncStrategy {
  readonly kind: SyncPolicyKind = 'snapshot-once';
  constructor(private readonly deps: SnapshotOnceOptions) {}

  async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    if (committed.revision !== null) {
      return { kind: 'no-change', datasetRevision: committed.revision };
    }
    const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, this.deps.installer, ref, snap);
  }
}

// ---------------------------------------------------------------------------
// 2. snapshot-ttl
// ---------------------------------------------------------------------------

export interface SnapshotTtlOptions extends PolicyDeps {
  /** Time-to-live (ms). Re-snapshot when committed data is older than this. */
  readonly ttlMs: number;
}

/**
 * `snapshot-ttl`: re-download a full snapshot when the committed data is older than `ttlMs`
 * (or when there is no local data). Within the TTL the policy is a no-op.
 */
export class SnapshotTtlPolicy implements SyncStrategy {
  readonly kind: SyncPolicyKind = 'snapshot-ttl';
  private readonly now: () => number;
  constructor(private readonly deps: SnapshotTtlOptions) {
    this.now = deps.now ?? (() => Date.now());
  }

  async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    const fresh =
      committed.revision !== null &&
      committed.createdAt !== null &&
      this.now() - committed.createdAt < this.deps.ttlMs;
    if (fresh) {
      return { kind: 'no-change', datasetRevision: committed.revision! };
    }
    const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, this.deps.installer, ref, snap);
  }
}

// ---------------------------------------------------------------------------
// 3. conditional-snapshot
// ---------------------------------------------------------------------------

export interface ConditionalSnapshotOptions extends PolicyDeps {}

/**
 * `conditional-snapshot`: full snapshot when there is no local data; otherwise a conditional GET
 * by ETag. A `304 Not Modified` is `no-change`; a new representation is installed atomically.
 * A `304` when there is NO local snapshot means the validator is unusable → full unconditional
 * snapshot (recovery).
 */
export class ConditionalSnapshotPolicy implements SyncStrategy {
  readonly kind: SyncPolicyKind = 'conditional-snapshot';
  constructor(private readonly deps: ConditionalSnapshotOptions) {}

  async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);

    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }

    ctx.enter('checking', 'conditional');
    const res = await this.deps.backend.fetchConditional(ref, committed.etag, ctx.signal);
    if (res.kind === 'not-modified') {
      // A 304 with no locally-usable representation would be a protocol violation; but since we
      // already verified a local revision exists, this is a clean no-change. (If there were no
      // local data we would have taken the unconditional branch above.)
      return { kind: 'no-change', datasetRevision: committed.revision };
    }
    if (res.kind === 'cannot-validate') {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    return installSnapshot(ctx, this.deps.installer, ref, res);
  }
}

// ---------------------------------------------------------------------------
// 4. incremental-since
// ---------------------------------------------------------------------------

export interface IncrementalSinceOptions extends PolicyDeps {
  /**
   * Safety bound on the number of pages fetched for a single change interval. Guards against a
   * server that never terminates (`hasMore` forever) or a broken cursor loop. Default 10_000.
   */
  readonly maxPages?: number;
}

/**
 * `incremental-since`: full snapshot when there is no local data; otherwise fetch incremental
 * CHANGES since the committed checkpoint. Response kinds are treated DISTINCTLY:
 *  - `no-change`        → nothing to do (application-level; not an HTTP 304);
 *  - `changes`          → a paginated change interval (upserts + tombstones). All pages of one
 *                         interval are accumulated and applied ATOMICALLY via `applyDelta` only
 *                         after the terminal page is received; the checkpoint advances to the
 *                         interval's `toCheckpoint` only on that successful publication;
 *  - `snapshot`         → the server chose to send a FULL replacement; installed as a snapshot
 *                         (NOT treated as changes);
 *  - `resync-required`  → fall back to a full snapshot.
 *
 * A page is never a commit: receiving a non-terminal page does not advance the checkpoint.
 */
export class IncrementalSincePolicy implements SyncStrategy {
  readonly kind: SyncPolicyKind = 'incremental-since';
  private readonly maxPages: number;
  constructor(private readonly deps: IncrementalSinceOptions) {
    this.maxPages = Math.max(1, deps.maxPages ?? 10_000);
  }

  async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);

    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }

    ctx.enter('checking', 'incremental');
    const first = await this.deps.backend.fetchIncremental(ref, committed.checkpoint, ctx.signal, null);

    if (first.kind === 'no-change') {
      return { kind: 'no-change', datasetRevision: committed.revision };
    }
    if (first.kind === 'resync-required') {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    if (first.kind === 'snapshot') {
      // A full replacement is a DIFFERENT operation from changes; install it as a snapshot.
      return installSnapshot(ctx, this.deps.installer, ref, first);
    }

    // `first.kind === 'changes'`: accumulate the whole interval before a single atomic apply.
    return this.applyChangeInterval(ctx, ref, committed, first);
  }

  /**
   * Fetch all pages of one change interval, enforcing page-consistency (same `intervalId` and
   * `fromCheckpoint`) and accumulating upserts/deletes, then apply atomically and commit the
   * terminal `toCheckpoint`. The checkpoint cannot advance before the final page is applied and
   * published.
   */
  private async applyChangeInterval(
    ctx: StrategyRunContext,
    ref: DatasetRef,
    committed: CommittedState,
    first: IncrementalChanges,
  ): Promise<StrategyOutcome> {
    const expectedFrom = first.fromCheckpoint;
    const intervalId = first.intervalId;

    const upserts: DeltaOp[] = [];
    const deletes: DeltaOp[] = [];
    let upsertCount = 0;
    let deleteCount = 0;

    let page: IncrementalChanges = first;
    let pages = 0;
    for (;;) {
      pages += 1;
      if (pages > this.maxPages) {
        // Non-terminating interval → treat as inconsistent; recover via full resync.
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }

      // Page-consistency: every page of the interval must be identical in identity + origin.
      if (page.intervalId !== intervalId || page.fromCheckpoint !== expectedFrom) {
        // The server returned a page bound to a different interval/origin checkpoint.
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }

      for (const u of page.upserts) {
        upserts.push({ op: 'upsert', key: u.key, value: u.value });
        upsertCount += 1;
      }
      for (const d of page.deletes) {
        deletes.push({ op: 'delete', key: d.key });
        deleteCount += 1;
      }

      if (!page.hasMore) break;
      if (!page.nextCursor) {
        // hasMore without a cursor — malformed; recover via full resync.
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
      ctx.enter('downloading', 'incremental-page');
      page = (await this.deps.backend.fetchIncremental(
        ref,
        committed.checkpoint,
        ctx.signal,
        page.nextCursor,
      )) as IncrementalChanges;
      if (page.kind !== 'changes') {
        // Mid-interval switch to no-change/snapshot/resync → inconsistent; recover fully.
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
    }

    // Terminal page reached: apply the WHOLE interval atomically and commit its toCheckpoint.
    const ops: DeltaOp[] = [...upserts, ...deletes];
    if (ops.length === 0 && !page.toCheckpoint) {
      return { kind: 'no-change', datasetRevision: committed.revision! };
    }

    ctx.checkAccess();
    ctx.enter('downloading', 'incremental-changes');
    ctx.checkAccess();
    ctx.enter('applying', 'incremental-changes');
    ctx.checkAccess();
    ctx.enter('publishing', 'incremental-changes');
    // SEC-01: authorization re-validated inside the delta publish transaction.
    const result = await this.deps.installer.applyDelta(ref, ops, {
      baseRevision: committed.revision!,
      checkpoint: page.toCheckpoint,
      etag: page.etag,
      authorization: ctx.authorization,
    });
    return {
      kind: 'committed',
      via: 'delta',
      datasetRevision: result.datasetRevision,
      upserts: upsertCount,
      deletes: deleteCount,
      checkpoint: page.toCheckpoint,
    };
  }
}

// ---------------------------------------------------------------------------
// 5. versioned-delta
// ---------------------------------------------------------------------------

export interface VersionedDeltaOptions extends PolicyDeps {}

/**
 * `versioned-delta`: full snapshot when there is no local data; otherwise apply a server-versioned
 * delta onto the committed revision. `no-change` is a no-op; a base mismatch or `resync-required`
 * recovers via a full snapshot (never applies onto a wrong base). The delta is applied atomically
 * by {@link SnapshotInstaller.applyDelta}; a conflicting base surfaces as
 * {@link SyncRevisionConflictError} → resync.
 */
export class VersionedDeltaPolicy implements SyncStrategy {
  readonly kind: SyncPolicyKind = 'versioned-delta';
  constructor(private readonly deps: VersionedDeltaOptions) {}

  async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);

    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }

    ctx.enter('checking', 'versioned-delta');
    let res: VersionedDeltaResponse;
    try {
      res = await this.deps.backend.fetchVersionedDelta(
        ref,
        committed.revision,
        committed.checkpoint,
        ctx.signal,
      );
    } catch (e) {
      if (e instanceof SyncRevisionConflictError) {
        // Backend signaled a base conflict → recover with a full resync.
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
      throw e;
    }
    return applyDeltaOrResync(ctx, this.deps, ref, committed, res);
  }
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export interface PolicyConfig {
  readonly kind: SyncPolicyKind;
  /** Required when `kind === 'snapshot-ttl'`. */
  readonly ttlMs?: number;
}

/** A resolver that maps a sync identity to a policy configuration. */
export type PolicyResolver = (identity: SyncIdentity) => PolicyConfig;

/**
 * Build a `resolveStrategy` function for {@link SyncCoordinatorOptions.resolveStrategy} from a
 * per-identity policy config resolver + shared deps. This is the W02 wiring seam.
 */
export function makeStrategyResolver(
  deps: PolicyDeps,
  resolveConfig: PolicyResolver,
): (identity: SyncIdentity) => SyncStrategy {
  return (identity) => {
    const config = resolveConfig(identity);
    return makePolicy(config, deps);
  };
}

/** Instantiate a single policy from its config. */
export function makePolicy(config: PolicyConfig, deps: PolicyDeps): SyncStrategy {
  switch (config.kind) {
    case 'snapshot-once':
      return new SnapshotOncePolicy(deps);
    case 'snapshot-ttl':
      return new SnapshotTtlPolicy({ ...deps, ttlMs: config.ttlMs ?? 0 });
    case 'conditional-snapshot':
      return new ConditionalSnapshotPolicy(deps);
    case 'incremental-since':
      return new IncrementalSincePolicy(deps);
    case 'versioned-delta':
      return new VersionedDeltaPolicy(deps);
    default: {
      const _exhaustive: never = config.kind;
      throw new Error(`unknown sync policy: ${String(_exhaustive)}`);
    }
  }
}
