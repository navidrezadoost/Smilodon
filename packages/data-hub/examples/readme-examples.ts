/**
 * README examples — typechecked composition of every code block in `packages/data-hub/README.md`.
 *
 * This file is NOT executed and NOT published (it lives under `examples/`, outside `src/`). It
 * exists so the documentation snippets are proven to compile against the real public API — and,
 * via the root `tsc --noEmit`, against the workspace source. Each exported function mirrors one
 * README section; keep them in sync with the README.
 *
 * The sparse example (§11) imports `@smilodon/core/sparse`, which resolves in the monorepo source
 * build (P04-S1) and is documented in §3/§24 as not yet present in a published `@smilodon/core`.
 */

import {
  AccessGate,
  IdbStore,
  SnapshotInstaller,
  ScopedHub,
  CURRENT_SCHEMA_VERSION,
  bootstrap,
  resolveConfig,
  createHubSearch,
  createWorkerScanEngine,
  createModuleScanWorkerFactory,
  DataHubSparseProvider,
  SyncCoordinator,
  HostTransportBackend,
  type HostTransport,
  type DatasetRef,
  type DatasetRevision,
  type SnapshotProvider,
  type SyncStrategy,
} from '@smilodon/data-hub';
import { createDataHubItemSource } from '@smilodon/data-hub-vanilla';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import { SparseViewportController, FixedHeightGeometry } from '@smilodon/core/sparse';

/** §6 Quick start. */
export async function quickStart(): Promise<void> {
  const store = new IdbStore({ databaseName: 'app-data', schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate(); // locked by default
  const hub = new ScopedHub(gate, store, installer);

  const ref: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-42' };

  gate.unlock(ref.scopeIdentity, 1);

  const chunks = [
    { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
    { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
  ];
  const { datasetRevision } = await hub.installSnapshot(ref, chunks);

  const page = await hub.readPage(ref, datasetRevision, { limit: 50, prefix: 'a' });
  console.log(page.records, page.nextCursor);
}

/** §7 The access gate. */
export function gateLifecycle(gate: AccessGate, ref: DatasetRef): void {
  gate.unlock(ref.scopeIdentity, 1);
  gate.lock();
  gate.revoke();
  gate.rearm(ref.scopeIdentity, 2);
}

/** §8 Installing a snapshot. */
export async function installSnapshot(hub: ScopedHub, ref: DatasetRef): Promise<void> {
  const chunks = [{ index: 0, records: [{ key: 'a', value: { name: 'A' } }] }];
  const result = await hub.installSnapshot(ref, chunks);
  console.log(result.datasetRevision);
}

/** §9 Reading pages. */
export async function readingPages(hub: ScopedHub, ref: DatasetRef): Promise<void> {
  const revision: DatasetRevision = (await hub.getActiveManifest(ref))?.datasetRevision ?? 0;

  const page = await hub.readPage(ref, revision, {
    limit: 50,
    afterKey: undefined,
    prefix: 'ac',
  });
  for (const row of page.records) console.log(row.optionKey, row.value);

  for await (const _record of hub.streamOrdered(ref, revision, 500)) {
    /* ... */
  }
}

/** §10 Search — indexeddb-range default and worker-scan engine. */
export async function search(
  hub: ScopedHub,
  ref: DatasetRef,
  revision: DatasetRevision,
): Promise<void> {
  const workerScan = createWorkerScanEngine({
    workerFactory: createModuleScanWorkerFactory(
      new URL('@smilodon/data-hub/worker', import.meta.url),
    ),
  });
  const bound = createHubSearch(hub, { engines: [workerScan], defaultEngine: 'worker-scan' });
  const identity = bound.identityFor(ref, revision);
  const hits = await bound.registry.query(identity, { query: 'acme', limit: 20, match: 'prefix' });
  console.log(hits);
}

/** §11 Sparse viewport provider. */
export async function sparseViewport(hub: ScopedHub, ref: DatasetRef): Promise<void> {
  const provider = new DataHubSparseProvider({ hub, ref });
  const controller = new SparseViewportController({
    dataSource: provider,
    geometry: new FixedHeightGeometry(32),
    overscan: 4,
    estimatedRowHeight: 32,
    viewportHeight: () => 320,
  });

  const snap = await provider.openQuery();
  controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
  await controller.seekToRow(250_000);
}

/** §12 Worker URL strategies. */
export function workerUrls(): void {
  // bundler form
  const bundler: URL = new URL('@smilodon/data-hub/worker', import.meta.url);
  void bundler;
  // static / ESM host helper
  void import('@smilodon/data-hub').then(({ dataHubWorkerUrl }) => {
    const url: URL | null = dataHubWorkerUrl();
    void url;
  });
}

/** §13 Bootstrap (load / reuse / offline). */
export async function bootstrapLoad(
  hub: ScopedHub,
  ref: DatasetRef,
  transport?: HostTransport,
  provider?: SnapshotProvider,
): Promise<void> {
  const config = resolveConfig({ offlinePolicy: 'bounded-offline', maxStalenessMs: 5 * 60_000 });
  const { decision, revision } = await bootstrap(
    ref,
    { hub, config, transport, provider },
    { refresh: false },
  );
  void decision.outcome;
  void revision;
}

/** §14 Synchronization — the HOST supplies the concrete strategy. */
export function createSync(
  gate: AccessGate,
  transport: HostTransport,
  strategy: SyncStrategy,
): SyncCoordinator {
  const backend = new HostTransportBackend({
    transport,
    definitionVersion: 'v3',
    baseUrl: 'https://api.example.com',
  });
  void backend;
  return new SyncCoordinator({
    gate,
    resolveStrategy: (identity) => {
      void identity;
      return strategy;
    },
  });
}

/** §16 React & vanilla adapters — vanilla item source. */
export function vanillaAdapter(hub: ScopedHub, ref: DatasetRef, revision: DatasetRevision): void {
  const source = createDataHubItemSource({ hub, ref, pageSize: 50 });
  source.refresh(revision); // pin the revision you page over (defaults to 0)
  void source.first('ac').then((page) => {
    if (page.nextCursor !== null) void source.more(page.nextCursor);
  });
}

/** §16 React adapter hook surface (type-level). */
export type _UseDataHubSelect = typeof useDataHubSelect;

/** §20 Multi-tenant lifecycle. */
export async function multiTenant(
  gate: AccessGate,
  hub: ScopedHub,
  config: ReturnType<typeof resolveConfig>,
): Promise<void> {
  const onLogin = async (tenant: string, epoch: number) => {
    gate.lock();
    gate.unlock(tenant, epoch);
    const ref: DatasetRef = { datasetKey: 'customers', scopeIdentity: tenant };
    return bootstrap(ref, { hub, config });
  };
  const onLogout = async () => {
    gate.revoke();
  };
  const onSwitchTenant = async (nextTenant: string, epoch: number) => {
    gate.lock();
    gate.unlock(nextTenant, epoch);
  };
  await onLogin('tenant-42', 1);
  await onLogout();
  await onSwitchTenant('tenant-43', 2);
}
