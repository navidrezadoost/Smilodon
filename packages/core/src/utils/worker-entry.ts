/**
 * Static Module Worker entry for `WorkerManager` (TL-SMILODON-PRODUCT-HARDENING-001).
 *
 * Security contract:
 *   - This file is bundled as a static module asset (dist/worker-entry.js) and
 *     loaded by `WorkerManager` via `new Worker(new URL(...), { type: 'module' })`.
 *   - It MUST NOT use `eval`, `new Function`, `Blob` workers or any other form
 *     of dynamically reconstructed code. Only statically-written operations are
 *     dispatched: `search`.
 *   - Callback-based operations (transform / filter / sort) are NOT dispatched
 *     here, because arbitrary callbacks cannot be reconstructed without dynamic
 *     code evaluation. `WorkerManager` runs those on the main thread instead.
 *
 * Messages are structured-cloned plain objects:
 *   request:  { id, type, payload }
 *   response: { id, success, data?, error?, duration? }
 */

interface SearchPayload {
  items: unknown[];
  query: string;
  fuzzy?: boolean;
  maxResults?: number;
}

interface SearchResult {
  item: unknown;
  index: number;
  score?: number;
}

/**
 * Simple subsequence fuzzy match (all query characters appear in order).
 */
function fuzzyMatch(text: string, query: string): boolean {
  let qi = 0;
  for (let ti = 0; ti < text.length && qi < query.length; ti++) {
    if (text[ti] === query[qi]) qi++;
  }
  return qi === query.length;
}

/**
 * Earlier matches score higher; deterministic and allocation-free per char.
 */
function fuzzyScore(text: string, query: string): number {
  let score = 0;
  let qi = 0;
  for (let ti = 0; ti < text.length && qi < query.length; ti++) {
    if (text[ti] === query[qi]) {
      score += 100 - ti;
      qi++;
    }
  }
  return score;
}

function handleSearch(payload: SearchPayload): SearchResult[] {
  const { items, query, fuzzy, maxResults } = payload;
  const lowerQuery = query.toLowerCase();
  const results: SearchResult[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const itemAny = item as { label?: unknown; value?: unknown } | null;
    const text = String(itemAny?.label ?? itemAny?.value ?? item).toLowerCase();

    if (fuzzy) {
      if (fuzzyMatch(text, lowerQuery)) {
        results.push({ item, index: i, score: fuzzyScore(text, lowerQuery) });
      }
    } else if (text.includes(lowerQuery)) {
      results.push({ item, index: i });
    }

    if (maxResults && results.length >= maxResults) break;
  }

  if (fuzzy) {
    results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  }

  return results;
}

/**
 * Statically-dispatched operations. No operation in this map may require
 * evaluating a string as code.
 */
const STATIC_OPERATIONS: Record<string, (payload: unknown) => unknown> = {
  search: (payload) => handleSearch(payload as SearchPayload),
};

interface WorkerRequestMessage {
  id: string;
  type: string;
  payload: unknown;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null;
  postMessage: (message: unknown) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = function (event: MessageEvent<WorkerRequestMessage>) {
  const start = typeof performance !== 'undefined' ? performance.now() : 0;
  const data = event.data || ({} as WorkerRequestMessage);
  const { id, type, payload } = data;

  try {
    const handler = STATIC_OPERATIONS[type];
    if (!handler) {
      throw new Error('Unsupported worker operation: ' + String(type));
    }

    const result = handler(payload);
    const duration = (typeof performance !== 'undefined' ? performance.now() : 0) - start;

    scope.postMessage({
      id,
      success: true,
      data: result,
      duration,
    });
  } catch (error) {
    scope.postMessage({
      id,
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
