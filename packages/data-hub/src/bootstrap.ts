/**
 * Bootstrap & cache reuse (P02-W07).
 *
 * The first-boot flow is **manifest-first**: on open we read the persisted active manifest for
 * the (datasetKey, scopeIdentity) and decide whether the cache satisfies the current request
 * BEFORE any network work. Only when the cache is missing, invalidated, or (per policy) stale
 * do we acquire a snapshot from the host transport — and when we do, we stream it straight
 * into the atomic {@link SnapshotInstaller} (no repeat full download, no eager full
 * hydration / search-index build on a fresh tab boot).
 *
 * Reuse decisions are the accepted ADR-006 §3 semantics:
 *  - `fresh`            — cache hit: reuse the active published revision; no download.
 *  - `revalidate`       — conditional refresh (`ETag`/`304`); reuse on `304`, re-acquire otherwise.
 *  - `strict-online`    — never serve cache; conditional check first, then acquire (cheap 304
 *                         still avoids a full download when the server confirms identity).
 *  - `bounded-offline`  — serve cache within `maxStalenessMs`; refuse (never silent-stale) past it.
 *
 * All storage work is routed through the gated {@link ScopedHub}, so bootstrap is subject to the
 * same access gate as every other entry point (W06).
 */

import { AccessDeniedError, RevokedError, TransportError } from './errors';
import type { DataHubConfig, OfflinePolicy } from './config';
import type { DatasetRef, DatasetRevision } from './types';
import type { ManifestRecord } from './storage/idb-store';
import type { InstallResult } from './storage/installer';
import type { ScopedHub } from './access/scoped-hub';
import type { HostTransport } from './transport/transport';
import type { StreamDownloader } from './transport/stream-downloader';

/**
 * What bootstrap decided (from {@link decideReuse}) or did (in {@link BootstrapResult}):
 *  - `cache-hit`    — reuse the persisted snapshot without any network work;
 *  - `revalidate`   — a conditional (ETag/304) check is required before deciding;
 *  - `revalidated`  — the conditional check confirmed identity (304); cache kept;
 *  - `downloaded`   — a fresh snapshot was acquired and published;
 *  - `refused`      — cache is unusable under policy and nothing was served (never silent-stale).
 */
export type BootstrapOutcome =
  | 'cache-hit'
  | 'revalidate'
  | 'revalidated'
  | 'downloaded'
  | 'refused';

export interface BootstrapDecision {
  readonly outcome: BootstrapOutcome;
  /** Human-readable reason for the decision (never silent). */
  readonly reason: string;
  /** Age of the cache in ms (Infinity if none). */
  readonly cacheAgeMs: number;
  /** Whether the cache may be served under the current policy. */
  readonly cacheServable: boolean;
}

export interface CachedManifest {
  readonly manifest: ManifestRecord;
  /** Age of the persisted snapshot in ms (now - createdAt). */
  readonly ageMs: number;
}

/** A host-provided source that can (re)acquire a full snapshot, streamed. */
export interface SnapshotProvider {
  /**
   * Create a fresh, single-use downloader for the snapshot. Called ONLY when acquisition is
   * required. The downloader is consumed by the installer; it must not repeat prior work.
   */
  createDownloader(signal?: AbortSignal): StreamDownloader;
}

export interface BootstrapOptions {
  readonly hub: ScopedHub;
  readonly config: Pick<DataHubConfig, 'offlinePolicy' | 'maxStalenessMs'>;
  /** Optional conditional validator (ETag/TTL refresh); enables the `revalidate` fast path. */
  readonly transport?: HostTransport;
  /** Snapshot acquisition source (required only when a download may be needed). */
  readonly provider?: SnapshotProvider;
  /** Clock injection for deterministic tests. Defaults to `Date.now`. */
  readonly now?: () => number;
}

export interface BootstrapDeps {
  readonly hub: ScopedHub;
  readonly config: Pick<DataHubConfig, 'offlinePolicy' | 'maxStalenessMs'>;
  readonly transport?: HostTransport;
  readonly provider?: SnapshotProvider;
  readonly now: () => number;
}

/** Result of a bootstrap run: the decision plus the active published manifest (if any). */
export interface BootstrapResult {
  readonly decision: BootstrapDecision;
  /** The active published manifest served/installed (null when refused and nothing cached). */
  readonly manifest: ManifestRecord | null;
  /** Revision a caller should pin its reads to (null when nothing is servable). */
  readonly revision: DatasetRevision | null;
  /** Present only when a snapshot was (re)acquired in this run. */
  readonly install?: InstallResult;
}

/**
 * Pure cache-reuse policy (no I/O). Exposed for direct unit testing and documented reuse.
 *
 * @param ageMs   age of the cached snapshot, or `Infinity` if no cache exists.
 * @param config  offline policy + staleness window.
 * @param opts.refresh  whether the caller asked to revalidate (triggers `revalidate` path).
 */
export function decideReuse(
  ageMs: number,
  config: Pick<DataHubConfig, 'offlinePolicy' | 'maxStalenessMs'>,
  opts: { refresh?: boolean; hasValidator?: boolean } = {},
): BootstrapDecision {
  const policy: OfflinePolicy = config.offlinePolicy;
  const max = config.maxStalenessMs;
  const hasCache = Number.isFinite(ageMs);
  const fresh = hasCache && ageMs <= max;

  if (policy === 'strict-online') {
    // Never serve cache as authoritative. If a validator exists we may still save bandwidth
    // via a conditional request (304 => identity confirmed), but we never trust cache blindly.
    return {
      outcome: opts.hasValidator ? 'revalidate' : 'downloaded',
      reason: opts.hasValidator
        ? 'strict-online: conditional refresh (304 avoids full download)'
        : 'strict-online: cache never served without validation',
      cacheAgeMs: ageMs,
      cacheServable: false,
    };
  }

  // bounded-offline
  if (opts.refresh && hasCache) {
    return {
      outcome: 'revalidate',
      reason: 'bounded-offline: explicit revalidation requested',
      cacheAgeMs: ageMs,
      cacheServable: fresh,
    };
  }
  if (fresh) {
    return {
      outcome: 'cache-hit',
      reason: `bounded-offline: cache age ${ageMs}ms <= ${max}ms`,
      cacheAgeMs: ageMs,
      cacheServable: true,
    };
  }
  if (!hasCache) {
    return {
      outcome: 'downloaded',
      reason: 'bounded-offline: no cache; acquiring snapshot',
      cacheAgeMs: ageMs,
      cacheServable: false,
    };
  }
  // Cache exists but is stale, and silent staleness is forbidden → refuse.
  return {
    outcome: 'refused',
    reason: `bounded-offline: cache stale (${ageMs}ms > ${max}ms)`,
    cacheAgeMs: ageMs,
    cacheServable: false,
  };
}

/**
 * Read the active cached manifest for a ref (gated). Returns null if nothing is published.
 */
export async function getCachedManifest(
  deps: Pick<BootstrapDeps, 'hub' | 'now'>,
  ref: DatasetRef,
): Promise<CachedManifest | null> {
  const manifest = await deps.hub.getActiveManifest(ref);
  if (!manifest) return null;
  return { manifest, ageMs: deps.now() - manifest.createdAt };
}

/**
 * The authoritative HTTP validator for a cached revision, or `null` when none can be trusted for a
 * conditional request (P05-R1 delta validator semantics).
 *
 * Only the transport-assigned `etag` is a valid HTTP entity tag. The `integrityMetadata`
 * aggregate digest is NEVER a server validator: for a full base it is a content digest of *our*
 * local row layout (not the server's byte representation), and for a DELTA revision it is the
 * delta's change-set digest (`digestDelta`) — neither of which the server would ever echo back as
 * its own ETag. Sending one as `If-None-Match` could let a 304 wrongly confirm identity, so we
 * require `etag` and additionally refuse to treat a delta revision (one with an `origin`) as
 * revalidatable at all: there is no server-side byte representation of "base + local deltas".
 */
export function authoritativeValidator(manifest: ManifestRecord | null): string | null {
  if (!manifest) return null;
  if (manifest.origin !== undefined) return null; // delta revision: no server ETag exists
  const etag = manifest.etag;
  return typeof etag === 'string' && etag.length > 0 ? etag : null;
}

interface ManifestResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly etag?: string;
}

function isManifestResponse(v: unknown): v is ManifestResponse {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { status?: unknown }).status === 'number' &&
    typeof (v as { ok?: unknown }).ok === 'boolean'
  );
}

/**
 * Perform a manifest-first bootstrap for a dataset in a scope.
 *
 * @param ref        dataset within a scope (access-gated by the hub).
 * @param options    gated hub + policy + optional transport/provider.
 * @param opts.refresh  force a revalidation/refresh if a validator is available.
 */
export async function bootstrap(
  ref: DatasetRef,
  options: BootstrapOptions,
  opts: { refresh?: boolean; signal?: AbortSignal } = {},
): Promise<BootstrapResult> {
  const deps: BootstrapDeps = {
    hub: options.hub,
    config: options.config,
    transport: options.transport,
    provider: options.provider,
    now: options.now ?? (() => Date.now()),
  };

  // Gate first (locked/revoked/cross-scope fails here, before any storage or network work).
  // Resolved through the hub by reading the cached manifest.
  const cached = await getCachedManifest(deps, ref);

  // A conditional request is only possible when a transport exists AND the cached revision carries
  // a server-authoritative validator (a full base `etag`, never a digest and never a delta rev).
  const validator = cached ? authoritativeValidator(cached.manifest) : null;
  const canValidate = Boolean(deps.transport) && validator !== null;

  const decision = decideReuse(cached ? cached.ageMs : Number.POSITIVE_INFINITY, deps.config, {
    refresh: opts.refresh,
    hasValidator: canValidate,
  });

  // 1) Pure cache hit: reuse, do no network work, do not (re)build anything.
  if (decision.outcome === 'cache-hit' && cached) {
    return served(decision, cached.manifest);
  }

  // 2) Refused (stale under bounded-offline): never serve silently, never download implicitly.
  if (decision.outcome === 'refused') {
    return { decision, manifest: null, revision: null };
  }

  // 3) Revalidate: conditional GET with the server-authoritative ETag; a 304 keeps the cache.
  //    We only send `If-None-Match` with a real ETag — never an integrity digest — so a 304 can
  //    only ever confirm identity the server actually recognizes. This branch is unreachable for a
  //    delta revision (authoritativeValidator() returns null for those), which correctly falls
  //    through to acquisition: a delta chain has no server-side entity to validate against.
  if (decision.outcome === 'revalidate' && deps.transport && canValidate && validator !== null) {
    const resp = await deps.transport.request({
      url: manifestProbeUrl(ref),
      method: 'GET',
      headers: { 'If-None-Match': validator },
      signal: opts.signal,
    });
    if (resp.status === 304 && cached) {
      return served({ ...decision, outcome: 'revalidated' }, cached.manifest);
    }
    if (!resp.ok && !isManifestResponse(resp.body)) {
      throw new TransportError(
        `manifest probe failed with status ${resp.status}`,
        { details: { status: resp.status } },
      );
    }
    // 200 (or new etag): fall through to a full acquisition to get the new snapshot.
  }

  // 4) Acquire: stream a fresh snapshot straight into the atomic installer.
  if (!deps.provider) {
    throw new TransportError(
      'a snapshot provider is required to acquire data, but none was supplied',
    );
  }
  const downloader = deps.provider.createDownloader(opts.signal);
  const install = await deps.hub.installSnapshot(ref, downloader.download(opts.signal));
  const installed = await deps.hub.getActiveManifest(ref);
  if (!installed) {
    // Should be impossible: install() resolves only after the publish tx commits.
    throw new TransportError('snapshot install committed but no active manifest is visible');
  }
  return {
    decision: {
      ...decision,
      outcome: 'downloaded',
      reason: `${decision.reason}; acquired new snapshot revision ${install.datasetRevision}`,
    },
    manifest: installed,
    revision: install.datasetRevision,
    install,
  };
}

function served(decision: BootstrapDecision, manifest: ManifestRecord): BootstrapResult {
  return { decision, manifest, revision: manifest.datasetRevision };
}

/** Canonical manifest-probe URL for a dataset within a scope (host resolves the real endpoint). */
export function manifestProbeUrl(ref: DatasetRef): string {
  const enc = encodeURIComponent;
  return `/datasets/${enc(ref.datasetKey)}/manifest?scope=${enc(ref.scopeIdentity)}`;
}

/** Convenience: last-good revision from the cache, or null (used to keep last good on failure). */
export function lastGoodRevision(cached: CachedManifest | null): DatasetRevision | null {
  return cached ? cached.manifest.datasetRevision : null;
}

// Re-exported guards so callers can express the same failure semantics.
export { AccessDeniedError, RevokedError };
