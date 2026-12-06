/**
 * The five synchronization policies (P05-W02).
 *
 * Each policy is a {@link SyncStrategy} driven by the {@link SyncCoordinator}. They differ ONLY in
 * how they obtain a new revision from the backend; ALL of them persist through the SAME atomic
 * `SnapshotInstaller.install` / `applyDelta` path, so the P05 invariants hold uniformly:
 *  - a partially-applied sync never becomes active (installer staged→publish transaction);
 *  - authorization is re-checked immediately before the atomic publish (`ctx.checkAccess()`);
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
import type { SnapshotInstaller } from '../../storage/installer';
import type { StrategyOutcome, StrategyRunContext, SyncStrategy } from '../coordinator';
import type {
  SyncBackend,
  SyncCheckpoint,
  SnapshotResponse,
  VersionedDeltaResponse,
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
  const result = await installer.install(ref, response.chunks, {
    checkpoint: response.checkpoint,
    etag: response.etag,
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
  const result = await deps.installer.applyDelta(ref, response.ops, {
    baseRevision: committed.revision,
    checkpoint: response.checkpoint,
    etag: response.etag,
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

export interface IncrementalSinceOptions extends PolicyDeps {}

/**
 * `incremental-since`: full snapshot when there is no local data; otherwise fetch changes since
 * the committed checkpoint. `not-modified` is `no-change`; `resync-required` falls back to a full
 * snapshot (the checkpoint was rejected).
 */
export class IncrementalSincePolicy implements SyncStrategy {
  readonly kind: SyncPolicyKind = 'incremental-since';
  constructor(private readonly deps: IncrementalSinceOptions) {}

  async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);

    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }

    ctx.enter('checking', 'incremental');
    const res = await this.deps.backend.fetchIncremental(ref, committed.checkpoint, ctx.signal);
    if (res.kind === 'not-modified') {
      return { kind: 'no-change', datasetRevision: committed.revision };
    }
    if (res.kind === 'resync-required') {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    return installSnapshot(ctx, this.deps.installer, ref, res);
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
