/**
 * P03 Search Runtime — `indexeddb-range` engine (built-in, delivered path).
 *
 * Uses `ScopedHub.readPage` (via the injected `EngineRecordReader`) to perform a normalized
 * KEY-PREFIX range scan with cursor pagination. This is the same primitive the vanilla reference
 * binding uses, promoted behind the engine SPI so it participates in the shared conformance suite.
 *
 * Matching semantics (identical to the reference binding):
 *  - The raw query is normalized with the identity's D9 policy, then applied as a KEY prefix on
 *    the option key (NOT a label/relevance search). This is fast: it reads only `limit`(+1) rows
 *    from the store per page and never enumerates the dataset.
 *  - `match: 'substring'` is NOT supported by this engine; it is explicitly downgraded to prefix
 *    (the engine reports `substring: false`), so callers must pick another engine for that.
 *
 * Scoring: keys that equal the normalized query score higher than keys that merely start with it.
 * For prefix scans all returned keys necessarily start with the prefix; a key exactly equal to the
 * prefix scores 2, others score 1. (No fuzzy ranking — that is out of scope for this engine.)
 */

import { normalizeString } from '../normalize';
import type {
  SearchBuildContext,
  SearchCapabilities,
  SearchEngineAdapter,
  SearchIndex,
  SearchPage,
  SearchQueryOptions,
  SearchRow,
} from './spi';

const CAPABILITIES: SearchCapabilities = {
  kind: 'indexeddb-range',
  prefix: true,
  substring: false,
  worker: false,
  searchField: 'key',
  maxPageSize: 500,
  memoryTier: 'tiny',
};

export const indexeddbRangeEngine: SearchEngineAdapter = {
  kind: 'indexeddb-range',
  capabilities: CAPABILITIES,
  async build(ctx: SearchBuildContext): Promise<SearchIndex> {
    if (ctx.signal.aborted) throw new DOMException('build aborted', 'AbortError');
    const { identity, reader, policy } = ctx;
    let disposed = false;

    return {
      identity,
      capabilities: CAPABILITIES,
      async query(opts: SearchQueryOptions): Promise<SearchPage> {
        if (disposed) return { rows: [], nextCursor: null, cancelled: true, scanned: 0 };
        const limit = clampLimit(opts.limit, CAPABILITIES.maxPageSize);
        // This engine only supports prefix; a substring request degrades to prefix (capabilities
        // advertise substring:false, so callers should have chosen a scan engine instead).
        const normalized = normalizeString(opts.query ?? '', policy);
        const prefix = normalized.length > 0 ? normalized : undefined;

        const page = await reader.readPage({ limit, afterKey: opts.afterKey, prefix });
        const rows: SearchRow[] = page.records.map((r) => ({
          optionKey: r.optionKey,
          score: prefix && r.optionKey === prefix ? 2 : 1,
        }));
        return {
          rows,
          nextCursor: page.nextCursor,
          cancelled: false,
          scanned: rows.length,
        };
      },
      dispose(): void {
        disposed = true;
      },
    };
  },
};

function clampLimit(limit: number, max: number): number {
  if (!Number.isFinite(limit)) return max;
  const n = Math.floor(limit);
  if (n < 0) return 0;
  return Math.min(n, max);
}
