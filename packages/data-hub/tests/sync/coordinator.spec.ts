/**
 * P05-W01 — SyncCoordinator state machine + single-flight + access-gating + cancellation.
 *
 * Deterministic fakes: no real network, no real timers (injected sleep), no IndexedDB. The
 * strategy is a controllable stub that reports what the coordinator must react to.
 */
import { describe, it, expect } from 'vitest';
import {
  SyncCoordinator,
  type SyncStrategy,
  type StrategyOutcome,
  type StrategyRunContext,
} from '../../src/sync/coordinator';
import { SyncStateMachine } from '../../src/sync/state-machine';
import type { SyncIdentity } from '../../src/sync/types';
import { AccessGate } from '../../src/access/access-gate';
import { SyncAccessBlockedError, SyncNetworkError, SyncDisposedError } from '../../src/errors';

const ID: SyncIdentity = { scopeIdentity: 'tenant-a', datasetKey: 'customers', definitionVersion: 'v1' };

function unlockedGate(): AccessGate {
  const gate = new AccessGate();
  gate.unlock(ID.scopeIdentity, 1);
  return gate;
}

function scripted(behaviors: Array<(ctx: StrategyRunContext) => Promise<StrategyOutcome>>): {
  strategy: SyncStrategy;
  runs: () => number;
} {
  let i = 0;
  return {
    strategy: {
      kind: 'snapshot-once',
      async run(ctx) {
        const b = behaviors[Math.min(i, behaviors.length - 1)];
        i += 1;
        return b(ctx);
      },
    },
    runs: () => i,
  };
}

const commit = (rev: number): StrategyOutcome => ({
  kind: 'committed',
  via: 'full-snapshot',
  datasetRevision: rev,
});

function makeCoord(
  gate: AccessGate,
  strategy: SyncStrategy,
  extra: Partial<ConstructorParameters<typeof SyncCoordinator>[0]> = {},
): SyncCoordinator {
  return new SyncCoordinator({
    gate,
    resolveStrategy: () => strategy,
    now: () => 1000,
    sleep: (_ms: number, signal: AbortSignal) =>
      new Promise<void>((res, rej) => {
        if (signal.aborted) rej(new Error('aborted'));
        setTimeout(res, 0);
      }),
    backoff: () => 0,
    ...extra,
  });
}

describe('P05-W01 SyncStateMachine', () => {
  it('starts idle and enforces the allow-list', () => {
    const m = new SyncStateMachine();
    expect(m.state).toBe('idle');
    expect(SyncStateMachine.canTransition('idle', 'checking')).toBe(true);
    expect(SyncStateMachine.canTransition('idle', 'publishing')).toBe(false);
    expect(() => m.transition('publishing')).toThrow(/illegal/);
  });

  it('emits ordered transition events', () => {
    const m = new SyncStateMachine();
    const seq: string[] = [];
    m.onChange((e) => seq.push(`${e.from}->${e.to}`));
    m.transition('checking');
    m.transition('downloading');
    expect(seq).toEqual(['idle->checking', 'checking->downloading']);
  });

  it('disposed is terminal', () => {
    const m = new SyncStateMachine();
    m.transition('disposed');
    expect(m.isTerminal).toBe(true);
    expect(SyncStateMachine.canTransition('disposed', 'idle')).toBe(false);
  });

  it('B4: a mid-flight attempt may SETTLE straight back to idle (cancel/fail before publish)', () => {
    // Regression: `reset()` used by settleCancelled/fail threw "downloading -> idle" because the
    // allow-list omitted the terminal settle edges from the mid-flight states. `idle` from a
    // mid-flight state is a settle (cancel/fail), never a commit (that is publishing->idle only).
    expect(SyncStateMachine.canTransition('downloading', 'idle')).toBe(true);
    expect(SyncStateMachine.canTransition('applying', 'idle')).toBe(true);
    const m = new SyncStateMachine();
    m.transition('checking');
    m.transition('downloading');
    expect(() => m.reset('cancelled')).not.toThrow();
    expect(m.state).toBe('idle');
    const m2 = new SyncStateMachine();
    m2.transition('checking');
    m2.transition('downloading');
    m2.transition('applying');
    expect(() => m2.reset('strategy-error')).not.toThrow();
    expect(m2.state).toBe('idle');
  });
});

describe('P05-W01 SyncCoordinator', () => {
  it('commits: goes through checking->downloading->applying->publishing->idle', async () => {
    const gate = unlockedGate();
    const states: string[] = [];
    const strat = scripted([
      async (ctx) => {
        ctx.enter('downloading');
        ctx.enter('applying');
        ctx.checkAccess();
        ctx.enter('publishing');
        return commit(1);
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    coord.onTransition((e) => states.push(e.to));
    const res = await coord.sync(ID);
    expect(res.kind).toBe('committed');
    expect(res.kind === 'committed' && res.datasetRevision).toBe(1);
    expect(coord.state).toBe('idle');
    expect(states).toContain('checking');
    expect(states).toContain('publishing');
  });

  it('B4: a strategy that stops at downloading (no publishing) still settles as committed', async () => {
    // Regression: the coordinator's success path called machine.reset('committed') which threw
    // "downloading -> idle" for a strategy that entered `downloading` but did not pass through
    // `applying`/`publishing` before returning a commit outcome.
    const gate = unlockedGate();
    const strat = scripted([
      async (ctx) => {
        ctx.enter('downloading');
        ctx.checkAccess();
        return commit(2);
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    const res = await coord.sync(ID);
    expect(res.kind).toBe('committed');
    expect(res.kind === 'committed' && res.datasetRevision).toBe(2);
    expect(coord.state).toBe('idle');
    expect(coord.freshness(ID).committedRevision).toBe(2);
  });

  it('single-flight: concurrent syncs share one attempt', async () => {
    const gate = unlockedGate();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const strat = scripted([
      async () => {
        await held;
        return commit(1);
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    const p1 = coord.sync(ID);
    const p2 = coord.sync(ID);
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(strat.runs()).toBe(1);
    expect(r1).toEqual(r2);
  });

  it('no-change: reports validated revision and does not require commit', async () => {
    const gate = unlockedGate();
    const strat = scripted([async () => ({ kind: 'no-change', datasetRevision: 5 })]);
    const coord = makeCoord(gate, strat.strategy);
    coord.seedCommitted(ID, 5);
    const res = await coord.sync(ID);
    expect(res.kind).toBe('no-change');
    expect(coord.freshness(ID).lastValidatedAt).toBe(1000);
  });

  it('access-blocked: locked gate fails closed before any strategy run', async () => {
    const gate = new AccessGate(); // locked
    const strat = scripted([async () => commit(1)]);
    const coord = makeCoord(gate, strat.strategy);
    const res = await coord.sync(ID);
    expect(res.kind).toBe('access-blocked');
    expect(strat.runs()).toBe(0);
    expect(coord.state).toBe('idle');
  });

  it('access revoked mid-sync prevents honoring a commit', async () => {
    const gate = unlockedGate();
    const strat = scripted([
      async () => {
        gate.revoke(); // revoke during the attempt
        return commit(1);
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    const res = await coord.sync(ID);
    expect(res.kind).toBe('access-blocked');
    expect(coord.freshness(ID).committedRevision).toBeNull();
  });

  it('strategy checkAccess throws when scope epoch changed mid-sync', async () => {
    const gate = unlockedGate();
    let threw = false;
    const strat = scripted([
      async (ctx) => {
        gate.unlock(ID.scopeIdentity, 2); // bump epoch (re-authorization)
        try {
          ctx.checkAccess();
        } catch (e) {
          threw = e instanceof SyncAccessBlockedError;
        }
        return commit(1);
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    await coord.sync(ID);
    expect(threw).toBe(true);
  });

  it('retryable network error backs off then succeeds', async () => {
    const gate = unlockedGate();
    const strat = scripted([
      async () => {
        throw new SyncNetworkError('down');
      },
      async () => commit(7),
    ]);
    const coord = makeCoord(gate, strat.strategy, { maxRetries: 3 });
    const res = await coord.sync(ID);
    expect(res.kind).toBe('committed');
    expect(strat.runs()).toBe(2);
  });

  it('exhausted retries -> failed with backoff-exhausted code', async () => {
    const gate = unlockedGate();
    const strat = scripted([
      async () => {
        throw new SyncNetworkError('down');
      },
    ]);
    const coord = makeCoord(gate, strat.strategy, { maxRetries: 2 });
    const res = await coord.sync(ID);
    expect(res.kind).toBe('failed');
    expect(res.kind === 'failed' && res.code).toBe('SYNC_BACKOFF_EXHAUSTED');
    expect(coord.state).toBe('idle');
  });

  it('non-retryable strategy error -> failed, previous revision preserved', async () => {
    const gate = unlockedGate();
    const strat = scripted([
      async () => {
        throw new Error('boom');
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    coord.seedCommitted(ID, 3);
    const res = await coord.sync(ID);
    expect(res.kind).toBe('failed');
    expect(res.kind === 'failed' && res.activeRevision).toBe(3);
  });

  it('cancellation via external AbortSignal settles as cancelled', async () => {
    const gate = unlockedGate();
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const strat = scripted([
      async () => {
        await hold;
        return commit(1);
      },
    ]);
    const coord = makeCoord(gate, strat.strategy);
    const ac = new AbortController();
    const p = coord.sync(ID, { signal: ac.signal });
    ac.abort();
    release();
    const res = await p;
    expect(res.kind).toBe('failed');
    expect(res.kind === 'failed' && res.code).toBe('SYNC_CANCELLED');
  });

  it('dispose is idempotent and terminal; sync rejects afterwards', async () => {
    const gate = unlockedGate();
    const strat = scripted([async () => commit(1)]);
    const coord = makeCoord(gate, strat.strategy);
    coord.dispose();
    coord.dispose();
    expect(coord.state).toBe('disposed');
    await expect(coord.sync(ID)).rejects.toBeInstanceOf(SyncDisposedError);
  });

  it('freshness reports committed revision, timestamps, and authorization', async () => {
    const gate = unlockedGate();
    const strat = scripted([async () => commit(4)]);
    const coord = makeCoord(gate, strat.strategy);
    await coord.sync(ID);
    const f = coord.freshness(ID);
    expect(f.committedRevision).toBe(4);
    expect(f.lastSynchronizedAt).toBe(1000);
    expect(f.authorized).toBe(true);
    gate.revoke();
    expect(coord.freshness(ID).authorized).toBe(false);
  });
});
