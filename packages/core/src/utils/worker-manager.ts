/**
 * Web Worker protocol types for off-main-thread processing.
 *
 * Security model (TL-SMILODON-PRODUCT-HARDENING-001, Workstream B):
 *   - No dynamic code evaluation (`eval`, `new Function`) and no Blob workers
 *     are used anywhere in this module or its worker entry.
 *   - The worker is a statically bundled Module Worker (`dist/worker-entry.js`)
 *     loaded with `new Worker(new URL('./worker-entry.js', import.meta.url),
 *     { type: 'module' })`. It dispatches only statically-written operations
 *     (currently `search`).
 *   - Callback-based operations (`transform`, `filter`, `sort`) cannot be
 *     represented in a Worker without serialising executable source text, so
 *     they always execute on the main thread using the real function reference.
 *     They therefore remain fully functional under a strict CSP.
 *   - The legacy low-level `execute()` API accepts serialised operation
 *     payloads. Serialised callback payloads (`transform`/`filter`/`sort`) are
 *     NOT evaluated: under the hardened contract they are rejected with a
 *     descriptive error. Callers that need those operations should use the
 *     typed `transform`/`filter`/`sort` methods instead.
 */

export interface WorkerRequest {
  id: string;
  type: 'transform' | 'search' | 'filter' | 'sort';
  payload: unknown;
}

export interface WorkerResponse<T = unknown> {
  id: string;
  success: boolean;
  data?: T;
  error?: string;
  duration?: number; // milliseconds
}

export interface TransformRequest {
  items: unknown[];
  transformer: string; // serialised function — unsupported under strict CSP
}

export interface SearchRequest {
  items: unknown[];
  query: string;
  fuzzy?: boolean;
  maxResults?: number;
}

export interface FilterRequest {
  items: unknown[];
  predicate: string; // serialised function — unsupported under strict CSP
}

export interface SortRequest {
  items: unknown[];
  comparator: string; // serialised function — unsupported under strict CSP
}

/** Result shape returned by `search`. */
export interface SearchResult<T = unknown> {
  item: T;
  index: number;
  score?: number;
}

// Operations that the statically bundled worker can execute without dynamic
// code evaluation. Callback operations are deliberately excluded.
const STATIC_WORKER_OPERATIONS = new Set<WorkerRequest['type']>(['search']);

/**
 * Resolve the URL of the static worker entry relative to this module.
 *
 * In an ESM build this points at the sibling `worker-entry.js` asset emitted
 * by the bundler next to `index.js`. Non-ESM outputs (CJS/UMD) have no
 * `import.meta.url`; those gracefully return `null` and rely on main-thread
 * execution.
 */
function resolveWorkerUrl(): URL | null {
  try {
    // `import.meta.url` is only defined in ES module outputs.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const meta = (import.meta as any);
    if (meta && typeof meta.url === 'string' && meta.url.length > 0) {
      return new URL('./worker-entry.js', meta.url);
    }
  } catch {
    /* not an ES module context */
  }
  return null;
}

/**
 * Worker manager for handling off-main-thread processing.
 *
 * Creates a static Module Worker when the environment allows it. If worker
 * creation is unavailable or blocked (for example by a strict CSP
 * `worker-src 'self'` that rejects the asset, or a missing Worker global),
 * operations transparently run on the main thread with no dynamic evaluation.
 */
export class WorkerManager {
  private worker: Worker | null = null;
  private pending = new Map<string, {
    resolve: (data: unknown) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }>();
  private supportsWorkers = false;
  private supportsSharedArrayBuffer = false;
  private nextId = 0;

  constructor() {
    this.detectFeatures();
    this.initWorker();
  }

  /**
   * Detect browser capabilities
   */
  private detectFeatures(): void {
    this.supportsWorkers = typeof Worker !== 'undefined';
    this.supportsSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  }

  /**
   * Initialize the statically bundled Module Worker when available.
   * Never throws: any failure leaves `worker` null and callers fall back to
   * main-thread execution.
   */
  private initWorker(): void {
    if (!this.supportsWorkers) return;

    const workerUrl = resolveWorkerUrl();
    if (!workerUrl) return;

    try {
      this.worker = new Worker(workerUrl, { type: 'module' });
      this.worker.onmessage = this.handleMessage.bind(this);
      this.worker.onerror = this.handleError.bind(this);
    } catch (err) {
      // Worker creation can be blocked by CSP (`worker-src`), by a
      // non-navigable document, or by an unsupported URL. Fall back quietly.
      console.warn('Worker initialization failed, falling back to main thread', err);
      this.worker = null;
    }
  }

  /**
   * Handle worker message
   */
  private handleMessage(e: MessageEvent<WorkerResponse>): void {
    const { id, success, data, error } = e.data;
    const pending = this.pending.get(id);

    if (!pending) return;

    clearTimeout(pending.timeout);
    this.pending.delete(id);

    if (success) {
      pending.resolve(data);
    } else {
      pending.reject(new Error(error || 'Worker error'));
    }
  }

  /**
   * Handle worker error
   */
  private handleError(err: ErrorEvent): void {
    console.error('Worker error:', err);
    // Reject all pending requests
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Worker crashed'));
    }
    this.pending.clear();
  }

  /**
   * Execute a statically supported operation in the worker, falling back to the
   * main thread if no worker is available.
   */
  async execute<T = unknown>(
    type: WorkerRequest['type'],
    payload: unknown,
    timeout = 5000
  ): Promise<T> {
    if (!STATIC_WORKER_OPERATIONS.has(type)) {
      throw new Error(
        `WorkerManager.execute does not support '${type}' under the CSP-safe contract: ` +
          `serialised callbacks are not evaluated. Use the typed transform/filter/sort methods.`
      );
    }

    if (!this.worker) {
      return this.executeFallback<T>(type, payload);
    }

    const id = `req_${this.nextId++}`;

    return new Promise<T>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Worker timeout'));
      }, timeout);

      this.pending.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timeout: timeoutId,
      });

      this.worker!.postMessage({ id, type, payload });
    });
  }

  /**
   * Main-thread handlers for operations that can run without dynamic code.
   */
  private searchOnMainThread<T>(payload: SearchRequest): SearchResult<T>[] {
    const { items, query, fuzzy, maxResults } = payload;
    const lowerQuery = query.toLowerCase();
    const results: SearchResult<T>[] = [];

    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const itemAny = item as { label?: unknown; value?: unknown } | null;
      const itemStr = String(itemAny?.label ?? itemAny?.value ?? item).toLowerCase();

      if (fuzzy) {
        let queryIndex = 0;
        for (let i = 0; i < itemStr.length && queryIndex < lowerQuery.length; i++) {
          if (itemStr[i] === lowerQuery[queryIndex]) queryIndex++;
        }
        if (queryIndex === lowerQuery.length) {
          results.push({ item: item as T, index });
        }
      } else if (itemStr.includes(lowerQuery)) {
        results.push({ item: item as T, index });
      }

      if (maxResults && results.length >= maxResults) break;
    }

    return results;
  }

  /**
   * Fallback to main thread execution (no dynamic code evaluation).
   */
  private async executeFallback<T>(type: string, payload: unknown): Promise<T> {
    if (type === 'search') {
      return this.searchOnMainThread<T>(payload as SearchRequest) as unknown as T;
    }
    throw new Error(`Unknown worker operation: ${type}`);
  }

  /**
   * Transform items with a real function reference on the main thread.
   * Callbacks cannot be sent to a worker without serialising executable source,
   * which the CSP-safe contract forbids.
   */
  async transform<T, R>(items: T[], transformer: (item: T, index: number) => R): Promise<R[]> {
    return items.map((item, index) => transformer(item, index));
  }

  /**
   * Search items, using the static worker when available.
   */
  async search<T>(items: T[], query: string, fuzzy = false): Promise<SearchResult<T>[]> {
    return this.execute<SearchResult<T>[]>('search', { items, query, fuzzy });
  }

  /**
   * Filter items with a real predicate reference on the main thread.
   */
  async filter<T>(items: T[], predicate: (item: T, index: number) => boolean): Promise<T[]> {
    return items.filter((item, index) => predicate(item, index));
  }

  /**
   * Sort items with a real comparator reference on the main thread.
   */
  async sort<T>(items: T[], comparator: (a: T, b: T) => number): Promise<T[]> {
    return [...items].sort(comparator);
  }

  /**
   * Check if a worker is available and initialized
   */
  get hasWorkerSupport(): boolean {
    return this.supportsWorkers && this.worker !== null;
  }

  /**
   * Check if SharedArrayBuffer is supported
   */
  get hasSharedArrayBuffer(): boolean {
    return this.supportsSharedArrayBuffer;
  }

  /**
   * Terminate worker
   */
  destroy(): void {
    if (this.worker) {
      // Reject all pending
      for (const [, pending] of this.pending) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('Worker terminated'));
      }
      this.pending.clear();

      this.worker.terminate();
      this.worker = null;
    }
  }
}

/**
 * Singleton instance
 */
let workerManager: WorkerManager | null = null;

export function getWorkerManager(): WorkerManager {
  if (!workerManager) {
    workerManager = new WorkerManager();
  }
  return workerManager;
}
