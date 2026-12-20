/**
 * WorkerManager CSP-safe contract tests (Workstream B —
 * TL-SMILODON-PRODUCT-HARDENING-001).
 *
 * These unit tests cover the dynamic-evaluation-free guarantees at the module
 * level. The browser-level CSP verification lives in
 * tests/e2e/worker-csp/ (Playwright; restrictive CSP without `unsafe-eval`).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { WorkerManager, getWorkerManager } from '../src/utils/worker-manager.js';

describe('WorkerManager — CSP-safe contract (no dynamic code evaluation)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never calls eval or the Function constructor while running typed operations', async () => {
    const evalSpy = vi.spyOn(globalThis, 'eval').mockImplementation(() => {
      throw new Error('eval() must not be used');
    });
    const FunctionProxy = new Proxy(Function, {
      apply() {
        throw new Error('new Function() must not be used');
      },
      construct() {
        throw new Error('new Function() must not be used');
      },
    });
    const originalFunction = globalThis.Function;
    (globalThis as unknown as { Function: typeof Function }).Function = FunctionProxy as unknown as typeof Function;

    try {
      const manager = new WorkerManager();

      const mapped = await manager.transform([1, 2, 3], (n) => n * 2);
      expect(mapped).toEqual([2, 4, 6]);

      const filtered = await manager.filter([1, 2, 3, 4], (n) => n % 2 === 0);
      expect(filtered).toEqual([2, 4]);

      const sorted = await manager.sort([3, 1, 2], (a, b) => a - b);
      expect(sorted).toEqual([1, 2, 3]);

      const results = await manager.search(['alpha', 'beta', 'gamma'], 'et');
      expect(results).toHaveLength(1);
      expect(results[0].item).toBe('beta');
      expect(results[0].index).toBe(1);

      manager.destroy();

      expect(evalSpy).not.toHaveBeenCalled();
    } finally {
      (globalThis as unknown as { Function: typeof Function }).Function = originalFunction;
    }
  });

  it('rejects serialised callback payloads passed to execute() instead of evaluating them', async () => {
    const manager = new WorkerManager();
    try {
      await expect(
        manager.execute('transform', {
          items: [1, 2],
          transformer: '(item) => item * 2',
        })
      ).rejects.toThrow(/CSP-safe contract/);

      await expect(
        manager.execute('filter', {
          items: [1, 2],
          predicate: '(item) => item > 1',
        })
      ).rejects.toThrow(/CSP-safe contract/);

      await expect(
        manager.execute('sort', {
          items: [2, 1],
          comparator: '(a, b) => a - b',
        })
      ).rejects.toThrow(/CSP-safe contract/);
    } finally {
      manager.destroy();
    }
  });

  it('falls back to main-thread execution when worker creation is blocked (strict CSP)', async () => {
    const OriginalWorker = globalThis.Worker;
    // Simulate a host policy that blocks worker creation (e.g. CSP worker-src).
    class BlockedWorker {
      constructor() {
        throw new Error('Blocked by CSP: worker-src');
      }
    }
    (globalThis as unknown as { Worker: unknown }).Worker = BlockedWorker;

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const manager = new WorkerManager();
      expect(manager.hasWorkerSupport).toBe(false);

      const results = await manager.search(['one', 'two', 'three'], 'tw');
      expect(results).toHaveLength(1);
      expect(results[0].item).toBe('two');

      const mapped = await manager.transform([2, 3], (n) => n * 10);
      expect(mapped).toEqual([20, 30]);

      manager.destroy();
    } finally {
      (globalThis as unknown as { Worker: unknown }).Worker = OriginalWorker;
      warnSpy.mockRestore();
    }
  });

  it('falls back to main thread when an asynchronously blocked worker fires error before responding', async () => {
    // Some engines (WebKit) allow `new Worker()` to return but report a CSP
    // blocked load asynchronously via the `error` event. The in-flight
    // operation must transparently retry on the main thread, and the dead
    // worker must be demoted so `hasWorkerSupport` becomes false.
    const OriginalWorker = globalThis.Worker;
    class AsyncBlockedWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      constructor() {
        setTimeout(() => {
          this.onerror?.(new ErrorEvent('error', { message: 'Blocked by CSP: worker-src' }));
        }, 0);
      }
      postMessage() {
        /* accepted but never answered */
      }
      terminate() {}
    }
    (globalThis as unknown as { Worker: unknown }).Worker = AsyncBlockedWorker;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const manager = new WorkerManager();
      expect(manager.hasWorkerSupport).toBe(true);

      const results = await manager.search(['one', 'two', 'three'], 'tw');
      expect(results).toHaveLength(1);
      expect(results[0].item).toBe('two');

      // The dead worker has been demoted to main-thread execution.
      expect(manager.hasWorkerSupport).toBe(false);

      manager.destroy();
    } finally {
      (globalThis as unknown as { Worker: unknown }).Worker = OriginalWorker;
      errorSpy.mockRestore();
    }
  });

  it('getWorkerManager returns a singleton instance', () => {
    const a = getWorkerManager();
    const b = getWorkerManager();
    expect(a).toBe(b);
    a.destroy();
  });
});
