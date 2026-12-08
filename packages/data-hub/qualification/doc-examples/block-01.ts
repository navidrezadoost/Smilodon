import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION,
  resolveConfig,
} from '@smilodon/data-hub';
import type { DatasetRef, DatasetRevision } from '@smilodon/data-hub';

export interface DataHub {
  readonly hub: ScopedHub;
  readonly gate: AccessGate;
  readonly ref: DatasetRef;
  readonly config: ReturnType<typeof resolveConfig>;
  /** Read one page pinned to `revision`. */
  page(revision: DatasetRevision, afterKey?: string): Promise<{ items: { value: string; label: string }[]; nextCursor: string | null }>;
  dispose(): void;
}

export function createDataHub(scopeIdentity: string, datasetKey: string): DataHub {
  const config = resolveConfig({ databaseName: 'app-data', offlinePolicy: 'strict-online' });
  const store = new IdbStore({ databaseName: config.databaseName, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  const ref: DatasetRef = { datasetKey, scopeIdentity };

  // Unlock after your backend authorizes (epoch must strictly increase).
  gate.unlock(scopeIdentity, 1);

  return {
    hub, gate, ref, config,
    async page(revision, afterKey) {
      const res = await hub.readPage(ref, revision, { limit: 50, afterKey });
      const items = res.records.map((r) => ({ value: String(r.optionKey), label: String(r.optionKey) }));
      return { items, nextCursor: res.nextCursor ?? null };
    },
    dispose() { gate.revoke(); },
  };
}
