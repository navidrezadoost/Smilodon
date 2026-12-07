/**
 * P05-W03 — wire protocol contract tests (P05-SYNC-PROTOCOL.md).
 *
 * Covers the validator/identity discipline at the protocol boundary:
 *  - WP-01: snapshot schema is shape-validated; malformed snapshots are rejected.
 *  - WP-05: a paginated change interval's identity fields (intervalId, fromCursor, cursors) are
 *           validated for self-consistency (hasMore ⇔ nextCursor, terminal ⇔ toCursor).
 *  - WP-07: the envelope carries an explicit protocol version; mismatch is a hard failure.
 *  - WP-08: missing/malformed metadata fails explicitly (never interpreted as success).
 *  - WP-09: an invalid/ambiguous page cannot pass validation (so the checkpoint can never advance).
 */
import { describe, it, expect } from 'vitest';
import {
  PROTOCOL_VERSION,
  validateEnvelope,
  validateSnapshotBody,
  validateChangesBody,
  validateDeltaBody,
  validateNoChangeBody,
  validateResyncBody,
  chunksFromWire,
} from '../../src/sync/protocol';
import { SyncProtocolError } from '../../src/errors';

const snap = (over: Record<string, unknown> = {}) => ({
  protocolVersion: PROTOCOL_VERSION,
  type: 'snapshot',
  datasetRevision: 7,
  chunks: [
    { index: 0, records: [{ key: 'a', value: 1 }, { key: 'b', value: 2 }] },
    { index: 1, records: [{ key: 'c', value: 3 }] },
  ],
  toCursor: 'c7',
  ...over,
});

const changes = (over: Record<string, unknown> = {}) => ({
  protocolVersion: PROTOCOL_VERSION,
  type: 'changes',
  intervalId: 'iv-1',
  fromCursor: 'c7',
  ops: [
    { op: 'upsert', key: 'a', value: 10, opId: 'o1' },
    { op: 'delete', key: 'b', opId: 'o2' },
  ],
  hasMore: false,
  toCursor: 'c8',
  ...over,
});

describe('P05-W03 — protocol: envelope (WP-07)', () => {
  it('accepts a valid envelope', () => {
    expect(validateEnvelope(snap()).type).toBe('snapshot');
  });

  it('rejects a non-object body', () => {
    expect(() => validateEnvelope(null)).toThrow(SyncProtocolError);
    expect(() => validateEnvelope('x')).toThrow(SyncProtocolError);
    expect(() => validateEnvelope([])).toThrow(SyncProtocolError);
  });

  it('rejects an unsupported protocol version', () => {
    expect(() => validateEnvelope({ protocolVersion: PROTOCOL_VERSION + 1, type: 'snapshot' })).toThrow(
      /unsupported protocol version/,
    );
  });

  it('rejects a missing discriminator', () => {
    expect(() => validateEnvelope({ protocolVersion: PROTOCOL_VERSION })).toThrow(/discriminator/);
  });
});

describe('P05-W03 — protocol: snapshot (WP-01, WP-08)', () => {
  it('validates a well-formed snapshot and converts to chunks', () => {
    const body = validateSnapshotBody(snap());
    expect(body.datasetRevision).toBe(7);
    const chunks = chunksFromWire(body);
    expect(chunks.map((c) => c.index)).toEqual([0, 1]);
    expect(chunks[0].records).toEqual([
      { key: 'a', value: 1 },
      { key: 'b', value: 2 },
    ]);
  });

  it('rejects a snapshot missing datasetRevision (WP-08)', () => {
    const { datasetRevision: _omit, ...rest } = snap();
    expect(() => validateSnapshotBody(rest)).toThrow(/datasetRevision/);
  });

  it('rejects a snapshot whose chunks is not an array (WP-08)', () => {
    expect(() => validateSnapshotBody(snap({ chunks: 'nope' }))).toThrow(/chunks/);
  });

  it('rejects a record missing its key (WP-08)', () => {
    expect(() =>
      validateSnapshotBody(snap({ chunks: [{ index: 0, records: [{ value: 1 }] }] })),
    ).toThrow(/key/);
  });

  it('rejects a wrong discriminator', () => {
    expect(() => validateSnapshotBody(snap({ type: 'changes' }))).toThrow(/expected snapshot/);
  });
});

describe('P05-W03 — protocol: incremental changes (WP-04, WP-05, WP-09)', () => {
  it('validates upserts AND explicit tombstones (WP-04)', () => {
    const body = validateChangesBody(changes());
    expect(body.ops).toHaveLength(2);
    expect(body.ops[0]).toMatchObject({ op: 'upsert', key: 'a', opId: 'o1' });
    expect(body.ops[1]).toMatchObject({ op: 'delete', key: 'b', opId: 'o2' });
  });

  it('rejects a non-terminal page with no nextCursor (WP-05, WP-09)', () => {
    expect(() => validateChangesBody(changes({ hasMore: true }))).toThrow(/nextCursor/);
  });

  it('rejects a terminal page with no toCursor (WP-05, WP-09)', () => {
    const { toCursor: _omit, ...rest } = changes();
    expect(() => validateChangesBody(rest)).toThrow(/toCursor/);
  });

  it('accepts a non-terminal page with a cursor', () => {
    const body = validateChangesBody(changes({ hasMore: true, nextCursor: 'p2', toCursor: undefined }));
    expect(body.hasMore).toBe(true);
    expect(body.nextCursor).toBe('p2');
  });

  it('rejects an op with an invalid discriminator (WP-08)', () => {
    expect(() =>
      validateChangesBody(changes({ ops: [{ op: 'sneaky', key: 'a' }] })),
    ).toThrow(/op is invalid/);
  });

  it('rejects a page missing its fromCursor (WP-05, WP-09)', () => {
    const { fromCursor: _omit, ...rest } = changes();
    expect(() => validateChangesBody(rest)).toThrow(/fromCursor/);
  });

  it('rejects a non-boolean hasMore (WP-08)', () => {
    expect(() => validateChangesBody(changes({ hasMore: 'yes' }))).toThrow(/hasMore/);
  });
});

describe('P05-W03 — protocol: delta / no-change / resync', () => {
  it('validates a delta body', () => {
    const body = validateDeltaBody({
      protocolVersion: PROTOCOL_VERSION,
      type: 'delta',
      baseRevision: 3,
      targetRevision: 4,
      ops: [{ op: 'upsert', key: 'a', value: 1 }],
    });
    expect(body.baseRevision).toBe(3);
    expect(body.targetRevision).toBe(4);
  });

  it('validates a no-change body (application-level, distinct from HTTP 304)', () => {
    const body = validateNoChangeBody({ protocolVersion: PROTOCOL_VERSION, type: 'no-change', toCursor: 'c9' });
    expect(body.type).toBe('no-change');
    expect(body.toCursor).toBe('c9');
  });

  it('validates a resync-required body', () => {
    const body = validateResyncBody({ protocolVersion: PROTOCOL_VERSION, type: 'resync-required', reason: 'gap' });
    expect(body.reason).toBe('gap');
  });

  it('rejects a resync-required body with no reason (WP-08)', () => {
    expect(() => validateResyncBody({ protocolVersion: PROTOCOL_VERSION, type: 'resync-required' })).toThrow(
      /reason/,
    );
  });
});
