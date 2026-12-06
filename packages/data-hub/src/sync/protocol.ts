/**
 * P05 synchronization wire protocol (P05-W03).
 *
 * Defines the versioned JSON wire contracts exchanged over the host {@link HostTransport}, the
 * validators that reject malformed/ambiguous responses (fail explicitly — never interpret a
 * malformed response as a successful synchronization), and the status→response mapping used by
 * {@link HostTransportBackend}.
 *
 * ### Identity separation (P05-SYNC-PROTOCOL.md §A)
 *
 * These are DISTINCT values and MUST NOT be assumed equal:
 *  - `protocolVersion`      — wire schema version (this module's `PROTOCOL_VERSION`);
 *  - `datasetRevision`      — the authoritative monotonic dataset revision;
 *  - `snapshotGeneration`   — server-side snapshot generation (diagnostic / fencing, server-owned);
 *  - `cursor` (checkpoint)  — opaque incremental cursor;
 *  - `etag`                 — an HTTP representation validator (possibly WEAK). It is NOT proof of
 *                             integrity and is NOT a substitute for `datasetRevision`.
 *
 * ### HTTP status semantics (§C)
 *
 *  - `200` → a body (snapshot / changes page / delta / no-change);
 *  - `304` → NOT MODIFIED (only meaningful for conditional GET; never for incremental endpoints);
 *  - `401` → authorization required/invalid → the HOST authenticates (never bypassed here);
 *  - `403` → forbidden → fail closed (no publication);
 *  - `409` → conflict / gap → resync-required;
 *  - other non-2xx → protocol/network failure.
 */

import { SyncProtocolError } from '../errors';
import type { SnapshotChunk } from '../types';

/** Current wire protocol version. Bumped on any breaking wire shape change. */
export const PROTOCOL_VERSION = 1;

/** Header names used by the wire protocol. */
export const HEADERS = {
  /** Client → server: the checkpoint cursor to fetch changes from. */
  SINCE_CURSOR: 'x-sync-since',
  /** Client → server: the dataset definition version. */
  DEFINITION_VERSION: 'x-dataset-definition',
  /** Client → server: the page cursor for a paginated change interval. */
  PAGE_CURSOR: 'x-sync-cursor',
  /** Server → client: the dataset revision this response represents. */
  DATASET_REVISION: 'x-dataset-revision',
  /** Server → client: the change interval id (must be stable across pages). */
  INTERVAL_ID: 'x-sync-interval',
  /** Server → client: `1` if more pages, `0` otherwise. */
  HAS_MORE: 'x-sync-has-more',
  /** Server → client: the checkpoint cursor after this interval completes. */
  TO_CURSOR: 'x-sync-to',
  /** Server → client: the from-checkpoint the server bound this page to (echo). */
  FROM_CURSOR: 'x-sync-from',
  /** Standard representation validator (possibly weak). */
  ETAG: 'etag',
  /** Standard conditional request header. */
  IF_NONE_MATCH: 'if-none-match',
} as const;

/** Build the endpoint path for a dataset/scope. Consumers supply the base URL on the host side. */
export function snapshotPath(scope: string, dataset: string): string {
  return `/datasets/${encodeURIComponent(scope)}/${encodeURIComponent(dataset)}/snapshot`;
}
export function incrementalPath(scope: string, dataset: string): string {
  return `/datasets/${encodeURIComponent(scope)}/${encodeURIComponent(dataset)}/changes`;
}
export function deltaPath(scope: string, dataset: string): string {
  return `/datasets/${encodeURIComponent(scope)}/${encodeURIComponent(dataset)}/delta`;
}

// ---------------------------------------------------------------------------
// Wire payload shapes (JSON)
// ---------------------------------------------------------------------------

/** A record as it appears on the wire. */
export interface WireRecord {
  readonly key: string;
  readonly value: unknown;
}

/** Snapshot body. */
export interface WireSnapshotBody {
  readonly protocolVersion: number;
  readonly type: 'snapshot';
  readonly datasetRevision: number;
  readonly chunks: ReadonlyArray<{ readonly index: number; readonly records: ReadonlyArray<WireRecord> }>;
  readonly toCursor?: string;
}

/** A change op on the wire. `op:'delete'` is an explicit tombstone. */
export type WireChangeOp =
  | { readonly op: 'upsert'; readonly key: string; readonly value: unknown; readonly opId?: string }
  | { readonly op: 'delete'; readonly key: string; readonly opId?: string };

/** Incremental changes page body. */
export interface WireChangesBody {
  readonly protocolVersion: number;
  readonly type: 'changes';
  readonly intervalId: string;
  readonly fromCursor: string;
  readonly targetRevision?: number;
  readonly ops: ReadonlyArray<WireChangeOp>;
  readonly hasMore: boolean;
  readonly nextCursor?: string;
  readonly toCursor?: string;
}

/** Versioned-delta body. */
export interface WireDeltaBody {
  readonly protocolVersion: number;
  readonly type: 'delta';
  readonly baseRevision: number;
  readonly targetRevision?: number;
  readonly ops: ReadonlyArray<WireChangeOp>;
  readonly toCursor?: string;
}

/** Explicit no-change body (application-level; distinct from HTTP 304). */
export interface WireNoChangeBody {
  readonly protocolVersion: number;
  readonly type: 'no-change';
  readonly toCursor?: string;
}

/** Explicit resync directive body. */
export interface WireResyncBody {
  readonly protocolVersion: number;
  readonly type: 'resync-required';
  readonly reason: string;
}

export type WireBody =
  | WireSnapshotBody
  | WireChangesBody
  | WireDeltaBody
  | WireNoChangeBody
  | WireResyncBody;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function requireString(o: Record<string, unknown>, field: string, ctx: string): string {
  const v = o[field];
  if (typeof v !== 'string' || v.length === 0) {
    throw new SyncProtocolError(`malformed protocol: ${ctx}.${field} must be a non-empty string`, {
      field,
      context: ctx,
    });
  }
  return v;
}

function requireNumber(o: Record<string, unknown>, field: string, ctx: string): number {
  const v = o[field];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new SyncProtocolError(`malformed protocol: ${ctx}.${field} must be a finite number`, {
      field,
      context: ctx,
    });
  }
  return v;
}

function optionalString(o: Record<string, unknown>, field: string): string | undefined {
  const v = o[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') {
    throw new SyncProtocolError(`malformed protocol: ${field} must be a string`, { field });
  }
  return v;
}

function requireArray(o: Record<string, unknown>, field: string, ctx: string): readonly unknown[] {
  const v = o[field];
  if (!Array.isArray(v)) {
    throw new SyncProtocolError(`malformed protocol: ${ctx}.${field} must be an array`, {
      field,
      context: ctx,
    });
  }
  return v;
}

/** Validate the common envelope (protocolVersion + discriminator). Returns the body object. */
export function validateEnvelope(input: unknown): { body: Record<string, unknown>; type: string } {
  if (!isObj(input)) {
    throw new SyncProtocolError('malformed protocol: response body is not an object');
  }
  const version = input['protocolVersion'];
  if (version !== PROTOCOL_VERSION) {
    throw new SyncProtocolError('unsupported protocol version', {
      got: version,
      expected: PROTOCOL_VERSION,
    });
  }
  const type = input['type'];
  if (typeof type !== 'string') {
    throw new SyncProtocolError('malformed protocol: missing discriminator `type`');
  }
  return { body: input, type };
}

function validateOps(arr: readonly unknown[], ctx: string): WireChangeOp[] {
  return arr.map((raw, i) => {
    if (!isObj(raw)) {
      throw new SyncProtocolError(`malformed protocol: ${ctx}[${i}] is not an object`);
    }
    const op = raw['op'];
    if (op !== 'upsert' && op !== 'delete') {
      throw new SyncProtocolError(`malformed protocol: ${ctx}[${i}].op is invalid`, {
        op: String(op),
      });
    }
    const key = requireString(raw, 'key', `${ctx}[${i}]`);
    const opId = optionalString(raw, 'opId');
    if (op === 'upsert') {
      return { op: 'upsert', key, value: raw['value'], opId };
    }
    return { op: 'delete', key, opId };
  });
}

/** Validate a snapshot body. */
export function validateSnapshotBody(input: unknown): WireSnapshotBody {
  const { body, type } = validateEnvelope(input);
  if (type !== 'snapshot') {
    throw new SyncProtocolError(`malformed protocol: expected snapshot, got ${type}`, { type });
  }
  const datasetRevision = requireNumber(body, 'datasetRevision', 'snapshot');
  const rawChunks = requireArray(body, 'chunks', 'snapshot');
  const chunks = rawChunks.map((c, i) => {
    if (!isObj(c)) throw new SyncProtocolError(`malformed protocol: snapshot.chunks[${i}] not an object`);
    const index = requireNumber(c, 'index', `snapshot.chunks[${i}]`);
    const records = requireArray(c, 'records', `snapshot.chunks[${i}]`).map((r, j) => {
      if (!isObj(r)) throw new SyncProtocolError(`malformed protocol: record[${i}][${j}] not an object`);
      return { key: requireString(r, 'key', `record[${i}][${j}]`), value: r['value'] };
    });
    return { index, records };
  });
  const toCursor = optionalString(body, 'toCursor');
  return { protocolVersion: PROTOCOL_VERSION, type: 'snapshot', datasetRevision, chunks, toCursor };
}

/** Validate an incremental changes page body. */
export function validateChangesBody(input: unknown): WireChangesBody {
  const { body, type } = validateEnvelope(input);
  if (type !== 'changes') {
    throw new SyncProtocolError(`malformed protocol: expected changes, got ${type}`, { type });
  }
  const intervalId = requireString(body, 'intervalId', 'changes');
  const fromCursor = requireString(body, 'fromCursor', 'changes');
  const ops = validateOps(requireArray(body, 'ops', 'changes'), 'changes.ops');
  const hasMore = body['hasMore'];
  if (typeof hasMore !== 'boolean') {
    throw new SyncProtocolError('malformed protocol: changes.hasMore must be a boolean');
  }
  const nextCursor = optionalString(body, 'nextCursor');
  const toCursor = optionalString(body, 'toCursor');
  if (hasMore && !nextCursor) {
    throw new SyncProtocolError('malformed protocol: changes.hasMore=true requires nextCursor');
  }
  if (!hasMore && !toCursor) {
    throw new SyncProtocolError('malformed protocol: terminal changes page requires toCursor');
  }
  const targetRevision = body['targetRevision'] === undefined ? undefined : requireNumber(body, 'targetRevision', 'changes');
  return {
    protocolVersion: PROTOCOL_VERSION,
    type: 'changes',
    intervalId,
    fromCursor,
    targetRevision,
    ops,
    hasMore,
    nextCursor,
    toCursor,
  };
}

/** Validate a versioned-delta body. */
export function validateDeltaBody(input: unknown): WireDeltaBody {
  const { body, type } = validateEnvelope(input);
  if (type !== 'delta') {
    throw new SyncProtocolError(`malformed protocol: expected delta, got ${type}`, { type });
  }
  const baseRevision = requireNumber(body, 'baseRevision', 'delta');
  const ops = validateOps(requireArray(body, 'ops', 'delta'), 'delta.ops');
  const toCursor = optionalString(body, 'toCursor');
  const targetRevision = body['targetRevision'] === undefined ? undefined : requireNumber(body, 'targetRevision', 'delta');
  return { protocolVersion: PROTOCOL_VERSION, type: 'delta', baseRevision, targetRevision, ops, toCursor };
}

/** Validate a no-change body. */
export function validateNoChangeBody(input: unknown): WireNoChangeBody {
  const { body, type } = validateEnvelope(input);
  if (type !== 'no-change') {
    throw new SyncProtocolError(`malformed protocol: expected no-change, got ${type}`, { type });
  }
  return { protocolVersion: PROTOCOL_VERSION, type: 'no-change', toCursor: optionalString(body, 'toCursor') };
}

/** Validate a resync-required body. */
export function validateResyncBody(input: unknown): WireResyncBody {
  const { body, type } = validateEnvelope(input);
  if (type !== 'resync-required') {
    throw new SyncProtocolError(`malformed protocol: expected resync-required, got ${type}`, { type });
  }
  return {
    protocolVersion: PROTOCOL_VERSION,
    type: 'resync-required',
    reason: requireString(body, 'reason', 'resync-required'),
  };
}

/** Convert wire record chunks → SnapshotChunk[] (typed). */
export function chunksFromWire(body: WireSnapshotBody): SnapshotChunk[] {
  return body.chunks.map((c) => ({
    index: c.index,
    records: c.records.map((r) => ({ key: r.key, value: r.value })),
  }));
}
