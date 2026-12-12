/**
 * SM-200-SPARSE-PROJECTION-01-R1 §5 — Lifecycle invalidation DURING construction.
 *
 * The earlier SM-200 provider spec established only PRE-aborted reads and revision changes AFTER a
 * completed build. R1 requires the actual in-flight boundaries: while a projection is still being
 * CONSTRUCTED, the world can move:
 *
 *   - the revision advances,
 *   - the snapshot is released,
 *   - authorization is revoked,
 *   - the read is aborted.
 *
 * Architectural note (drives test design): for a grouped/filtered query the projection is built
 * inside `openQuery` (via `countsFor`); for an ungrouped query `openQuery` is cheap and the build is
 * deferred to the first navigation call (`locateOption`/`getRows`/`dataHubNavigationIndex`). Either
 * way, a real build is only tens of ms while a real revision advance needs a full IndexedDB install
 * to commit (~seconds), so a wall-clock race is not deterministic. We therefore route the build
 * through a controllable worker whose reply we GATE: the build's result is only delivered after the
 * mutation has fully committed. `reassertLive` runs after the build resolves, so it observes the
 * now-committed world regardless of timing.
 *
 * Contract (see `DataHubSparseProvider.reassertLive` / `countsFor`): the SHARED construction may
 * settle and cache (a concurrent VALID read is not cancelled), but the OBSOLETE read/open must
 * NEVER return a result — cancellation of the read, not of the shared build.
 */
import { describe, expect, it } from 'vitest';
import { DataHubSparseProvider } from '../../src/sparse/data-hub-sparse-provider';
import type { NavBuildWorkerFactory, SerializableNavBuildRequest } from '../../src/sparse/offthread-build';
import { runBuildNavProjectionRequest } from '../../src/sparse/offthread-build';
import { StaleSnapshotError } from '../../src/sparse/spi';
import { AccessDeniedError as HubAccessDeniedError } from '../../src/errors';
import { installN, makeStack, type Stack } from './helpers';

const N = 24_000;
const W = 12;

function key(i: number): string {
  return 'r' + String(i).padStart(6, '0');
}

/**
 * A worker factory whose single build runs the REAL algorithm ({@link runBuildNavProjectionRequest})
 * but whose reply is HELD until `onStart()` resolves. The test controls exactly when the build is
 * observed as finished, so any mutation performed inside `onStart` lands strictly during
 * construction.
 */
function gatedWorker(onStart: () => Promise<unknown> | void): NavBuildWorkerFactory {
  return {
    create() {
      const api = {
        onmessage: null as ((ev: MessageEvent) => void) | null,
        postMessage(msg: unknown) {
          const m = msg as { id: number; payload: SerializableNavBuildRequest };
          void (async () => {
            await onStart();
            const result = runBuildNavProjectionRequest(m.payload);
            api.onmessage?.({ data: { id: m.id, ok: true, result } } as MessageEvent);
          })();
        },
        terminate() {
          api.onmessage = null;
        },
      };
      return api;
    },
  };
}

/** Worker factory that runs the real build with NO hold (for the recovery / baseline legs). */
function plainWorker(): NavBuildWorkerFactory {
  return gatedWorker(() => undefined);
}

/** Grouped provider (build happens inside openQuery) routed to the worker path. */
function groupedProvider(stack: Stack, factory: NavBuildWorkerFactory): DataHubSparseProvider {
  return new DataHubSparseProvider({
    hub: stack.hub,
    ref: stack.ref,
    config: { grouping: 'region', groupOf: (rec) => String((rec.value as { n: number }).n % 2) },
    navWorkerFactory: factory,
    serializablePredicates: { group: { kind: 'field', path: 'n' } },
  });
}

/** Ungrouped provider (openQuery is cheap; build defers to the first navigation call). */
function ungroupedProvider(stack: Stack, factory: NavBuildWorkerFactory): DataHubSparseProvider {
  return new DataHubSparseProvider({
    hub: stack.hub,
    ref: stack.ref,
    config: { grouping: 'none' },
    navWorkerFactory: factory,
    serializablePredicates: {},
  });
}

describe('SM-200-R1 §5 — revision advances DURING construction', () => {
  it('the in-flight open rejects with StaleSnapshotError; the new revision is observable afterwards', async () => {
    const stack: Stack = makeStack();
    try {
      await installN(stack, N);
      let advance: Promise<unknown> = Promise.resolve();
      const factory = gatedWorker(() => {
        // Construction has begun: advance the revision and let it COMMIT before we reply.
        advance = installN(stack, N + 1);
        return advance;
      });
      const p = groupedProvider(stack, factory);
      await expect(p.openQuery({ query: 'all' })).rejects.toBeInstanceOf(StaleSnapshotError);
      await advance;

      // Recovery: a fresh query sees the NEW revision (option count is independent of grouping).
      const p2 = groupedProvider(stack, plainWorker());
      const snap2 = await p2.openQuery({ query: 'all' });
      const nav2 = await p2.dataHubNavigationIndex(snap2.id);
      expect(nav2.getCounts().totalOptions).toBe(N + 1);
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});

describe('SM-200-R1 §5 — snapshot released DURING construction', () => {
  it('a read waiting on an in-flight (deferred) build rejects with StaleSnapshotError when released', async () => {
    const stack: Stack = makeStack();
    try {
      await installN(stack, N);
      let snapId: string | null = null;
      let p!: DataHubSparseProvider;
      // Ungrouped: openQuery is cheap; the projection build defers to locateOption. Hold the build,
      // then release the snapshot the in-flight read belongs to.
      const factory = gatedWorker(() => {
        if (snapId) p.release(snapId as never);
      });
      p = ungroupedProvider(stack, factory);
      const snap = await p.openQuery({ query: 'all' });
      snapId = snap.id;
      await expect(p.locateOption(snap.id, key(0))).rejects.toBeInstanceOf(StaleSnapshotError);

      // The snapshot really is gone: a subsequent read is stale too.
      await expect(p.getRows(snap.id, { offset: 0, limit: W })).rejects.toBeInstanceOf(StaleSnapshotError);
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});

describe('SM-200-R1 §5 — authorization revoked DURING construction', () => {
  it('the in-flight open rejects with a data-hub AccessDenied; no stale rows are returned', async () => {
    const stack: Stack = makeStack();
    try {
      await installN(stack, N);
      const factory = gatedWorker(() => {
        // Revoke while the build is in flight.
        stack.gate.revoke();
      });
      const p = groupedProvider(stack, factory);
      await expect(p.openQuery({ query: 'all' })).rejects.toBeInstanceOf(HubAccessDeniedError);
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});

describe('SM-200-R1 §5 — read aborted DURING construction', () => {
  it('aborting mid-construction rejects with ViewportAbortedError; the shared build is NOT cancelled', async () => {
    const stack: Stack = makeStack();
    try {
      await installN(stack, N);
      const ac = new AbortController();
      const factory = gatedWorker(() => {
        ac.abort(); // abort the read while the build is in flight
      });
      const p = groupedProvider(stack, factory);
      await expect(p.openQuery({ query: 'all', signal: ac.signal })).rejects.toMatchObject({
        name: 'ViewportAbortedError',
      });

      // The shared construction still settles/caches: a later query on the same (now active)
      // revision succeeds with exact windows — the abort cancelled the OPEN, not the build.
      const p2 = groupedProvider(stack, plainWorker());
      const snap = await p2.openQuery({ query: 'all' });
      // Grouped by n%2 ⇒ two headers interleaved; first option is still key(0).
      const first = await p2.getRows(snap.id, { offset: 0, limit: W });
      const firstOption = first.rows.find((r) => r.kind === 'option');
      expect(firstOption?.optionKey).toBe(key(0));
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});

describe('SM-200-R1 §5 — valid recovery after a mid-construction revision advance', () => {
  it('a fresh query recovers with a projection built over the advanced revision', async () => {
    const stack: Stack = makeStack();
    try {
      await installN(stack, N);
      let advance: Promise<unknown> = Promise.resolve();
      const p = groupedProvider(
        stack,
        gatedWorker(() => {
          advance = installN(stack, N + 5);
          return advance;
        }),
      );
      await expect(p.openQuery({ query: 'all' })).rejects.toBeInstanceOf(StaleSnapshotError);
      await advance;

      const p2 = groupedProvider(stack, plainWorker());
      const snap2 = await p2.openQuery({ query: 'all' });

      // Spot-check that the projection was built over the ADVANCED revision's records (option
      // count is independent of grouping; grouped totalRows additionally counts header rows).
      const nav = await p2.dataHubNavigationIndex(snap2.id);
      expect(nav.getCounts().totalOptions).toBe(N + 5);
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});
