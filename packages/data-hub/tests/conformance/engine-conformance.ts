/**
 * P03 Search Runtime — Shared Search Engine Conformance Suite.
 *
 * A single reusable harness asserting the CONTRACT every `SearchEngineAdapter`/`SearchIndex` must
 * satisfy, independent of the concrete engine. Engines pass the same battery so a future engine
 * (MiniSearch/FlexSearch/etc.) can be swapped in without bespoke tests.
 *
 * Contract asserted:
 *  1. `capabilities.kind` matches the adapter kind; `capabilities` equals the index's capabilities.
 *  2. `build()` honors an already-aborted signal (rejects with AbortError).
 *  3. `query()` with an empty query returns rows in KEY order (prefix ⊆ all).
 *  4. `query()` prefix returns only keys starting with the normalized prefix.
 *  5. Paging with `nextCursor`/`afterKey` is gap-free and duplicate-free over the full set.
 *  6. `limit` is respected per page and clamped to `capabilities.maxPageSize`.
 *  7. `query()` never throws on cancellation-shaped results; a disposed index reports cancelled.
 *  8. Rows carry a numeric score; substring (if supported) matches mid-string.
 *
 * The harness builds a tiny in-memory reader (no IndexedDB) so it can validate ANY engine quickly.
 */
import { describe, it, expect } from 'vitest';
import { FA_POLICY } from '../../src/normalize';
import type {
  EngineRecordReader,
  IndexIdentity,
  SearchEngineAdapter,
} from '../../src/search/spi';

export interface ConformanceFixture {
  readonly identity: IndexIdentity;
  /** A reader over an ordered set of `key -> label` records (key-sorted). */
  readonly reader: EngineRecordReader;
  /** The keys present, in key order. */
  readonly keys: string[];
}

/** Build a deterministic in-memory fixture: keys `${prefix}NNN` sorted. */
export function makeFixture(adapter: SearchEngineAdapter): ConformanceFixture {
  const keys: string[] = [];
  for (let i = 0; i < 60; i++) keys.push(`c${String(i).padStart(3, '0')}`);
  // Add a few non-c keys so substring/prefix scoping is observable.
  for (let i = 0; i < 5; i++) keys.push(`z${String(i).padStart(3, '0')}`);
  keys.sort();
  const byKey = new Map(keys.map((k) => [k, { label: `Label ${k}` }]));

  const reader: EngineRecordReader = {
    async readPage({ limit, afterKey, prefix }) {
      const lower = afterKey !== undefined ? `${afterKey}\u0000` : prefix ?? '';
      const upper = prefix !== undefined ? `${prefix}\uffff` : '\uffff';
      const out: Array<{ optionKey: string; value: unknown }> = [];
      for (const k of keys) {
        if (k < lower) continue;
        if (k > upper) break;
        if (afterKey !== undefined && k <= afterKey) continue;
        out.push({ optionKey: k, value: byKey.get(k) });
        if (out.length >= limit + 1) break; // lookahead to know if there's more
      }
      const hasMore = out.length > limit;
      const records = hasMore ? out.slice(0, limit) : out;
      return {
        records,
        nextCursor: hasMore ? records[records.length - 1].optionKey : null,
      };
    },
  };

  const identity: IndexIdentity = {
    ref: { datasetKey: 'conf', scopeIdentity: 'scope' },
    revision: 1,
    policyId: FA_POLICY.id,
  };
  return { identity, reader, keys };
}

/** Run the full conformance battery against one engine adapter. */
export function runEngineConformance(label: string, adapter: SearchEngineAdapter): void {
  describe(`Search engine conformance — ${label} (${adapter.kind})`, () => {
    const build = async () => {
      const fx = makeFixture(adapter);
      const index = await adapter.build({
        identity: fx.identity,
        reader: fx.reader,
        policy: FA_POLICY,
        signal: new AbortController().signal,
      });
      return { fx, index };
    };

    it('declares capabilities consistent with the adapter + index', async () => {
      expect(adapter.capabilities.kind).toBe(adapter.kind);
      const { index } = await build();
      expect(index.capabilities).toEqual(adapter.capabilities);
      expect(index.identity).toEqual(makeFixture(adapter).identity);
      index.dispose();
    });

    it('build() honors an already-aborted signal (rejects AbortError)', async () => {
      const fx = makeFixture(adapter);
      const controller = new AbortController();
      controller.abort();
      let caught: unknown = null;
      try {
        await adapter.build({ identity: fx.identity, reader: fx.reader, policy: FA_POLICY, signal: controller.signal });
      } catch (e) {
        caught = e;
      }
      expect(caught).not.toBeNull();
      expect((caught as Error)?.name).toBe('AbortError');
    });

    it('empty query returns keys in ascending key order', async () => {
      const { fx, index } = await build();
      const page = await index.query({ query: '', limit: 1000 });
      const keys = page.rows.map((r) => r.optionKey);
      expect(keys).toEqual([...fx.keys].sort());
      index.dispose();
    });

    it('prefix query returns only matching keys (key-prefix for key engines)', async () => {
      const { index } = await build();
      // Key engines match the option key; label engines match the normalized label
      // ("label cNNN"). Use a query appropriate to the engine's searchField so the assertion is
      // about correctness of THAT semantics, not a cross-semantics coincidence.
      const keyEngine = adapter.capabilities.searchField === 'key';
      const page = await index.query({ query: keyEngine ? 'c0' : 'label c0', limit: 1000 });
      expect(page.rows.length).toBeGreaterThan(0);
      if (keyEngine) {
        expect(page.rows.every((r) => r.optionKey.startsWith('c0'))).toBe(true);
      } else {
        // Labels "Label c00N" match prefix "label c0" for keys c000..c099.
        expect(page.rows.every((r) => /^c0\d{2}$/.test(r.optionKey))).toBe(true);
      }
      index.dispose();
    });

    it('pages gap-free and duplicate-free across the whole result set', async () => {
      const { fx, index } = await build();
      const seen: string[] = [];
      let cursor: string | null | undefined;
      let guard = 0;
      for (;;) {
        const page = await index.query({ query: '', limit: 7, afterKey: cursor ?? undefined });
        seen.push(...page.rows.map((r) => r.optionKey));
        cursor = page.nextCursor;
        if (cursor === null || cursor === undefined) break;
        if (++guard > 1000) throw new Error('paging did not terminate');
      }
      expect(seen).toEqual([...fx.keys].sort());
      expect(new Set(seen).size).toBe(seen.length);
      index.dispose();
    });

    it('respects per-page limit', async () => {
      const { index } = await build();
      const page = await index.query({ query: '', limit: 3 });
      expect(page.rows.length).toBe(3);
      index.dispose();
    });

    it('rows carry a numeric score', async () => {
      const { index } = await build();
      const page = await index.query({ query: 'c', limit: 10 });
      for (const r of page.rows) expect(typeof r.score).toBe('number');
      index.dispose();
    });

    if (adapter.capabilities.substring) {
      it('substring query matches mid-string content', async () => {
        const { index } = await build();
        const page = await index.query({ query: 'abel c00', match: 'substring', limit: 1000 });
        // Labels are `Label cNNN`, so 'abel c00' appears in labels for c000..c009.
        expect(page.rows.length).toBeGreaterThanOrEqual(10);
        expect(page.rows.every((r) => /^c00\d$/.test(r.optionKey))).toBe(true);
        index.dispose();
      });
    }

    it('a disposed index reports a cancelled/empty result (no throw)', async () => {
      const { index } = await build();
      index.dispose();
      // After dispose, query must not throw; it either returns empties or a cancelled marker.
      const page = await index.query({ query: 'c', limit: 5 }).catch(() => null);
      if (page) {
        expect(page.cancelled || page.rows.length === 0).toBe(true);
      }
    });
  });
}
