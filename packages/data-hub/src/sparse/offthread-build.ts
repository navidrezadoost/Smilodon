/**
 * P04-S3 (W00) — Off-thread navigation projection build.
 *
 * P04-S2 built the O(N) {@link buildNavProjection} synchronously on the main thread after the
 * async record stream completed. That is correct but, for large datasets, a single long blocking
 * task (a Long Task) on the UI thread. Per the W00 hard rule, we do NOT rewrite the navigation
 * algorithm; we only correct its EXECUTION PLACEMENT:
 *
 *  1. If a Worker factory is provided AND the query config is serializable (no opaque closure
 *     predicates) AND the host supports Workers, the build runs inside the Data Hub module worker
 *     (`type: 'buildNavProjection'`). The materialized source records + a serializable config are
 *     postMessage'd to the worker (structured clone); the projection comes back structured-cloned.
 *  2. Otherwise (opaque predicate closures / SSR / worker-disabled) the SAME algorithm runs on the
 *     main thread but is COOPERATIVELY SCHEDULED with {@link createPhasedBuild}: it processes a
 *     bounded slice of records, then yields to the event loop (macrotask) so the browser can paint
 *     and handle input between slices. No individual slice blocks a full O(N) pass.
 *
 * In both cases the output is identical to the synchronous {@link buildNavProjection} (they share
 * the exact same phase machine in nav-build.ts).
 */

import { buildNavProjection, createPhasedBuild, type NavBuildConfig, type SourceRecord } from './nav-build';
import type { NavProjectionData } from './nav-projection';

/**
 * Serializable description of the query predicates. Anything expressible here can be rebuilt with
 * real predicates via {@link deserializeConfig} — INCLUDING inside a worker (no closures needed).
 * Built-in descriptor kinds cover the overwhelmingly common select use-cases:
 *  - filter:   keep records whose field CONTAINS `needle` (case-insensitive)
 *  - disabled: record is disabled when field EQUALS `value`
 *  - group:    group by a field's string value
 */
export interface SerializablePredicateDescriptors {
  readonly filter?:
    | { readonly kind: 'contains'; readonly path: string; readonly needle: string }
    | { readonly kind: 'none' };
  readonly disabled?:
    | { readonly kind: 'fieldEquals'; readonly path: string; readonly value: unknown }
    | { readonly kind: 'none' };
  readonly group?:
    | { readonly kind: 'field'; readonly path: string }
    | { readonly kind: 'none' };
}

/** Serializable payload sent to the worker for a `buildNavProjection` request. */
export interface SerializableNavBuildRequest {
  readonly records: readonly SourceRecord[];
  readonly config: {
    readonly query: string;
    readonly fingerprint: string;
    readonly revision: number;
    readonly selectedFirst: readonly string[];
    readonly predicates: SerializablePredicateDescriptors;
  };
}

/** Read a dotted field path out of a source record's value. */
function pick(rec: SourceRecord, path: string): unknown {
  let cur: unknown = rec.value;
  for (const seg of path.split('.')) {
    if (cur && typeof cur === 'object' && seg in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * Convert serializable descriptors back into a {@link NavBuildConfig} with real predicates. Used
 * by the worker entry so the exact same phase machine runs remotely with identical semantics.
 */
export function deserializeConfig(req: SerializableNavBuildRequest['config']): NavBuildConfig {
  const { predicates } = req;
  const cfg: NavBuildConfig = {
    query: req.query,
    fingerprint: req.fingerprint,
    revision: req.revision,
    selectedFirst: new Set(req.selectedFirst),
  };
  const withPredicates: NavBuildConfig = {
    ...cfg,
    groupOf: predicates.group && predicates.group.kind === 'field'
      ? (rec) => String(pick(rec, (predicates.group as { path: string }).path) ?? '')
      : undefined,
    isDisabled: predicates.disabled && predicates.disabled.kind === 'fieldEquals'
      ? (rec) => pick(rec, (predicates.disabled as { path: string }).path) === (predicates.disabled as { value: unknown }).value
      : undefined,
    filter: predicates.filter && predicates.filter.kind === 'contains'
      ? (rec) => String(pick(rec, (predicates.filter as { path: string }).path) ?? '')
          .toLowerCase()
          .includes((predicates.filter as { needle: string }).needle.toLowerCase())
      : undefined,
  };
  return withPredicates;
}

/**
 * Worker surface for the build (injectable for tests). Mirrors the Data Hub module worker protocol:
 * `postMessage({ id, type: 'buildNavProjection', payload })` → reply `{ id, ok, result }`.
 */
export interface NavBuildWorker {
  postMessage(msg: unknown): void;
  onmessage: ((ev: MessageEvent) => void) | null;
  terminate(): void;
}

export interface NavBuildWorkerFactory {
  create(): NavBuildWorker;
}

/** How the build executed; surfaces in benchmark/evidence artifacts. */
export type BuildExecution = 'worker' | 'main-thread-cooperative' | 'main-thread-sync';

export interface OffThreadBuildOptions {
  /** Worker factory; when present AND config serializable, the build runs in the worker. */
  readonly workerFactory?: NavBuildWorkerFactory;
  /** Serializable predicates enabling the worker path. When omitted, worker is not used. */
  readonly predicates?: SerializablePredicateDescriptors;
  /**
   * Records processed per synchronous slice in the cooperative fallback. Default 4096. Smaller =
   * shorter per-task work (smaller Long Tasks) at the cost of more scheduling turns.
   */
  readonly sliceSize?: number;
  /** Scheduler used to yield between slices. Defaults to a macrotask (setTimeout 0). */
  readonly yieldTo?: () => Promise<void>;
}

/** Telemetry for the most recent build (used by evidence harnesses). */
export interface OffThreadBuildReport {
  execution: BuildExecution;
  /** Cooperative slices executed on the main thread (0 when worker-built). */
  mainThreadSlices: number;
  /** Longest single synchronous slice duration in ms — the Long-Task proxy (0 when worker-built). */
  longestSliceMs: number;
  /** Total wall-clock time of the build (ms). */
  totalMs: number;
}

let lastReport: OffThreadBuildReport = { execution: 'main-thread-sync', mainThreadSlices: 0, longestSliceMs: 0, totalMs: 0 };

/** The report of the most recent off-thread build (used by evidence harnesses). */
export function lastBuildReport(): OffThreadBuildReport {
  return lastReport;
}

const DEFAULT_SLICE = 4096;

/** Default yield: a macrotask boundary (setTimeout 0). SSR-safe (falls back to a microtask). */
function defaultYield(): Promise<void> {
  if (typeof setTimeout === 'function') return new Promise<void>((resolve) => setTimeout(resolve, 0));
  return Promise.resolve();
}

function nowMs(): number {
  const g = globalThis as { performance?: { now?: () => number } };
  if (g.performance && typeof g.performance.now === 'function') return g.performance.now();
  return Date.now();
}

/**
 * Build the projection off the hot path. `cfg` carries the real predicates (used on the main
 * thread); `opts.predicates` is the serializable mirror (used to route to the worker). Returns the
 * projection and records how it ran (`lastBuildReport()`).
 */
export async function buildNavProjectionOffThread(
  records: readonly SourceRecord[],
  cfg: NavBuildConfig,
  opts: OffThreadBuildOptions = {},
): Promise<NavProjectionData> {
  const t0 = nowMs();
  const factory = opts.workerFactory;
  if (factory && opts.predicates) {
    try {
      const request: SerializableNavBuildRequest = {
        records,
        config: {
          query: cfg.query,
          fingerprint: cfg.fingerprint,
          revision: cfg.revision,
          selectedFirst: [...(cfg.selectedFirst ?? new Set<string>())],
          predicates: opts.predicates,
        },
      };
      const projection = await buildInWorker(factory.create(), request);
      lastReport = { execution: 'worker', mainThreadSlices: 0, longestSliceMs: 0, totalMs: nowMs() - t0 };
      return projection;
    } catch {
      // Fall through to cooperative main-thread build (never fail an open on a worker error).
    }
  }
  const projection = await buildCooperative(records, cfg, opts.sliceSize ?? DEFAULT_SLICE, opts.yieldTo ?? defaultYield);
  lastReport = { ...lastReport, totalMs: nowMs() - t0 };
  return projection;
}

/** Run the build inside a worker given the protocol-shaped worker. */
function buildInWorker(worker: NavBuildWorker, request: SerializableNavBuildRequest): Promise<NavProjectionData> {
  return new Promise<NavProjectionData>((resolve, reject) => {
    const id = Math.floor(Math.random() * 1e9) + 1;
    worker.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as { id: number; ok: boolean; result?: NavProjectionData; error?: { message: string } };
      if (msg.id !== id) return;
      try { worker.terminate(); } catch { /* ignore */ }
      if (msg.ok && msg.result) resolve(msg.result);
      else reject(new Error(msg.error?.message ?? 'worker build failed'));
    };
    try {
      worker.postMessage({ id, type: 'buildNavProjection', payload: request });
    } catch (e) {
      try { worker.terminate(); } catch { /* ignore */ }
      reject(e);
    }
  });
}

/** Cooperative (yielding) main-thread build using the shared phase machine. */
async function buildCooperative(
  records: readonly SourceRecord[],
  cfg: NavBuildConfig,
  sliceSize: number,
  yieldTo: () => Promise<void>,
): Promise<NavProjectionData> {
  const phases = createPhasedBuild(records, cfg);
  let slices = 0;
  let longest = 0;
  for (;;) {
    const t = nowMs();
    const done = phases.step(sliceSize);
    const dt = nowMs() - t;
    if (dt > longest) longest = dt;
    slices += 1;
    if (done) break;
    await yieldTo();
  }
  lastReport = { execution: 'main-thread-cooperative', mainThreadSlices: slices, longestSliceMs: longest, totalMs: 0 };
  return phases.result();
}

/**
 * Run a build request inside the worker (used by the worker entry). Rebuilds the predicates from
 * the serializable descriptors and runs the exact same phase machine.
 */
export function runBuildNavProjectionRequest(request: SerializableNavBuildRequest): NavProjectionData {
  return buildNavProjection(request.records, deserializeConfig(request.config));
}

/** Minimal Worker constructor surface for the module-worker bridge. */
type WorkerCtor = new (url: string | URL, opts: { type: 'module' }) => {
  postMessage(msg: unknown): void;
  onmessage: ((ev: MessageEvent) => void) | null;
  terminate(): void;
};

/**
 * Bridge the off-thread build to the built Data Hub **module worker** (`dist/worker.mjs`), which
 * handles `{ id, type: 'buildNavProjection', payload }` and replies `{ id, ok, result }`.
 *
 * Mirrors `createModuleScanWorkerFactory`: the worker is loaded by URL as an ES module (CSP-safe;
 * no Blob, no eval). Returns a {@link NavBuildWorkerFactory} for {@link OffThreadBuildOptions}.
 */
export function createModuleNavWorkerFactory(
  workerUrl: string | URL,
  Ctor?: WorkerCtor,
): NavBuildWorkerFactory {
  const CtorImpl = Ctor ?? (globalThis as unknown as { Worker?: WorkerCtor }).Worker;
  return {
    create(): NavBuildWorker {
      if (!CtorImpl) throw new Error('Worker is not available in this environment');
      const worker = new CtorImpl(workerUrl, { type: 'module' });
      const api: NavBuildWorker = {
        onmessage: null,
        postMessage(msg: unknown) {
          worker.postMessage(msg);
        },
        terminate() {
          worker.onmessage = null;
          worker.terminate();
        },
      };
      worker.onmessage = (ev: MessageEvent) => {
        api.onmessage?.(ev);
      };
      return api;
    },
  };
}
