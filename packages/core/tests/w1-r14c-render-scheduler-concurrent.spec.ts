/**
 * W1-R14C — RenderScheduler concurrent same-cycle waiter regressions.
 *
 * Reproduces and pins the R14B-F01 defect: two consumers calling `waitFor(id)`
 * for the same render-cycle id must both settle when that cycle completes, is
 * superseded, times out, or is reset. The original implementation stored a single
 * resolver per id, so the second waiter overwrote the first and stranded it.
 *
 * Existing single-waiter semantics stay covered by w1-r5b-render-scheduler.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RenderScheduler } from '../src/components/enhanced/render-scheduler';

describe('RenderScheduler — concurrent same-cycle waiters (W1-R14C / F01)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('two simultaneous waiters both resolve true on successful completion', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const a = s.waitFor(id);
    const b = s.waitFor(id);
    expect(s.pendingCount).toBe(2);
    s.complete(id, true);
    await expect(a).resolves.toBe(true);
    await expect(b).resolves.toBe(true);
    expect(s.pendingCount).toBe(0);
  });

  it('two waiters both resolve false on unsuccessful completion', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const a = s.waitFor(id);
    const b = s.waitFor(id);
    s.complete(id, false);
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(false);
    expect(s.completed).toBe(0);
    expect(s.pendingCount).toBe(0);
  });

  it('two waiters both resolve false when the cycle is superseded', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const a = s.waitFor(id);
    const b = s.waitFor(id);
    s.begin(); // supersede
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(false);
    expect(s.pendingCount).toBe(0);
  });

  it('two waiters both resolve false on timeout, releasing all timers', async () => {
    vi.useFakeTimers();
    const s = new RenderScheduler({ waiterTimeoutMs: 1000 });
    const { id } = s.begin();
    const a = s.waitFor(id);
    const b = s.waitFor(id);
    expect(s.pendingCount).toBe(2);
    vi.advanceTimersByTime(1000);
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(false);
    expect(s.pendingCount).toBe(0);
    // No further settle / throw when advancing again.
    vi.advanceTimersByTime(1000);
  });

  it('two waiters both resolve false on disconnect reset', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const a = s.waitFor(id);
    const b = s.waitFor(id);
    s.reset();
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(false);
    expect(s.pendingCount).toBe(0);
    expect(s.current).toBe(2);
  });

  it('repeated wait calls do not accumulate timers or strand waiters', async () => {
    vi.useFakeTimers();
    const s = new RenderScheduler({ waiterTimeoutMs: 5000 });
    const { id } = s.begin();
    const waiters = [s.waitFor(id), s.waitFor(id), s.waitFor(id)];
    expect(s.pendingCount).toBe(3);
    s.complete(id, true);
    await Promise.all(waiters.map((w) => expect(w).resolves.toBe(true)));
    expect(s.pendingCount).toBe(0);
    // Timer clearing must be complete: advancing past timeout must be inert.
    vi.advanceTimersByTime(10000);
    expect(s.pendingCount).toBe(0);
  });

  it('no stale success reaches a waiter after supersession', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const a = s.waitFor(id);
    const b = s.waitFor(id);
    s.begin(); // supersede → both fail
    s.complete(id, true); // late completion must not flip settled waiters
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(false);
  });

  it('a second waiter added after one is already queued still settles', async () => {
    const s = new RenderScheduler();
    const { id } = s.begin();
    const a = s.waitFor(id);
    await Promise.resolve(); // stagger registration
    const b = s.waitFor(id);
    s.complete(id, true);
    await expect(a).resolves.toBe(true);
    await expect(b).resolves.toBe(true);
  });
});
