/**
 * P01 / WS6 — transport primitives tests.
 * Run: npx vitest run docs/v2/p01/spikes/ws6-transport
 */
import { describe, it, expect } from 'vitest';
import {
  BoundedQueue,
  CoalescedValidator,
  mayServeFromCache,
  type SessionValidator,
} from './transport';

describe('WS6 bounded queue + backpressure', () => {
  it('accepts up to capacity then backpressures', () => {
    const q = new BoundedQueue<number>(2);
    expect(q.enqueue(1)).toBe('accepted');
    expect(q.enqueue(2)).toBe('accepted');
    expect(q.isFull).toBe(true);
    expect(q.enqueue(3)).toBe('backpressured');
    expect(q.size).toBe(2);
  });

  it('drop-oldest keeps queue bounded and reports dropped', () => {
    const q = new BoundedQueue<number>(2);
    q.enqueue(1);
    q.enqueue(2);
    expect(q.enqueue(3, 'drop-oldest')).toBe('dropped');
    expect(q.drain()).toEqual([2, 3]); // oldest (1) dropped
  });

  it('drain empties', () => {
    const q = new BoundedQueue<string>(5);
    q.enqueue('a');
    q.enqueue('b');
    expect(q.drain()).toEqual(['a', 'b']);
    expect(q.size).toBe(0);
  });
});

describe('WS6 coalesced session validation', () => {
  function countingValidator(delayMs = 5): { v: SessionValidator; calls: () => number } {
    let calls = 0;
    return {
      v: {
        async validate() {
          calls++;
          await new Promise((r) => setTimeout(r, delayMs));
          return true;
        },
      },
      calls: () => calls,
    };
  }

  it('coalesces concurrent validations for same token into one call', async () => {
    const { v, calls } = countingValidator();
    const cv = new CoalescedValidator(v, 1000);
    const results = await Promise.all([cv.validate('t'), cv.validate('t'), cv.validate('t')]);
    expect(results).toEqual([true, true, true]);
    expect(calls()).toBe(1);
  });

  it('serves within TTL from cache without re-validating', async () => {
    const { v, calls } = countingValidator(0);
    let now = 0;
    const cv = new CoalescedValidator(v, 1000, () => now);
    await cv.validate('t');
    now = 500;
    await cv.validate('t'); // cached
    expect(calls()).toBe(1);
  });

  it('re-validates after TTL expiry', async () => {
    const { v, calls } = countingValidator(0);
    let now = 0;
    const cv = new CoalescedValidator(v, 1000, () => now);
    await cv.validate('t');
    now = 2000;
    await cv.validate('t');
    expect(calls()).toBe(2);
  });

  it('independent tokens each validate', async () => {
    const { v, calls } = countingValidator(0);
    const cv = new CoalescedValidator(v, 1000);
    await Promise.all([cv.validate('a'), cv.validate('b')]);
    expect(calls()).toBe(2);
  });
});

describe('WS6 offline policy', () => {
  it('strict-online never serves cache', () => {
    expect(mayServeFromCache({ policy: 'strict-online' }, 0, 10).allowed).toBe(false);
  });

  it('bounded-offline serves cache within window, refuses when stale', () => {
    const cfg = { policy: 'bounded-offline' as const, maxStalenessMs: 60_000 };
    expect(mayServeFromCache(cfg, 0, 30_000).allowed).toBe(true);
    expect(mayServeFromCache(cfg, 0, 90_000).allowed).toBe(false);
  });
});
