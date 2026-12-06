/**
 * HostTransportBackend (P05-W03).
 *
 * Adapts the host {@link HostTransport} (see `transport/transport.ts`) to the protocol-agnostic
 * {@link SyncBackend}. KEEPS ALL HTTP/status/protocol semantics here so the policy layer only ever
 * sees typed domain results. It does NOT implement a second synchronization state machine (the
 * {@link SyncCoordinator} owns lifecycle).
 *
 * Responsibilities / guarantees:
 *  - Host-owned authentication is preserved: NO token refresh, NO auth headers are constructed.
 *    The host adds credentials; a `401` is surfaced as {@link SyncAccessBlockedError} so the host
 *    authenticates and the coordinator fails closed (never a silent bypass).
 *  - `AbortSignal` is propagated to every transport request.
 *  - Structured handling of `200/304/401/403/409`, network errors, and malformed responses.
 *  - Explicit response-kind discipline (see backend.ts): `changes` vs `snapshot` vs `no-change`
 *    vs `resync-required`; HTTP `304` is mapped to `not-modified` ONLY for conditional GET.
 */

import {
  SyncAccessBlockedError,
  SyncNetworkError,
  SyncProtocolError,
} from '../errors';
import type { DatasetRef, DatasetRevision } from '../types';
import type { HostTransport, TransportResponse } from '../transport/transport';
import type {
  SyncBackend,
  SyncCheckpoint,
  SnapshotResponse,
  ConditionalResponse,
  IncrementalResponse,
  IncrementalChanges,
  IncrementalOp,
  VersionedDeltaResponse,
  VersionedDeltaOp,
} from './backend';
import {
  HEADERS,
  chunksFromWire,
  deltaPath,
  incrementalPath,
  snapshotPath,
  validateChangesBody,
  validateDeltaBody,
  validateNoChangeBody,
  validateResyncBody,
  validateSnapshotBody,
} from './protocol';

export interface HostTransportBackendOptions {
  /** The host-owned authenticated transport. */
  readonly transport: HostTransport;
  /** Dataset definition version sent on every request (x-dataset-definition). */
  readonly definitionVersion: string;
  /** Optional URL prefix prepended to the endpoint paths (e.g. an API base). Default ''. */
  readonly baseUrl?: string;
}

function bodyOf(res: TransportResponse): unknown {
  // Non-secret body. May be a parsed JSON object or a JSON string depending on the host.
  const b = res.body;
  if (typeof b === 'string') {
    try {
      return JSON.parse(b);
    } catch {
      throw new SyncProtocolError('malformed protocol: response body is not valid JSON');
    }
  }
  return b;
}

export class HostTransportBackend implements SyncBackend {
  private readonly transport: HostTransport;
  private readonly definitionVersion: string;
  private readonly baseUrl: string;

  constructor(opts: HostTransportBackendOptions) {
    this.transport = opts.transport;
    this.definitionVersion = opts.definitionVersion;
    this.baseUrl = opts.baseUrl ?? '';
  }

  private async request(
    ref: DatasetRef,
    path: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<TransportResponse> {
    if (signal.aborted) throw new SyncNetworkError('request aborted before send');
    try {
      return await this.transport.request({
        url: `${this.baseUrl}${path}`,
        method: 'GET',
        headers: { ...headers },
        signal,
      });
    } catch (e) {
      // The host transport rejects on network failure / abort.
      if (signal.aborted) throw new SyncNetworkError('request aborted during transport', { cause: e });
      throw new SyncNetworkError('transport request failed', { cause: e });
    }
  }

  /** Map a non-2xx, non-304 status to a structured domain error/response. */
  private classifyStatus(res: TransportResponse, allow304: boolean): 'ok' | 'not-modified' | 'resync' {
    if (res.status === 304 && allow304) return 'not-modified';
    if (res.status === 401) {
      // Host must (re)authenticate. Never bypass.
      throw new SyncAccessBlockedError('authorization required (401); host must authenticate', {
        status: 401,
      });
    }
    if (res.status === 403) {
      throw new SyncAccessBlockedError('forbidden (403); failing closed', { status: 403 });
    }
    if (res.status === 409) return 'resync';
    if (res.status >= 200 && res.status < 300) return 'ok';
    throw new SyncProtocolError(`unexpected HTTP status ${res.status}`, { status: res.status });
  }

  private commonHeaders(): Record<string, string> {
    return { [HEADERS.DEFINITION_VERSION]: this.definitionVersion };
  }

  async fetchSnapshot(ref: DatasetRef, signal: AbortSignal): Promise<SnapshotResponse> {
    const res = await this.request(
      ref,
      snapshotPath(ref.scopeIdentity, ref.datasetKey),
      this.commonHeaders(),
      signal,
    );
    const kind = this.classifyStatus(res, /*allow304*/ false);
    if (kind === 'resync') {
      // 409 on a snapshot GET is not meaningful; treat as protocol failure.
      throw new SyncProtocolError('unexpected 409 on snapshot request', { status: 409 });
    }
    const body = validateSnapshotBody(bodyOf(res));
    return {
      kind: 'snapshot',
      chunks: chunksFromWire(body),
      checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.datasetRevision } : undefined,
      etag: res.etag,
      datasetRevision: body.datasetRevision,
    };
  }

  async fetchConditional(
    ref: DatasetRef,
    ifNoneMatch: string | null,
    signal: AbortSignal,
  ): Promise<ConditionalResponse> {
    const headers = this.commonHeaders();
    if (ifNoneMatch) headers[HEADERS.IF_NONE_MATCH] = ifNoneMatch;
    const res = await this.request(
      ref,
      snapshotPath(ref.scopeIdentity, ref.datasetKey),
      headers,
      signal,
    );
    const kind = this.classifyStatus(res, /*allow304*/ true);
    if (kind === 'not-modified') {
      return { kind: 'not-modified', etag: res.etag ?? ifNoneMatch ?? undefined };
    }
    if (kind === 'resync') {
      throw new SyncProtocolError('unexpected 409 on conditional request', { status: 409 });
    }
    const body = validateSnapshotBody(bodyOf(res));
    return {
      kind: 'snapshot',
      chunks: chunksFromWire(body),
      checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.datasetRevision } : undefined,
      etag: res.etag,
      datasetRevision: body.datasetRevision,
    };
  }

  async fetchIncremental(
    ref: DatasetRef,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
    cursor?: string | null,
  ): Promise<IncrementalResponse> {
    const headers = this.commonHeaders();
    if (since?.cursor) headers[HEADERS.SINCE_CURSOR] = since.cursor;
    if (cursor) headers[HEADERS.PAGE_CURSOR] = cursor;

    const res = await this.request(
      ref,
      incrementalPath(ref.scopeIdentity, ref.datasetKey),
      headers,
      signal,
    );
    // An incremental endpoint must NOT use HTTP 304 for "no change" — that's a conditional-GET
    // semantic. Respect 304 only if the server misuses it; map to application no-change.
    const kind = this.classifyStatus(res, /*allow304*/ true);
    if (kind === 'not-modified') {
      return { kind: 'no-change', checkpoint: since ?? undefined };
    }
    if (kind === 'resync') {
      return { kind: 'resync-required', reason: 'server 409 conflict' };
    }

    // The body discriminates: no-change | changes | snapshot | resync-required.
    const raw = bodyOf(res);
    const envelope = typeof raw === 'object' && raw !== null ? (raw as { type?: unknown }) : {};
    switch (envelope.type) {
      case 'no-change':
        return { kind: 'no-change', checkpoint: since ?? undefined };
      case 'resync-required':
        return { kind: 'resync-required', reason: validateResyncBody(raw).reason };
      case 'snapshot': {
        const body = validateSnapshotBody(raw);
        return {
          kind: 'snapshot',
          chunks: chunksFromWire(body),
          checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.datasetRevision } : undefined,
          etag: res.etag,
          datasetRevision: body.datasetRevision,
        };
      }
      case 'changes':
        return this.toChanges(validateChangesBody(raw), res.etag);
      default:
        throw new SyncProtocolError('malformed protocol: unknown incremental response type', {
          type: String(envelope.type),
        });
    }
  }

  private toChanges(body: ReturnType<typeof validateChangesBody>, etag?: string): IncrementalChanges {
    const upserts: (IncrementalOp & { op: 'upsert' })[] = [];
    const deletes: (IncrementalOp & { op: 'delete' })[] = [];
    for (const op of body.ops) {
      if (op.op === 'upsert') upserts.push({ op: 'upsert', key: op.key, value: op.value, opId: op.opId });
      else deletes.push({ op: 'delete', key: op.key, opId: op.opId });
    }
    return {
      kind: 'changes',
      intervalId: body.intervalId,
      fromCheckpoint: body.fromCursor,
      targetRevision: body.targetRevision,
      upserts,
      deletes,
      hasMore: body.hasMore,
      nextCursor: body.nextCursor,
      toCheckpoint: body.toCursor
        ? { cursor: body.toCursor, baseRevision: body.targetRevision }
        : undefined,
      etag,
    };
  }

  async fetchVersionedDelta(
    ref: DatasetRef,
    baseRevision: DatasetRevision,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<VersionedDeltaResponse> {
    const headers = this.commonHeaders();
    headers[HEADERS.DATASET_REVISION] = String(baseRevision);
    if (since?.cursor) headers[HEADERS.SINCE_CURSOR] = since.cursor;

    const res = await this.request(
      ref,
      deltaPath(ref.scopeIdentity, ref.datasetKey),
      headers,
      signal,
    );
    const kind = this.classifyStatus(res, /*allow304*/ true);
    if (kind === 'not-modified') {
      return { kind: 'no-change', checkpoint: since ?? undefined };
    }
    if (kind === 'resync') {
      return { kind: 'resync-required', reason: 'server 409 conflict/gap' };
    }
    const raw = bodyOf(res);
    const envelope = typeof raw === 'object' && raw !== null ? (raw as { type?: unknown }) : {};
    switch (envelope.type) {
      case 'no-change':
        return { kind: 'no-change', checkpoint: since ?? undefined };
      case 'resync-required':
        return { kind: 'resync-required', reason: validateResyncBody(raw).reason };
      case 'delta': {
        const body = validateDeltaBody(raw);
        const ops: VersionedDeltaOp[] = body.ops.map((o) =>
          o.op === 'upsert'
            ? { op: 'upsert', key: o.key, value: o.value }
            : { op: 'delete', key: o.key },
        );
        return {
          kind: 'delta',
          baseRevision: body.baseRevision,
          ops,
          checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.targetRevision } : undefined,
          etag: res.etag,
          targetRevision: body.targetRevision,
        };
      }
      default:
        throw new SyncProtocolError('malformed protocol: unknown delta response type', {
          type: String(envelope.type),
        });
    }
  }
}

/** Re-export the wire validator helpers so callers/tests have one import site. */
export {
  validateSnapshotBody,
  validateChangesBody,
  validateDeltaBody,
  validateNoChangeBody,
  validateResyncBody,
} from './protocol';
