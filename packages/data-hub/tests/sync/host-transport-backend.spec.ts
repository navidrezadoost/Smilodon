/**
 * P05-W03 — HostTransportBackend contract tests.
 *
 * A scripted fake `HostTransport` returns raw `TransportResponse`s (status/headers/body) so the
 * tests exercise the STATUS → domain mapping and the wire-validator integration:
 *  - WP-02: a conditional 304 maps to `not-modified` (representation validator).
 *  - WP-04: an incremental `changes` page exposes upserts AND tombstones as distinct ops.
 *  - WP-07: a protocol-version mismatch / malformed body fails explicitly (SyncProtocolError).
 *  - WP-11: a 401 is surfaced as an auth-required error (host authenticates; never bypassed).
 *  - WP-12: a 403 fails closed (SyncAccessBlockedError) — no publication possible.
 *  - WP-05/07: incremental `no-change` (200 + body) is application-level, NOT `not-modified`;
 *             a 409 maps to `resync-required`.
 *  - Cancellation: the AbortSignal is propagated to the host transport.
 */
import { describe, it, expect } from 'vitest';
import { HostTransportBackend } from '../../src/sync/host-transport-backend';
import { PROTOCOL_VERSION, HEADERS } from '../../src/sync/protocol';
import type { HostTransport, TransportRequest, TransportResponse } from '../../src/transport/transport';
import { SyncAccessBlockedError, SyncNetworkError, SyncProtocolError } from '../../src/errors';
import { REF } from '../helpers';

const DEF = 'v1';

/** A scripted transport: returns `responses` in order, records requests. */
class FakeTransport implements HostTransport {
  readonly requests: TransportRequest[] = [];
  constructor(private readonly queue: Array<TransportResponse | Error>) {}
  async request(req: TransportRequest): Promise<TransportResponse> {
    this.requests.push(req);
    const next = this.queue.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error('FakeTransport: no scripted response');
    return next;
  }
}

function backend(queue: Array<TransportResponse | Error>) {
  const transport = new FakeTransport(queue);
  return { transport, backend: new HostTransportBackend({ transport, definitionVersion: DEF }) };
}

const snapBody = (over: Record<string, unknown> = {}) => ({
  protocolVersion: PROTOCOL_VERSION,
  type: 'snapshot',
  datasetRevision: 5,
  chunks: [{ index: 0, records: [{ key: 'a', value: 1 }] }],
  toCursor: 'c5',
  ...over,
});

describe('P05-W03 — HostTransportBackend: snapshot + conditional (WP-02)', () => {
  it('fetchSnapshot maps a 200 snapshot body to SnapshotResponse', async () => {
    const { backend: be } = backend([{ ok: true, status: 200, etag: '"s5"', body: snapBody() }]);
    const res = await be.fetchSnapshot(REF, new AbortController().signal);
    expect(res.kind).toBe('snapshot');
    expect(res.datasetRevision).toBe(5);
    expect(res.etag).toBe('"s5"');
    expect(res.checkpoint).toEqual({ cursor: 'c5', baseRevision: 5 });
    expect(res.chunks).toHaveLength(1);
  });

  it('fetchConditional maps a 304 to not-modified (WP-02)', async () => {
    const { transport, backend: be } = backend([{ ok: false, status: 304 }]);
    const res = await be.fetchConditional(REF, '"s5"', new AbortController().signal);
    expect(res).toEqual({ kind: 'not-modified', etag: '"s5"' });
    // The conditional header was sent.
    expect(transport.requests[0].headers?.[HEADERS.IF_NONE_MATCH]).toBe('"s5"');
  });

  it('fetchConditional maps a 200 to a new snapshot', async () => {
    const { backend: be } = backend([{ ok: true, status: 200, etag: '"s6"', body: snapBody({ datasetRevision: 6 }) }]);
    const res = await be.fetchConditional(REF, '"s5"', new AbortController().signal);
    expect(res.kind).toBe('snapshot');
    if (res.kind === 'snapshot') expect(res.datasetRevision).toBe(6);
  });
});

describe('P05-W03 — HostTransportBackend: incremental (WP-04, WP-05)', () => {
  it('maps a changes page exposing upserts AND tombstones distinctly (WP-04)', async () => {
    const { backend: be } = backend([
      {
        ok: true,
        status: 200,
        etag: '"c8"',
        body: {
          protocolVersion: PROTOCOL_VERSION,
          type: 'changes',
          intervalId: 'iv-1',
          fromCursor: 'c7',
          ops: [
            { op: 'upsert', key: 'a', value: 1 },
            { op: 'delete', key: 'b' },
          ],
          hasMore: false,
          toCursor: 'c8',
        },
      },
    ]);
    const res = await be.fetchIncremental(REF, { cursor: 'c7' }, new AbortController().signal, null);
    expect(res.kind).toBe('changes');
    if (res.kind === 'changes') {
      expect(res.upserts).toHaveLength(1);
      expect(res.deletes).toHaveLength(1);
      expect(res.deletes[0].key).toBe('b');
      expect(res.toCheckpoint).toEqual({ cursor: 'c8', baseRevision: undefined });
      expect(res.etag).toBe('"c8"');
    }
  });

  it('passes the page cursor to the next request via the header (WP-05)', async () => {
    const { transport, backend: be } = backend([
      {
        ok: true,
        status: 200,
        body: {
          protocolVersion: PROTOCOL_VERSION,
          type: 'changes',
          intervalId: 'iv-1',
          fromCursor: 'c7',
          ops: [{ op: 'upsert', key: 'a', value: 1 }],
          hasMore: true,
          nextCursor: 'p2',
        },
      },
    ]);
    const res = await be.fetchIncremental(REF, { cursor: 'c7' }, new AbortController().signal, 'p2');
    expect(res.kind).toBe('changes');
    expect(transport.requests[0].headers?.[HEADERS.PAGE_CURSOR]).toBe('p2');
    expect(transport.requests[0].headers?.[HEADERS.SINCE_CURSOR]).toBe('c7');
  });

  it('maps an application-level no-change body to `no-change` (NOT not-modified)', async () => {
    const { backend: be } = backend([
      { ok: true, status: 200, body: { protocolVersion: PROTOCOL_VERSION, type: 'no-change', toCursor: 'c9' } },
    ]);
    const res = await be.fetchIncremental(REF, { cursor: 'c7' }, new AbortController().signal, null);
    expect(res.kind).toBe('no-change');
  });

  it('maps a 409 on incremental to resync-required', async () => {
    const { backend: be } = backend([{ ok: false, status: 409 }]);
    const res = await be.fetchIncremental(REF, { cursor: 'c7' }, new AbortController().signal, null);
    expect(res.kind).toBe('resync-required');
  });
});

describe('P05-W03 — HostTransportBackend: explicit failures (WP-07, WP-11, WP-12)', () => {
  it('401 → SyncAccessBlockedError (host authenticates; never bypassed) (WP-11)', async () => {
    const { backend: be } = backend([{ ok: false, status: 401 }]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncAccessBlockedError,
    );
  });

  it('403 → SyncAccessBlockedError (fails closed) (WP-12)', async () => {
    const { backend: be } = backend([{ ok: false, status: 403 }]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncAccessBlockedError,
    );
  });

  it('protocol-version mismatch → SyncProtocolError (WP-07)', async () => {
    const { backend: be } = backend([
      { ok: true, status: 200, body: snapBody({ protocolVersion: PROTOCOL_VERSION + 99 }) },
    ]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncProtocolError,
    );
  });

  it('malformed JSON body → SyncProtocolError', async () => {
    const { backend: be } = backend([{ ok: true, status: 200, body: '{not json' }]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncProtocolError,
    );
  });

  it('empty/unknown body → SyncProtocolError', async () => {
    const { backend: be } = backend([{ ok: true, status: 200, body: undefined }]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncProtocolError,
    );
  });

  it('transport rejection → SyncNetworkError (retryable)', async () => {
    const { backend: be } = backend([new Error('econnreset')]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncNetworkError,
    );
  });

  it('unexpected 5xx → SyncProtocolError', async () => {
    const { backend: be } = backend([{ ok: false, status: 500 }]);
    await expect(be.fetchSnapshot(REF, new AbortController().signal)).rejects.toBeInstanceOf(
      SyncProtocolError,
    );
  });
});

describe('P05-W03 — HostTransportBackend: cancellation + headers', () => {
  it('propagates the AbortSignal to the host transport', async () => {
    const { transport, backend: be } = backend([{ ok: true, status: 200, body: snapBody() }]);
    const ctrl = new AbortController();
    await be.fetchSnapshot(REF, ctrl.signal);
    expect(transport.requests[0].signal).toBe(ctrl.signal);
    expect(transport.requests[0].method).toBe('GET');
    expect(transport.requests[0].headers?.[HEADERS.DEFINITION_VERSION]).toBe(DEF);
  });

  it('rejects immediately when the signal is already aborted (no request sent)', async () => {
    const { transport, backend: be } = backend([{ ok: true, status: 200, body: snapBody() }]);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(be.fetchSnapshot(REF, ctrl.signal)).rejects.toBeInstanceOf(SyncNetworkError);
    expect(transport.requests).toHaveLength(0);
  });

  it('does not construct auth headers (host-owned authentication)', async () => {
    const { transport, backend: be } = backend([{ ok: true, status: 200, body: snapBody() }]);
    await be.fetchSnapshot(REF, new AbortController().signal);
    const names = Object.keys(transport.requests[0].headers ?? {}).map((h) => h.toLowerCase());
    expect(names).not.toContain('authorization');
    expect(names).not.toContain('cookie');
  });
});
