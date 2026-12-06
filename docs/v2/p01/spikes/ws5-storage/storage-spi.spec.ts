/**
 * P01 / WS5 — storage / search / capability SPI tests.
 * Run: npx vitest run docs/v2/p01/spikes/ws5-storage
 */
import { describe, it, expect } from 'vitest';
import {
  assertEngine,
  IncompatibleEngineError,
  InMemoryStorage,
  LinearExactPrefixEngine,
  SingleFlight,
  StorageVersionError,
  type EngineCapabilities,
  type StoredRecord,
} from './storage-spi';

describe('WS5 engine capability — no silent fallback', () => {
  const full: EngineCapabilities = {
    engine: 'minisearch',
    supported: new Set(['exact', 'prefix', 'fulltext', 'fuzzy']),
    normalizes: true,
  };
  const exactOnly: EngineCapabilities = {
    engine: 'linear',
    supported: new Set(['exact']),
    normalizes: true,
  };

  it('satisfied requirement passes', () => {
    expect(assertEngine(full, { need: new Set(['fulltext']), onMissing: 'throw' })).toEqual({
      ok: true, missing: [], degraded: false,
    });
  });

  it('missing capability with throw => IncompatibleEngineError (F: no silent)', () => {
    expect(() =>
      assertEngine(exactOnly, { need: new Set(['fulltext']), onMissing: 'throw' }),
    ).toThrow(IncompatibleEngineError);
  });

  it('missing capability with degrade => reports missing explicitly (never silent)', () => {
    const r = assertEngine(exactOnly, { need: new Set(['exact', 'fulltext']), onMissing: 'degrade' });
    expect(r.ok).toBe(false);
    expect(r.degraded).toBe(true);
    expect(r.missing).toEqual(['fulltext']); // caller MUST surface this
  });
});

describe('WS5 linear exact/prefix engine', () => {
  it('ranks exact-token hits above prefix hits, cross-script', async () => {
    const eng = new LinearExactPrefixEngine([
      { optionKey: 'a', text: 'كتاب' }, // exact for persian query "کتاب"
      { optionKey: 'b', text: 'كتابة' }, // prefix
      { optionKey: 'c', text: 'قلم' }, // unrelated
    ]);
    const hits = await eng.search('کتاب');
    expect(hits.map((h) => h.optionKey)).toEqual(['a', 'b']); // a (exact) before b (prefix)
  });

  it('declares only exact+prefix capability', () => {
    const eng = new LinearExactPrefixEngine([]);
    expect(eng.capabilities.supported.has('fulltext')).toBe(false);
  });

  it('rejects search after dispose', async () => {
    const eng = new LinearExactPrefixEngine([{ optionKey: 'a', text: 'x' }]);
    await eng.dispose();
    await expect(eng.search('x')).rejects.toThrow(/after dispose/);
  });
});

describe('WS5 storage — atomic publication & PK resolution', () => {
  const mk = (n: number): StoredRecord[] =>
    Array.from({ length: n }, (_, i) => ({
      optionKey: `k${i}`,
      payload: { n: i },
      normText: `text ${i}`,
    }));

  it('publishes a revision atomically and resolves by primary key', async () => {
    const s = new InMemoryStorage();
    await s.open(1);
    const snap = await s.publish(1, mk(100));
    expect(snap).toEqual({ revision: 1, count: 100 });
    const rec = await s.getByPrimaryKey(1, 'k42');
    expect(rec).not.toBeNull();
    expect(rec!.payload).toEqual({ n: 42 });
  });

  it('an unpublished revision is not visible (all-or-nothing)', async () => {
    const s = new InMemoryStorage();
    await s.open(1);
    expect(await s.getSnapshot(9)).toBeNull();
    await s.publish(9, mk(5));
    expect(await s.getSnapshot(9)).toEqual({ revision: 9, count: 5 });
  });

  it('old revisions remain readable after a new publish (no mutation)', async () => {
    const s = new InMemoryStorage();
    await s.open(1);
    await s.publish(1, mk(10));
    await s.publish(2, mk(3)); // smaller new revision
    expect((await s.getSnapshot(1))!.count).toBe(10); // unchanged
    expect((await s.getSnapshot(2))!.count).toBe(3);
  });

  it('rejects schema downgrade (F: version mismatch)', async () => {
    const s = new InMemoryStorage();
    await s.open(2);
    await expect(s.open(1)).rejects.toBeInstanceOf(StorageVersionError);
  });

  it('resolves PK without consulting search index (independent path)', async () => {
    // Deleting/omitting normText should not affect PK resolution.
    const s = new InMemoryStorage();
    await s.open(1);
    await s.publish(1, [{ optionKey: 'only', payload: 1, normText: '' }]);
    expect((await s.getByPrimaryKey(1, 'only'))!.payload).toBe(1);
    expect(await s.getByPrimaryKey(1, 'missing')).toBeNull();
  });
});

describe('WS5 single-flight', () => {
  it('coalesces concurrent calls into one factory invocation', async () => {
    let calls = 0;
    const sf = new SingleFlight(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return 'built';
    });
    const [a, b, c] = await Promise.all([sf.run(), sf.run(), sf.run()]);
    expect([a, b, c]).toEqual(['built', 'built', 'built']);
    expect(calls).toBe(1); // single-flight
  });

  it('allows a new run after completion', async () => {
    let calls = 0;
    const sf = new SingleFlight(async () => ++calls);
    expect(await sf.run()).toBe(1);
    expect(await sf.run()).toBe(2);
  });
});
