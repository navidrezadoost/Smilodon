/**
 * Shared test helpers for Data Hub (P02). Real IndexedDB semantics via fake-indexeddb.
 */
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../src/storage/idb-store';
import { CURRENT_SCHEMA_VERSION, STORE_RECORDS, withTransaction } from '../src/storage/schema';
import type { DatasetRef, SnapshotChunk, StoredRecord } from '../src/types';
import type { BroadcastChannelLike, ChannelFactory, LockManagerLike } from '../src/sync/cross-tab';
import type { SyncResult } from '../src/sync/types';

let dbCounter = 0;

/** Fresh in-memory IDB factory (isolated per test). */
export function freshFactory(): IDBFactory {
  return new IDBFactory();
}

export function uniqueDbName(prefix = 'smilodon-test'): string {
  dbCounter += 1;
  return `${prefix}-${Date.now()}-${dbCounter}`;
}

/** Create an IdbStore backed by a fresh factory with a unique name. */
export function makeStore(factory: IDBFactory = freshFactory()): {
  store: IdbStore;
  factory: IDBFactory;
  name: string;
} {
  const name = uniqueDbName();
  const store = new IdbStore({ databaseName: name, schemaVersion: CURRENT_SCHEMA_VERSION, factory });
  return { store, factory, name };
}

export const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

/** Build chunks from an array of records, splitting every `per` records. */
export function toChunks(records: readonly StoredRecord[], per = 100): SnapshotChunk[] {
  const chunks: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx++) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  return chunks;
}

/** Generate `n` records keyed `r000000`.. with a small payload. */
export function makeRecords(n: number, prefix = 'r'): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    const key = `${prefix}${String(i).padStart(6, '0')}`;
    out.push({ key, value: { label: `Label ${i}`, n: i } });
  }
  return out;
}

/**
 * Read every published record row for a dataset (used by tests to assert that
 * key-based resolution does NOT enumerate the full record set).
 */
export async function readAllPublishedRows(store: IdbStore, ref: DatasetRef): Promise<unknown[]> {
  const db = await store.getDb();
  const rows = await withTransaction(db, [STORE_RECORDS], 'readonly', (s) =>
    s.getAll<unknown>(STORE_RECORDS),
  );
  return (rows as Array<{ scopeIdentity?: string; datasetKey?: string }>).filter(
    (r) => r.scopeIdentity === ref.scopeIdentity && r.datasetKey === ref.datasetKey,
  );
}

/** Async iterable that yields chunks with control to inject a failure at a given index. */
export async function* iterateWithFailure(
  chunks: SnapshotChunk[],
  failAtIndex: number | null,
): AsyncGenerator<SnapshotChunk> {
  for (const chunk of chunks) {
    if (failAtIndex !== null && chunk.index === failAtIndex) {
      throw new Error(`injected failure at chunk ${chunk.index}`);
    }
    yield chunk;
  }
}

// ---------------------------------------------------------------------------
// Cross-tab coordination fakes (shared by P06-S1 / P06-S2 specs)
// ---------------------------------------------------------------------------

export interface HeldLock {
  name: string;
  mode: 'exclusive' | 'shared';
}

/** A minimal, correct-enough LockManager: exclusive locks queue; `ifAvailable` never queues. */
export function fakeLockManager(): { manager: LockManagerLike; held: () => HeldLock[] } {
  const held: HeldLock[] = [];
  const waiters: Array<() => void> = [];

  const conflicts = (name: string, mode: 'exclusive' | 'shared') => {
    return held.some((h) => h.name === name && (h.mode === 'exclusive' || mode === 'exclusive'));
  };

  const manager: LockManagerLike = {
    async request(name, options, callback) {
      const mode = options.mode ?? 'exclusive';
      if (options.ifAvailable && conflicts(name, mode)) {
        return callback(null); // not granted
      }
      while (!options.ifAvailable && conflicts(name, mode)) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      const token: HeldLock = { name, mode };
      held.push(token);
      try {
        return await callback({ name, mode });
      } finally {
        const i = held.indexOf(token);
        if (i >= 0) held.splice(i, 1);
        waiters.splice(0).forEach((w) => w());
      }
    },
  };
  return { manager, held: () => [...held] };
}

/** A JSON round-trip models the structured-clone boundary of BroadcastChannel. */
export function structuredCloneFallback(v: unknown): unknown {
  return JSON.parse(JSON.stringify(v));
}

// ---------------------------------------------------------------------------
// SyncResult narrowing (strict root `tsc`; the union members differ by `kind`)
// ---------------------------------------------------------------------------

/** Narrow a `SyncResult` to the committed member. */
export function asCommitted(r: SyncResult): Extract<SyncResult, { kind: 'committed' }> {
  if (r.kind !== 'committed') throw new Error(`expected committed, got ${r.kind}`);
  return r;
}

/** Narrow a `SyncResult` to the failed member (carries `activeRevision`). */
export function asFailed(r: SyncResult): Extract<SyncResult, { kind: 'failed' }> {
  if (r.kind !== 'failed') throw new Error(`expected failed, got ${r.kind}`);
  return r;
}

/** An in-memory BroadcastChannel bus: `factory` builds channels that relay to siblings. */
export function fakeChannelBus(): { factory: ChannelFactory } {
  const buses = new Map<string, BroadcastChannelLike[]>();
  const factory: ChannelFactory = (name: string) => {
    let listeners = buses.get(name);
    if (!listeners) {
      listeners = [];
      buses.set(name, listeners);
    }
    const self: BroadcastChannelLike = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const c of listeners!) {
          if (c === self) continue;
          c.onmessage?.({ data: structuredCloneFallback(message) });
        }
      },
      close() {
        const i = listeners!.indexOf(self);
        if (i >= 0) listeners!.splice(i, 1);
      },
    };
    listeners.push(self);
    return self;
  };
  return { factory };
}
