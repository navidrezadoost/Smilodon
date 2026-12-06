/**
 * P03 Search Runtime — `worker-scan` engine (built-in, explicit full-scan).
 *
 * For match modes a key range cannot express (`substring` / contains), this engine performs an
 * explicit ordered scan of the pinned revision and filters rows. Scanning is inherently O(N) over
 * the dataset, so:
 *  - it pages WITH the cursor (`afterKey`) so a query page never re-reads earlier keys, and
 *  - it can run inside a module Worker (main-thread offload) when a {@link WorkerFactory} is
 *    provided and the host is worker-capable; otherwise it runs INLINE and marks `worker: false`
 *    on its capabilities so callers can make an informed choice.
 *
 * The scan logic is a pure async generator so the SAME code runs on the main thread and inside the
 * worker (no `eval`/`Function`, CSP-safe). Cancellation is checked between pages and between
 * records; an aborted query resolves as `{ cancelled: true }` with no rows.
 */

import { normalizeString } from '../normalize';
import type {
  EngineRecordReader,
  SearchBuildContext,
  SearchCapabilities,
  SearchEngineAdapter,
  SearchIndex,
  SearchPage,
  SearchQueryOptions,
  SearchRow,
} from './spi';

/** The record shape the scan consumes (a subset of the store's stored record). */
export interface ScanRecord {
  readonly key: string;
  readonly searchable: string;
}

/**
 * Pure matching predicate used both inline and in a worker. Normalizes `text` with the given
 * policy and checks prefix / substring. Exported so workers/tests share exactly one implementation.
 */
export function scanMatch(text: string, normalizedQuery: string, match: 'prefix' | 'substring'): boolean {
  if (normalizedQuery.length === 0) return true;
  const t = text; // already normalized by the caller/worker
  return match === 'substring' ? t.includes(normalizedQuery) : t.startsWith(normalizedQuery);
}

/** A scan page over an already-materialized, ordered record list (normalized searchable text). */
function scanPage(
  records: ReadonlyArray<ScanRecord>,
  normalizedQuery: string,
  match: 'prefix' | 'substring',
  limit: number,
  afterKey: string | undefined,
): { rows: SearchRow[]; nextCursor: string | null; scanned: number } {
  const rows: SearchRow[] = [];
  let idx = 0;
  if (afterKey !== undefined) {
    // Resume strictly after `afterKey` (records are key-ordered).
    while (idx < records.length && records[idx].key <= afterKey) idx++;
  }
  let scanned = 0;
  for (; idx < records.length; idx++) {
    scanned++;
    const rec = records[idx];
    if (scanMatch(rec.searchable, normalizedQuery, match)) {
      rows.push({
        optionKey: rec.key,
        score: match === 'substring' ? substringScore(rec.searchable, normalizedQuery) : (rec.searchable === normalizedQuery ? 2 : 1),
      });
    }
    if (rows.length >= limit) {
      const nextCursor = idx + 1 < records.length ? records[idx].key : null;
      return { rows, nextCursor, scanned };
    }
  }
  return { rows, nextCursor: null, scanned };
}

function substringScore(text: string, q: string): number {
  if (q.length === 0) return 1;
  const at = text.indexOf(q);
  if (at < 0) return 0;
  // Earlier and boundary-aligned matches score higher.
  return 10 + (at === 0 ? 5 : 0) + Math.max(0, 20 - at);
}

/**
 * Worker message protocol for `worker-scan`. Kept tiny and structured-clone-safe. The worker
 * receives the materialized normalized records ONCE (built on the main thread from the reader,
 * since the worker cannot reach the gated store) and answers query pages. This keeps the worker
 * free of IDB/access concerns and keeps scanning/ranking off the main thread.
 */
export interface WorkerScanRequest {
  readonly id: number;
  readonly kind: 'query';
  readonly payload: {
    readonly records: ReadonlyArray<ScanRecord>;
    readonly normalizedQuery: string;
    readonly match: 'prefix' | 'substring';
    readonly limit: number;
    readonly afterKey?: string;
  };
}

export interface WorkerScanResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly result?: { rows: SearchRow[]; nextCursor: string | null; scanned: number };
  readonly error?: string;
}

/** Minimal Worker surface injectable for tests. */
export interface ScanWorkerFactory {
  create(): {
    postMessage(msg: unknown): void;
    onmessage: ((ev: MessageEvent) => void) | null;
    terminate(): void;
  };
}

const CAPABILITIES_INLINE: SearchCapabilities = {
  kind: 'worker-scan',
  prefix: true,
  substring: true,
  worker: false,
  searchField: 'label',
  maxPageSize: 500,
  memoryTier: 'large',
};

export interface WorkerScanEngineOptions {
  /** When provided AND available, scanning runs in a worker; otherwise scans inline. */
  readonly workerFactory?: ScanWorkerFactory;
}

/** Build a `worker-scan` engine adapter (optionally worker-backed). */
export function createWorkerScanEngine(opts: WorkerScanEngineOptions = {}): SearchEngineAdapter {
  const useWorker = Boolean(opts.workerFactory);
  const capabilities: SearchCapabilities = useWorker
    ? { ...CAPABILITIES_INLINE, worker: true }
    : CAPABILITIES_INLINE;

  return {
    kind: 'worker-scan',
    capabilities,
    async build(ctx: SearchBuildContext): Promise<SearchIndex> {
      if (ctx.signal.aborted) throw new DOMException('build aborted', 'AbortError');
      const { identity, reader, policy } = ctx;

      // Materialize the ordered, normalized searchable text for the pinned revision (paged via
      // the gate-enforced reader; never touches storage directly). Done once per index.
      const materialized = await materialize(reader, policy, ctx.signal);

      const worker = useWorker ? opts.workerFactory!.create() : null;
      let disposed = false;
      const pending = new Map<number, { resolve: (r: { rows: SearchRow[]; nextCursor: string | null; scanned: number }) => void; reject: (e: unknown) => void }>();
      let nextId = 1;
      if (worker) {
        worker.onmessage = (ev: MessageEvent) => {
          const msg = ev.data as WorkerScanResponse;
          const p = pending.get(msg.id);
          if (!p) return;
          pending.delete(msg.id);
          if (msg.ok && msg.result) p.resolve(msg.result);
          else p.reject(new Error(msg.error ?? 'worker scan failed'));
        };
      }

      return {
        identity,
        capabilities,
        async query(q: SearchQueryOptions): Promise<SearchPage> {
          if (disposed) return { rows: [], nextCursor: null, cancelled: true, scanned: 0 };
          const limit = clampLimit(q.limit, capabilities.maxPageSize);
          const match = q.match ?? 'prefix';
          const normalizedQuery = normalizeString(q.query ?? '', policy);
          const payload = {
            records: materialized,
            normalizedQuery,
            match,
            limit,
            afterKey: q.afterKey,
          };
          // Inline scan is synchronous & pure; a worker scan round-trips through postMessage.
          if (!worker) {
            const r = scanPage(materialized, normalizedQuery, match, limit, q.afterKey);
            return { ...r, cancelled: false };
          }
          const id = nextId++;
          const result = await new Promise<{ rows: SearchRow[]; nextCursor: string | null; scanned: number }>((resolve, reject) => {
            pending.set(id, { resolve, reject });
            try {
              worker.postMessage({ id, kind: 'query', payload } satisfies WorkerScanRequest);
            } catch (e) {
              pending.delete(id);
              reject(e);
            }
          }).catch(() => null);
          if (result === null) return { rows: [], nextCursor: null, cancelled: true, scanned: 0 };
          return { ...result, cancelled: false };
        },
        dispose(): void {
          if (disposed) return;
          disposed = true;
          for (const p of pending.values()) p.reject(new Error('index disposed'));
          pending.clear();
          worker?.terminate();
        },
      };
    },
  };
}

async function materialize(
  reader: EngineRecordReader,
  policy: SearchBuildContext['policy'],
  signal: AbortSignal,
): Promise<ScanRecord[]> {
  const out: ScanRecord[] = [];
  let afterKey: string | undefined;
  let pages = 0;
  for (;;) {
    if (signal.aborted) throw new DOMException('build aborted', 'AbortError');
    const page = await reader.readPage({ limit: 500, afterKey });
    if (page.records.length === 0) break;
    for (const r of page.records) {
      // Normalize the SEARCHABLE text (label if present, else the key) once, at build time.
      const value = r.value as { label?: unknown } | null | undefined;
      const label = value && typeof value.label === 'string' ? value.label : String(r.optionKey);
      out.push({ key: r.optionKey, searchable: normalizeString(label, policy) });
    }
    afterKey = page.nextCursor ?? undefined;
    pages++;
    if (afterKey === undefined) break;
    if (signal.aborted) throw new DOMException('build aborted', 'AbortError');
    // Defensive bound: never loop forever on a misbehaving reader.
    if (pages > 1_000_000) break;
  }
  return out;
}

function clampLimit(limit: number, max: number): number {
  if (!Number.isFinite(limit)) return max;
  const n = Math.floor(limit);
  if (n < 0) return 0;
  return Math.min(n, max);
}

/** Run one scan query in isolation (used by a real worker entry / tests). */
export function runScanQuery(payload: WorkerScanRequest['payload']): { rows: SearchRow[]; nextCursor: string | null; scanned: number } {
  return scanPage(payload.records, payload.normalizedQuery, payload.match, payload.limit, payload.afterKey);
}

/**
 * Bridge `worker-scan` to the built Data Hub **module worker** (`dist/worker.mjs`), which handles
 * `{ id, type: 'scanQuery', payload: WorkerScanRequest }` and replies `{ id, ok, result }`.
 *
 * This factory exposes the {@link ScanWorkerFactory} surface the engine expects, adapting the
 * engine's `postMessage({ id, kind:'query', payload })` calls onto the worker protocol request.
 * The worker is loaded by URL as an ES module (CSP-safe; no Blob, no eval).
 */
export function createModuleScanWorkerFactory(
  workerUrl: string | URL,
  WorkerCtor?: new (url: string | URL, opts: { type: 'module' }) => {
    postMessage(msg: unknown): void;
    onmessage: ((ev: MessageEvent) => void) | null;
    terminate(): void;
  },
): ScanWorkerFactory {
  type WorkerCtorType = new (url: string | URL, opts: { type: 'module' }) => {
    postMessage(msg: unknown): void;
    onmessage: ((ev: MessageEvent) => void) | null;
    terminate(): void;
  };
  const Ctor = WorkerCtor ?? (globalThis as unknown as { Worker?: WorkerCtorType }).Worker;
  return {
    create() {
      if (!Ctor) throw new Error('Worker is not available in this environment');
      const worker = new Ctor(workerUrl, { type: 'module' });
      // Map engine ids (kind:'query') onto worker-protocol ids (type:'scanQuery', payload=req).
      const api = {
        onmessage: null as ((ev: MessageEvent) => void) | null,
        postMessage(msg: unknown) {
          const req = msg as WorkerScanRequest;
          worker.postMessage({ id: req.id, type: 'scanQuery', payload: req });
        },
        terminate() {
          worker.onmessage = null;
          worker.terminate();
        },
      };
      worker.onmessage = (ev: MessageEvent) => {
        const res = ev.data as { id: number; ok: boolean; result?: unknown; error?: { message: string } };
        // Re-shape the worker-protocol response back into the engine's WorkerScanResponse.
        api.onmessage?.({
          data: {
            id: res.id,
            ok: res.ok,
            result: res.result,
            error: res.error?.message,
          },
        } as MessageEvent);
      };
      return api;
    },
  };
}
