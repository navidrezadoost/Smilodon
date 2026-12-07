/**
 * P03-S3 — Data Hub React binding: useDataHubSelect hook.
 *
 * Uses @testing-library/react's renderHook/act against the real (source-level) gated hub +
 * fake-indexeddb. Asserts the replacement-model accumulation, generation-invalidated
 * supersession, detach/unmount safety, and gate-error surfacing.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { IdbStore } from '../../data-hub/src/storage/idb-store';
import { SnapshotInstaller } from '../../data-hub/src/storage/installer';
import { AccessGate } from '../../data-hub/src/access/access-gate';
import { ScopedHub } from '../../data-hub/src/access/scoped-hub';
import { RevokedError } from '../../data-hub/src/errors';
import type { DatasetRef, DatasetRevision, StoredRecord } from '../../data-hub/src/types';
import { useDataHubSelect } from '../src/use-data-hub-select';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function freshFactory(): IDBFactory {
  return new (globalThis as unknown as { IDBFactory: new () => IDBFactory }).IDBFactory();
}

function records(prefix: string, n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    const key = `${prefix}${String(i).padStart(3, '0')}`;
    out.push({ key, value: { label: `Label ${prefix}${i}` } });
  }
  return out;
}

async function setup(seed: StoredRecord[]) {
  const store = new IdbStore({ databaseName: `react-hook-${Date.now()}-${Math.random()}`, schemaVersion: 1, factory: freshFactory() });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  gate.unlock(REF.scopeIdentity, 1);
  const res = await installer.install(REF, [{ index: 0, records: seed }]);
  return { store, gate, hub, revision: res.datasetRevision as DatasetRevision };
}

const values = (items: ReadonlyArray<{ value: string | number }>) => items.map((i) => i.value);
// Expected option-key order for a seeded record set (StoredRecord.key is the option key).
const keysOf = (recs: ReadonlyArray<{ key: string }>) => recs.map((r) => r.key);

describe('P03-S3 — useDataHubSelect', () => {
  it('auto-loads the first page on mount', async () => {
    const { store, hub, revision } = await setup(records('i', 30));
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10 }),
    );
    await waitFor(() => expect(result.current.items.length).toBe(10));
    expect(values(result.current.items)).toEqual(keysOf(records('i', 10)));
    expect(result.current.exhausted).toBe(false);
    unmount();
    await store.close();
  });

  it('onSearch filters by normalized key prefix (replacement: resets the list)', async () => {
    const mixed: StoredRecord[] = [...records('aaa', 2), ...records('bbb', 2)];
    const { store, hub, revision } = await setup(mixed);
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10 }),
    );
    await waitFor(() => expect(result.current.items.length).toBe(4));
    act(() => result.current.onSearch('bbb'));
    await waitFor(() => expect(values(result.current.items)).toEqual(['bbb000', 'bbb001']));
    unmount();
    await store.close();
  });

  it('onLoadMore accumulates pages (replacement model re-emits full accumulated list)', async () => {
    const { store, hub, revision } = await setup(records('m', 25));
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10 }),
    );
    await waitFor(() => expect(result.current.items.length).toBe(10));
    act(() => result.current.onLoadMore(2));
    await waitFor(() => expect(result.current.items.length).toBe(20));
    act(() => result.current.onLoadMore(3));
    await waitFor(() => expect(result.current.items.length).toBe(25));
    expect(result.current.exhausted).toBe(true);
    // Full ordered set, no duplicates.
    expect(values(result.current.items)).toEqual(keysOf(records('m', 25)));
    unmount();
    await store.close();
  });

  it('loadMore after exhaustion resolves null and does not change items', async () => {
    const { store, hub, revision } = await setup(records('e', 5));
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10 }),
    );
    await waitFor(() => expect(result.current.items.length).toBe(5));
    let page: unknown;
    await act(async () => {
      page = await result.current.loadMore();
    });
    expect(page).toBeNull();
    expect(result.current.items.length).toBe(5);
    unmount();
    await store.close();
  });

  it('a newer search supersedes an in-flight slow search (last wins)', async () => {
    const { store, hub, revision } = await setup([...records('aaa', 2), ...records('bbb', 2)]);
    // Wrap the hub so the FIRST (aaa) readPage blocks on a manual gate; bbb resolves at once.
    let releaseFirst: () => void = () => {};
    const firstGate = new Promise<void>((r) => (releaseFirst = r));
    let firstCall = true;
    const spiedHub = {
      readPage: async (...args: Parameters<typeof hub.readPage>) => {
        if (firstCall) {
          firstCall = false;
          await firstGate;
        }
        return hub.readPage(...args);
      },
    } as unknown as typeof hub;

    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub: spiedHub, ref: REF, revision, pageSize: 10, autoLoad: false }),
    );
    // Start aaa (blocks), then supersede with bbb (fast).
    act(() => result.current.onSearch('aaa'));
    await waitFor(() => expect(firstCall).toBe(false)); // aaa read started + is blocked
    act(() => result.current.onSearch('bbb'));
    await waitFor(() => expect(values(result.current.items)).toEqual(['bbb000', 'bbb001']));
    // Now release the stale aaa read; its result must be dropped (generation stale).
    await act(async () => {
      releaseFirst();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(values(result.current.items)).toEqual(['bbb000', 'bbb001']);
    unmount();
    await store.close();
  });

  it('surfaces access errors via onError and error state (never empty success)', async () => {
    const { store, gate, hub, revision } = await setup(records('x', 3));
    const onError = vi.fn();
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10, autoLoad: false, onError }),
    );
    gate.revoke();
    await act(async () => {
      await result.current.search('').catch(() => {
        /* expected */
      });
    });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(RevokedError));
    expect(onError).toHaveBeenCalled();
    expect(onError.mock.calls[0][0]).toBeInstanceOf(RevokedError);
    // A denied read must not produce a successful empty list.
    expect(result.current.items).toEqual([]);
    unmount();
    await store.close();
  });

  it('unmount invalidates in-flight reads (no state update after unmount)', async () => {
    const { store, hub, revision } = await setup(records('u', 20));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10, autoLoad: false }),
    );
    // Start a search, then unmount before it settles.
    act(() => result.current.onSearch(''));
    unmount();
    // Let the async settle; a stale write would log a React "update on unmounted" warning.
    await new Promise((r) => setTimeout(r, 30));
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
    await store.close();
  });

  // Step 4 (P03-S4) — legacy callback contract audit, encoded as regressions.
  it('legacy contract: onSearch/onLoadMore are stable across renders and do not reset on prop churn', async () => {
    const { store, gate, hub, revision } = await setup(records('s', 30));
    void gate;
    const readSpy = vi.spyOn(hub, 'readPage');
    // `hub`/`ref` are stable identities (the hook requires callers to memoize them);
    // only the onPage/onError closures churn per render — which must NOT cause reads.
    const stableRef = REF;
    const { result, rerender, unmount } = renderHook(
      ({ n }: { n: number }) =>
        useDataHubSelect({
          hub,
          ref: stableRef,
          revision,
          pageSize: 10,
          onPage: () => void n,
          onError: () => void n,
        }),
      { initialProps: { n: 0 } },
    );
    await waitFor(() => expect(result.current.items.length).toBe(10));
    const readsAfterMount = readSpy.mock.calls.length;
    const firstSearch = result.current.onSearch;
    const firstLoadMore = result.current.onLoadMore;
    const itemsAfterMount = values(result.current.items);

    // Re-render repeatedly with equivalent fresh props.
    rerender({ n: 1 });
    rerender({ n: 2 });
    rerender({ n: 3 });
    await new Promise((r) => setTimeout(r, 20));

    // (a) no extra reads caused by rerenders; (b) items unchanged (no reset/dup);
    // (c) adapter callbacks keep stable identity so Core's subscription/teardown is unaffected.
    expect(readSpy.mock.calls.length).toBe(readsAfterMount);
    expect(values(result.current.items)).toEqual(itemsAfterMount);
    expect(result.current.onSearch).toBe(firstSearch);
    expect(result.current.onLoadMore).toBe(firstLoadMore);

    // (d) loadMore still accumulates after churn (replacement-safe, no duplicate page).
    await act(async () => {
      await result.current.onLoadMore(2);
    });
    await waitFor(() => expect(result.current.items.length).toBe(20));
    expect(new Set(values(result.current.items)).size).toBe(20);
    readSpy.mockRestore();
    unmount();
    await store.close();
  });

  it('legacy contract: onLoadMore before any page is loaded is a no-op (no cursor)', async () => {
    const { store, hub, revision } = await setup(records('n', 5));
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10, autoLoad: false }),
    );
    // No search yet → cursor null → loadMore is a no-op and does not throw.
    expect(result.current.cursor).toBeNull();
    act(() => result.current.onLoadMore());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.items).toEqual([]);
    unmount();
    await store.close();
  });

  it('re-pins and reloads when the revision changes', async () => {
    const { store, hub, revision } = await setup(records('a', 3));
    const { result, rerender, unmount } = renderHook(
      ({ rev }: { rev: DatasetRevision }) => useDataHubSelect({ hub, ref: REF, revision: rev, pageSize: 10 }),
      { initialProps: { rev: revision } },
    );
    await waitFor(() => expect(result.current.items.length).toBe(3));
    // New revision on the hub (same test store) — install then bump prop.
    const installerRes = await new SnapshotInstaller(store, { schemaVersion: 1 }).install(REF, [
      { index: 0, records: [{ key: 'zz', value: { label: 'Z' } }] },
    ]);
    rerender({ rev: installerRes.datasetRevision as DatasetRevision });
    await waitFor(() => expect(values(result.current.items)).toEqual(['zz']));
    unmount();
    await store.close();
  });

  // Step C1 (GA-01-R2) — React StrictMode double-invoke safety.
  it('StrictMode: double-invoked mount/cleanup does not throw, double-load, or leak', async () => {
    const { store, hub, revision } = await setup(records('sm', 30));
    const readSpy = vi.spyOn(hub, 'readPage');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    // React 18+ StrictMode runs mount → cleanup → mount. The hook must survive the spurious
    // cleanup (which sets mounted=false and bumps generation) and its re-mount, converge on a
    // single first page, and never emit an "update after unmount" warning.
    let result!: { current: ReturnType<typeof useDataHubSelect> };
    let unmount!: () => void;
    await act(async () => {
      ({ result, unmount } = renderHook(
        () => useDataHubSelect({ hub, ref: REF, revision, pageSize: 10 }),
        { wrapper: StrictMode },
      ));
    });
    await waitFor(() => expect(result.current.items.length).toBe(10));
    // Exactly the first page — no duplicated block from the double-invoke.
    expect(values(result.current.items)).toEqual(keysOf(records('sm', 10)));
    expect(new Set(values(result.current.items)).size).toBe(10);
    // loadMore still accumulates correctly after StrictMode settles.
    await act(async () => {
      await result.current.onLoadMore();
    });
    await waitFor(() => expect(result.current.items.length).toBe(20));
    expect(new Set(values(result.current.items)).size).toBe(20);
    expect(consoleError).not.toHaveBeenCalled();
    readSpy.mockRestore();
    consoleError.mockRestore();
    unmount();
    await store.close();
  });

  // Step C1 (GA-01-R2) — logout (revoke → rearm) lifecycle recovery.
  it('logout: revoke fails closed, then rearm + search recovers the same data', async () => {
    const { store, gate, hub, revision } = await setup(records('lg', 5));
    const onError = vi.fn();
    const { result, unmount } = renderHook(() =>
      useDataHubSelect({ hub, ref: REF, revision, pageSize: 10, autoLoad: false, onError }),
    );
    // Authorized read first.
    await act(async () => {
      await result.current.search('');
    });
    await waitFor(() => expect(result.current.items.length).toBe(5));
    // Logout: revoke. The next read fails closed and surfaces an error (not empty success).
    gate.revoke();
    await act(async () => {
      await result.current.search('').catch(() => {
        /* expected */
      });
    });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(RevokedError));
    expect(onError).toHaveBeenCalled();
    // Re-login: rearm at a greater epoch. A fresh search recovers the data.
    gate.rearm(REF.scopeIdentity, 2);
    await act(async () => {
      await result.current.search('');
    });
    await waitFor(() => expect(values(result.current.items)).toEqual(keysOf(records('lg', 5))));
    expect(result.current.error).toBeNull();
    unmount();
    await store.close();
  });
});
