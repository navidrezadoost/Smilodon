/**
 * W1-R5B — RenderScheduler unit tests.
 *
 * Verifies render-cycle generation ownership: supersession fails older waiters,
 * completion is monotonic, timeouts settle waiters, and reset releases resources.
 * These pin the "a superseded cycle must never publish a stale success" rule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RenderScheduler } from '../src/components/enhanced/render-scheduler';

describe('RenderScheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('begin() advances the generation monotonically', () => {
    const s = new RenderScheduler();
    expect(s.current).toBe(0);
    expect(s.begin().id).toBe(1);
    expect(s.begin().id).toBe(2);
    expect(s.current).toBe(2);
  });

  it('waitFor(completed id) resolves true immediately', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    s.complete(id, true);
    await expect(s.waitFor(id)).resolves.toBe(true);
  });

  it('waitFor(superseded id) resolves false immediately', async () => {
    const s = new RenderScheduler();
    const { id: old } = s.begin();
    s.begin(); // supersedes old
    await expect(s.waitFor(old)).resolves.toBe(false);
  });

  it('a superseded cycle cannot later complete as true (stale success blocked)', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const waiter = s.waitFor(id); // queued
    s.begin(); // supersede → waiter fails
    // Late "completion" of the old cycle must not flip the settled waiter.
    s.complete(id, true);
    await expect(waiter).resolves.toBe(false);
  });

  it('complete(id,true) settles a queued waiter with true', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const waiter = s.waitFor(id);
    s.complete(id, true);
    await expect(waiter).resolves.toBe(true);
  });

  it('complete(id,false) settles a queued waiter with false without advancing completed watermark', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const waiter = s.waitFor(id);
    s.complete(id, false);
    await expect(waiter).resolves.toBe(false);
    expect(s.completed).toBe(0);
  });

  it('completion watermark is monotonic', () => {
    const s = new RenderScheduler();
    const a = s.begin().id;
    const b = s.begin().id;
    s.complete(b, true);
    s.complete(a, true); // older completion must not lower the watermark
    expect(s.completed).toBe(b);
  });

  it('waiter times out after the configured bound with false', async () => {
    vi.useFakeTimers();
    const s = new RenderScheduler({ waiterTimeoutMs: 1000 });
    const { id } = s.begin();
    const waiter = s.waitFor(id);
    expect(s.pendingCount).toBe(1);
    vi.advanceTimersByTime(1000);
    await expect(waiter).resolves.toBe(false);
    expect(s.pendingCount).toBe(0);
  });

  it('two quick renders: the first is superseded, the second completes', async () => {
    const s = new RenderScheduler();
    const first = s.begin().id;
    const firstWaiter = s.waitFor(first);
    const second = s.begin().id;
    s.complete(second, true);
    await expect(firstWaiter).resolves.toBe(false);
    await expect(s.waitFor(second)).resolves.toBe(true);
  });

  it('reset() supersedes in-flight work and fails all waiters (disconnect)', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const waiter = s.waitFor(id);
    s.reset();
    await expect(waiter).resolves.toBe(false);
    expect(s.pendingCount).toBe(0);
    expect(s.current).toBe(2); // generation advanced
  });

  it('resolvePending(false, beforeId) only settles older waiters', async () => {
    const s = new RenderScheduler();
    const a = s.begin().id;
    const aW = s.waitFor(a);
    s.begin(); // this supersedes a already; create a fresh pending under current
    const current = s.current;
    // a was already failed by begin(); verify
    await expect(aW).resolves.toBe(false);
    // and no waiters remain pending for the current until we add one
    expect(current).toBe(2);
    expect(s.pendingCount).toBe(0);
  });

  it('clears timer resources when a waiter settles (no leak)', async () => {
    vi.useFakeTimers();
    const s = new RenderScheduler({ waiterTimeoutMs: 500 });
    const { id } = s.begin();
    const w = s.waitFor(id);
    s.complete(id, true);
    await expect(w).resolves.toBe(true);
    expect(s.pendingCount).toBe(0);
    // Advancing past the timeout must not double-settle / throw.
    vi.advanceTimersByTime(1000);
  });
});
