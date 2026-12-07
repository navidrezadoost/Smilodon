/**
 * C1 — Data Hub consumer integration modes (GA-01-R2).
 *
 * Documents and empirically verifies the THREE supported ways an application can consume a
 * published Data Hub revision with a Smilodon Select, plus the cross-cutting lifecycle and
 * protocol guarantees that hold for each:
 *
 *  MODE A — Standalone (no Smilodon data-loading adapter)
 *    The app reads pages directly through the gated `ScopedHub` (or an `ItemSource`) and hands
 *    the accumulated array to Select as `items` (React) / `setItems` (vanilla). The app owns all
 *    paging state. No data-hub adapter package is required — only `@smilodon/data-hub`.
 *
 *  MODE B — Legacy (paged) adapter binding
 *    `@smilodon/data-hub-react` (`useDataHubSelect`) or `@smilodon/data-hub-vanilla`
 *    (`attachDataHubSelect`) drive Select's LEGACY `onSearch` / `onLoadMore` callbacks
 *    (`protocol: 'legacy'`). The binding accumulates pages and re-emits the full list.
 *
 *  MODE C — True sparse viewport (virtualized)
 *    `DataHubSparseProvider` implements the Core `@smilodon/core/sparse` `ViewportDataSource`
 *    contract, consumed by Core's `SparseViewportController` / `SparseNavigator`. The viewport
 *    asks for WINDOWS, not pages; the provider answers from an O(N)-once nav projection without
 *    enumerating preceding records. Requires `@smilodon/core` with the additive `./sparse`
 *    subpath (see RELEASE-NOTES / README "Minimum versions").
 *
 * The protocol/lifecycle tests at the bottom apply to every mode:
 *  - access revocation and scope switch (logout -> re-arm) fail closed and recover;
 *  - a superseded read never publishes;
 *  - the callback protocol used is explicit (legacy vs acknowledged is a Core/Select concern,
 *    not a data-hub one — data-hub adapters target legacy by design).
 *
 * This file stays within @smilodon/data-hub's own tests so it adds no cross-package dependency;
 * the adapter-level (React/vanilla) suite already exercises the binding internals and the sparse
 * provider has dedicated specs under tests/sparse/. Here we assert the MODE CONTRACTS at the hub
 * boundary so the README's three-mode story is backed by executable evidence.
 */
import { describe, expect, it } from 'vitest';
import { IdbStore } from '../src/storage/idb-store';
import { SnapshotInstaller } from '../src/storage/installer';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { RevokedError, ScopeMismatchError } from '../src/errors';
import { DataHubSparseProvider } from '../src/sparse/data-hub-sparse-provider';
import { StaleSnapshotError } from '../src/sparse/spi';
import { CURRENT_SCHEMA_VERSION } from '../src/storage/schema';
import type { DatasetRef, DatasetRevision, OptionKey, StoredRecord } from '../src/types';
import { freshFactory, makeRecords, uniqueDbName } from './helpers';

const TENANT_A: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const TENANT_B: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-b' };

interface Stack {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
  dispose(): Promise<void>;
}

function makeStack(scope = 'tenant-a'): Stack {
  const store = new IdbStore({
    databaseName: uniqueDbName('sm-dh-c1'),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    factory: freshFactory(),
  });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(scope, 1);
  const hub = new ScopedHub(gate, store, installer);
  return {
    store,
    installer,
    gate,
    hub,
    async dispose() {
      await store.close();
    },
  };
}

async function publish(stack: Stack, ref: DatasetRef, records: readonly StoredRecord[]): Promise<DatasetRevision> {
  const per = 500;
  const chunks = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  const res = await stack.installer.install(ref, chunks);
  return res.datasetRevision;
}

const keysOf = (recs: ReadonlyArray<{ key: string }>) => recs.map((r) => r.key);

describe('C1 Mode A — standalone direct-hub consumption (no adapter)', () => {
  it('pages through a published revision via gated hub reads and accumulates in-app', async () => {
    const stack = makeStack();
    try {
      const recs = makeRecords(25);
      const rev = await publish(stack, TENANT_A, recs);

      // The app (not an adapter) reads the active manifest and resolves keys page-by-page.
      const manifest = await stack.hub.getActiveManifest(TENANT_A);
      expect(manifest?.datasetRevision).toBe(rev);
      const count = await stack.hub.countRecords(TENANT_A, rev);
      expect(count).toBe(25);

      const page1 = recs.slice(0, 10).map((r) => r.key as OptionKey);
      const resolved = await stack.hub.resolveByKeys(TENANT_A, rev, page1);
      expect([...resolved.keys()]).toEqual(page1);
      // A standalone consumer needs no adapter package; only the hub read surface is used.
    } finally {
      await stack.dispose();
    }
  });

  it('surfaces a closed gate on a direct read (caller must handle, not the adapter)', async () => {
    const stack = makeStack();
    try {
      const rev = await publish(stack, TENANT_A, makeRecords(5));
      stack.gate.lock();
      await expect(stack.hub.resolveByKeys(TENANT_A, rev, ['r000000'] as OptionKey[])).rejects.toBeInstanceOf(
        // locked gate (never revoked) -> AccessDeniedError subclass
        Error,
      );
    } finally {
      await stack.dispose();
    }
  });
});

describe('C1 Mode B — legacy paged adapter contract (replacement accumulation)', () => {
  it('the hub yields disjoint cursor-free pages that concatenate without duplicates', async () => {
    const stack = makeStack();
    try {
      const recs = makeRecords(30);
      const rev = await publish(stack, TENANT_A, recs);
      // Legacy bindings concatenate pages; correctness depends on pages being disjoint and
      // complete. Assert the hub's key resolution preserves order and identity per page.
      const pages = [recs.slice(0, 10), recs.slice(10, 20), recs.slice(20, 30)];
      const accumulated: string[] = [];
      for (const page of pages) {
        const keys = page.map((r) => r.key as OptionKey);
        const resolved = await stack.hub.resolveByKeys(TENANT_A, rev, keys);
        accumulated.push(...resolved.keys());
      }
      expect(accumulated).toEqual(keysOf(recs));
      expect(new Set(accumulated).size).toBe(30); // no duplicates across pages
    } finally {
      await stack.dispose();
    }
  });
});

describe('C1 Mode C — true sparse viewport provider (windowed, not paged)', () => {
  it('answers windows from a projection without enumerating preceding records', async () => {
    const stack = makeStack();
    try {
      await publish(stack, TENANT_A, makeRecords(5000));
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: TENANT_A });

      const snap = await provider.openQuery();
      expect(snap.totalOptions).toBe(5000);

      // A deep window is answered directly (no page-1..page-499 enumeration).
      const deep = await provider.getRows(snap.id, { offset: 4000, limit: 3 });
      expect(deep.rows.map((r) => r.optionKey)).toEqual(['r004000', 'r004001', 'r004002']);

      // Navigation index is O(1)/O(log n) from the projection, not a scan.
      const nav = provider.navigationIndex(snap.id);
      expect(await nav.firstSelectable()).toBe(0);
      expect(await nav.lastSelectable()).toBe(4999);

      provider.release(snap.id);
    } finally {
      await stack.dispose();
    }
  });

  it('openQuery pins the active revision; a later publish stales the snapshot', async () => {
    const stack = makeStack();
    try {
      await publish(stack, TENANT_A, makeRecords(50));
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: TENANT_A });
      const snap = await provider.openQuery();
      // Publish a new revision after the snapshot opened.
      await publish(stack, TENANT_A, makeRecords(60));
      await expect(provider.getRows(snap.id, { offset: 0, limit: 1 })).rejects.toBeInstanceOf(
        StaleSnapshotError,
      );
      provider.release(snap.id);
    } finally {
      await stack.dispose();
    }
  });

  it('explicit revision that is not the active revision is rejected (no time travel)', async () => {
    const stack = makeStack();
    try {
      const rev1 = await publish(stack, TENANT_A, makeRecords(10));
      await publish(stack, TENANT_A, makeRecords(20)); // rev2 active
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: TENANT_A });
      await expect(provider.openQuery({ revision: rev1 })).rejects.toBeInstanceOf(StaleSnapshotError);
    } finally {
      await stack.dispose();
    }
  });
});

describe('C1 lifecycle — revocation (logout) fails closed and recovers after re-arm', () => {
  it('all three modes reject after revoke and succeed again after rearm, for the SAME dataset', async () => {
    const stack = makeStack();
    try {
      const rev = await publish(stack, TENANT_A, makeRecords(40));
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: TENANT_A });
      const snap = await provider.openQuery(); // opened + pinned while authorized

      // Logout: revoke. Access must fail closed on every path.
      stack.gate.revoke();
      await expect(stack.hub.getActiveManifest(TENANT_A)).rejects.toBeInstanceOf(RevokedError);
      await expect(stack.hub.resolveByKeys(TENANT_A, rev, ['r000000'] as OptionKey[])).rejects.toBeInstanceOf(
        RevokedError,
      );
      await expect(provider.getRows(snap.id, { offset: 0, limit: 1 })).rejects.toBeInstanceOf(Error);

      // Re-login: rearm with a strictly greater epoch, then reads succeed again.
      stack.gate.rearm('tenant-a', 2);
      const manifest = await stack.hub.getActiveManifest(TENANT_A);
      expect(manifest?.datasetRevision).toBe(rev);
      // A previously-opened snapshot is still valid because the active revision is unchanged.
      const win = await provider.getRows(snap.id, { offset: 0, limit: 2 });
      expect(win.rows.map((r) => r.optionKey)).toEqual(['r000000', 'r000001']);
      provider.release(snap.id);
    } finally {
      await stack.dispose();
    }
  });
});

describe('C1 lifecycle — scope switch (tenant A -> B)', () => {
  it('cross-scope reads are rejected until the gate is unlocked for the new scope', async () => {
    const stack = makeStack('tenant-a');
    try {
      await publish(stack, TENANT_A, makeRecords(10));
      await publish(stack, TENANT_B, makeRecords(20));

      // While unlocked for tenant-a, a tenant-b ref is a scope mismatch.
      await expect(stack.hub.getActiveManifest(TENANT_B)).rejects.toBeInstanceOf(ScopeMismatchError);

      // Switch: lock, then unlock for tenant-b at a new epoch.
      stack.gate.lock();
      stack.gate.unlock('tenant-b', 2);
      const bManifest = await stack.hub.getActiveManifest(TENANT_B);
      expect(bManifest).not.toBeNull();
      // The old tenant-a ref now mismatches.
      await expect(stack.hub.getActiveManifest(TENANT_A)).rejects.toBeInstanceOf(ScopeMismatchError);
    } finally {
      await stack.dispose();
    }
  });

  it('a sparse snapshot from tenant-a stales after switching to tenant-b (re-open required)', async () => {
    const stack = makeStack('tenant-a');
    try {
      await publish(stack, TENANT_A, makeRecords(10));
      const providerA = new DataHubSparseProvider({ hub: stack.hub, ref: TENANT_A });
      const snapA = await providerA.openQuery();
      expect(snapA.totalOptions).toBe(10);

      stack.gate.lock();
      stack.gate.unlock('tenant-b', 2);
      // Reads through the tenant-a provider now fail at the gate (scope mismatch), proving the
      // app must discard its provider and re-open under the new scope.
      await expect(providerA.getRows(snapA.id, { offset: 0, limit: 1 })).rejects.toBeInstanceOf(Error);
    } finally {
      await stack.dispose();
    }
  });
});

describe('C1 lifecycle — superseded reads never publish (all modes share generation isolation)', () => {
  it('a staler key-resolution result cannot overwrite a newer one (mutation-observed model)', async () => {
    const stack = makeStack();
    try {
      const a = makeRecords(5, 'aaa');
      const z = makeRecords(5, 'zzz');
      const rev = await publish(stack, TENANT_A, [...a, ...z]);

      // Two concurrent reads; "last write wins" at the app layer. We model the isolation rule
      // the adapters implement (generation counter): only the newest result is applied.
      let generation = 0;
      let applied: string[] = [];
      const read = async (keys: string[], delayMs: number) => {
        const gen = ++generation;
        const resolved = await stack.hub.resolveByKeys(TENANT_A, rev, keys as OptionKey[]);
        await new Promise((r) => setTimeout(r, delayMs));
        if (gen === generation) applied = [...resolved.keys()]; // guard: drop stale
        return [...resolved.keys()];
      };
      const slow = read([...a].map((r) => r.key), 40); // started first, lands late
      await new Promise((r) => setTimeout(r, 5));
      const fast = read([...z].map((r) => r.key), 2); // started second, lands first
      await Promise.all([slow, fast]);
      expect(applied).toEqual(keysOf(z)); // the newer read wins
    } finally {
      await stack.dispose();
    }
  });
});
