/**
 * Typechecked mirror of the `@smilodon/data-hub` README snippets.
 *
 * Every function below reproduces a code sample shown in
 * `packages/data-hub/README.md`. The root `tsc --noEmit` compiles this file against the
 * workspace source (see the `paths` mapping in the root `tsconfig.json`), so if a README
 * snippet drifts from the public API one of these examples stops typechecking.
 *
 * Rules:
 *   - This file illustrates *consumer usage*; nothing here runs during the test suite.
 *   - Framework-specific imports (`@smilodon/react`, `@smilodon/vue`, ...) are pulled in as
 *     `import type` only where a value import would require a framework runtime, keeping the
 *     example files typecheckable with just the workspace `paths`.
 *   - Angular is shown as annotated template metadata (the Angular compiler owns its decorators),
 *     mirroring the published `@smilodon/angular` component surface.
 */

import {
  AccessGate,
  IdbStore,
  SnapshotInstaller,
  ScopedHub,
  CURRENT_SCHEMA_VERSION,
  createHubSearch,
  createWorkerScanEngine,
  createModuleScanWorkerFactory,
  bootstrap,
  resolveConfig,
  HostTransportBackend,
  SyncCoordinator,
  makeStrategyResolver,
  makePolicy,
  DataHubSparseProvider,
  dataHubWorkerUrl,
  createHttpChunkSource,
} from '@smilodon/data-hub';
import type {
  DatasetRef,
  DatasetRevision,
  SnapshotChunk,
  StoredRecord,
  BootstrapOptions,
  HostTransport,
  ChunkSource,
  HubSearch,
  PolicyConfig,
  SyncStrategy,
  SyncIdentity,
} from '@smilodon/data-hub';

import { SparseViewportController, FixedHeightGeometry } from '@smilodon/core/sparse';
import { DataHubSparseProvider as _SparseProvider } from '@smilodon/data-hub';
import { createDataHubItemSource } from '@smilodon/data-hub-vanilla';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import { createSelect } from '@smilodon/vanilla';
import type { SelectItem as VanillaSelectItem } from '@smilodon/vanilla';
import { Select as ReactSelect } from '@smilodon/react';
import type { SelectItem as ReactSelectItem } from '@smilodon/react';
import { Select as VueSelect } from '@smilodon/vue';
import { Select as SvelteSelect } from '@smilodon/svelte';
import { Select as SolidSelect } from '@smilodon/solid';
// React is only imported by type here; the JSX below is compiled because the root tsconfig sets
// `jsx: react-jsx`.
import * as React from 'react';

// ---------------------------------------------------------------------------------------------
// Shared wiring used by every example (README §6 Quick start).
// ---------------------------------------------------------------------------------------------

const ref: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-42' };

export function makeHub() {
  const store = new IdbStore({ databaseName: 'app-data', schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate(); // locked by default
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, gate, hub };
}

// ---------------------------------------------------------------------------------------------
// README §6 — Quick start
// ---------------------------------------------------------------------------------------------

export async function quickStart(): Promise<void> {
  const { gate, hub } = makeHub();

  // 1) Unlock after your backend authorizes; epoch must strictly increase.
  gate.unlock(ref.scopeIdentity, 1);

  // 2) Publish a snapshot (atomic, gated).
  const chunks: SnapshotChunk[] = [
    { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
    { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
  ];
  const { datasetRevision } = await hub.installSnapshot(ref, chunks);

  // 3) Read pages pinned to that revision.
  const page = await hub.readPage(ref, datasetRevision, { limit: 50, prefix: 'a' });
  console.log(page.records, page.nextCursor);
}

// ---------------------------------------------------------------------------------------------
// README §7 — The access gate
// ---------------------------------------------------------------------------------------------

export function accessGate(gate: AccessGate): void {
  gate.unlock(ref.scopeIdentity, 1); // after backend authorization
  gate.lock(); // e.g. hide the view; epoch retained for replay protection
  gate.revoke(); // logout / scope change — all access fails closed
  gate.rearm(ref.scopeIdentity, 2); // re-arm; requires a strictly greater epoch
}

// ---------------------------------------------------------------------------------------------
// README §8 — Installing a snapshot
// ---------------------------------------------------------------------------------------------

export async function installSnapshot(hub: ScopedHub): Promise<DatasetRevision> {
  // Chunks are validated, staged, and only made visible atomically on success. The caller (or a
  // downloader) supplies chunk-ordered records; installSnapshot returns the new revision.
  const chunks: SnapshotChunk[] = [
    { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
    { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
  ];
  const { datasetRevision } = await hub.installSnapshot(ref, chunks);
  return datasetRevision;
}

// ---------------------------------------------------------------------------------------------
// README §9 — Reading pages
// ---------------------------------------------------------------------------------------------

export async function readPages(hub: ScopedHub): Promise<void> {
  const revision = (await hub.getActiveManifest(ref))?.datasetRevision ?? 0;

  const page = await hub.readPage(ref, revision, {
    limit: 50,
    afterKey: undefined, // cursor; pass page.nextCursor for the next page
    prefix: 'ac', // optional normalized prefix filter
  });
  for (const row of page.records) console.log(row.optionKey, row.value);

  // Ordered streaming for large exports / custom virtualization.
  for await (const record of hub.streamOrdered(ref, revision, 500)) {
    void record;
  }
}

// ---------------------------------------------------------------------------------------------
// README §10 — Search (main-thread + worker-backed)
// ---------------------------------------------------------------------------------------------

export async function search(hub: ScopedHub, revision: DatasetRevision): Promise<void> {
  const searchRuntime = createHubSearch(hub); // fa preset, indexeddb-range default
  const identity = searchRuntime.identityFor(ref, revision);
  const hits = await searchRuntime.registry.query(identity, {
    query: 'acme',
    limit: 20,
    match: 'prefix',
  });
  void hits;
}

export function workerSearch(hub: ScopedHub): HubSearch {
  const workerScan = createWorkerScanEngine({
    workerFactory: createModuleScanWorkerFactory(
      new URL('@smilodon/data-hub/worker', import.meta.url), // packaged module worker
    ),
  });
  return createHubSearch(hub, { engines: [workerScan], defaultEngine: 'worker-scan' });
}

// ---------------------------------------------------------------------------------------------
// README §11 — Sparse viewport provider (Mode C)
// ---------------------------------------------------------------------------------------------

export async function sparseViewport(hub: ScopedHub): Promise<void> {
  const provider = new DataHubSparseProvider({ hub, ref /*, config, buildPolicy, navWorkerFactory */ });
  const controller = new SparseViewportController({
    dataSource: provider,
    geometry: new FixedHeightGeometry(32),
    overscan: 4,
    estimatedRowHeight: 32,
    viewportHeight: () => 320,
  });

  const snap = await provider.openQuery(); // pins the ACTIVE revision
  controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
  await controller.seekToRow(250_000); // answered from the projection
}

// ---------------------------------------------------------------------------------------------
// README §12 — Worker URL strategies
// ---------------------------------------------------------------------------------------------

export function workerUrlBundler(): URL {
  return new URL('@smilodon/data-hub/worker', import.meta.url);
}

export function workerUrlEsm(): URL | null {
  const url = dataHubWorkerUrl(); // URL to …/dist/worker.mjs, or null when import.meta.url unavailable
  return url;
}

// ---------------------------------------------------------------------------------------------
// README §13 — Bootstrap (load / reuse / offline)
// ---------------------------------------------------------------------------------------------

export async function bootstrapExample(
  hub: ScopedHub,
  transport: HostTransport,
  provider: BootstrapOptions['provider'],
): Promise<number | null> {
  const config = resolveConfig({ offlinePolicy: 'bounded-offline', maxStalenessMs: 5 * 60_000 });
  const { decision, revision } = await bootstrap(
    ref,
    {
      hub,
      config,
      transport, // optional HostTransport for conditional (ETag) revalidation
      provider, // optional SnapshotProvider: createDownloader(signal) => StreamDownloader
    },
    { refresh: false },
  );
  void decision.outcome;
  return revision;
}

/** A minimal `SnapshotProvider` built from a chunk source (README §13 provider shape). */
export function snapshotProvider(source: ChunkSource): BootstrapOptions['provider'] {
  void source;
  // Real providers build a StreamDownloader; omitted here because the README only sketches the
  // shape. `createHttpChunkSource` is shown to keep the import honest.
  const _http = createHttpChunkSource({
    baseUrl: 'https://cdn.example.com/customers',
    totalChunks: 0,
    host: { request: async () => ({ ok: true, status: 200 }) },
  });
  void _http;
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// README §14 — Synchronization + the five sync policies
// ---------------------------------------------------------------------------------------------

export function syncPolicies(
  gate: AccessGate,
  installer: SnapshotInstaller,
  transport: HostTransport,
): SyncCoordinator {
  const backend = new HostTransportBackend({
    transport, // HostTransport: the HOST owns HTTP + auth headers
    definitionVersion: 'v3',
    baseUrl: 'https://api.example.com',
  });

  const deps = { installer, backend };
  const resolveStrategy = makeStrategyResolver(deps, (identity: SyncIdentity): PolicyConfig => {
    // identity: { scopeIdentity, datasetKey, definitionVersion }
    // example: re-download each dataset from a full snapshot at most every 5 minutes
    void identity;
    return { kind: 'snapshot-ttl', ttlMs: 5 * 60_000 };
  });

  return new SyncCoordinator({ gate, resolveStrategy });
}

/** `makePolicy` returns a single strategy directly (README §14). */
export function singlePolicy(installer: SnapshotInstaller, transport: HostTransport): SyncStrategy {
  const backend = new HostTransportBackend({ transport, definitionVersion: 'v3' });
  return makePolicy({ kind: 'conditional-snapshot' }, { installer, backend });
}

// ---------------------------------------------------------------------------------------------
// README §16 — React & vanilla adapters (Mode B)
// ---------------------------------------------------------------------------------------------

export async function vanillaAdapter(hub: ScopedHub, activeRevision: DatasetRevision): Promise<void> {
  const source = createDataHubItemSource({
    hub,
    ref,
    pageSize: 50,
    match: 'prefix',
  });
  source.refresh(activeRevision); // pin the revision you page over (defaults to 0)
  const page = await source.first('ac');
  if (page.nextCursor !== null) await source.more(page.nextCursor);
}

export function reactAdapter(hub: ScopedHub, revision: DatasetRevision): React.ReactElement {
  const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref, revision });
  return React.createElement(ReactSelect, {
    items,
    searchable: true,
    onSearch,
    onLoadMore,
  });
}

// ---------------------------------------------------------------------------------------------
// README §17 — Framework status: Mode A per framework
// ---------------------------------------------------------------------------------------------

/** Vanilla (Mode A): `<enhanced-select>` fed a replacement array. */
export async function vanillaModeA(hub: ScopedHub, revision: DatasetRevision): Promise<void> {
  const element = createSelect({ items: [] });
  const page = await hub.readPage(ref, revision, { limit: 50 });
  const items: VanillaSelectItem[] = page.records.map((r) => ({
    value: r.optionKey,
    label: r.optionKey,
  }));
  void element;
  void items; // element.setItems(items) — replacement-only: pass ALL items
}

/** React (Mode A): plain `items` array; no adapter. */
export function reactModeA(items: ReactSelectItem[]): React.ReactElement {
  return React.createElement(ReactSelect, { items, searchable: true });
}

/** Vue 3 (Mode A): `<Select :items="items" searchable v-model="sel" />`. */
export function vueModeA(items: ReadonlyArray<{ value: string | number; label: string }>): unknown {
  return { component: VueSelect, items };
}

/** Svelte 5 (Mode A): `<Select items={items} />` with `$state`. */
export function svelteModeA(items: ReadonlyArray<{ value: string | number; label: string }>): unknown {
  return { component: SvelteSelect, items };
}

/** Solid (Mode A): `<Select items={items()} />` with `createSignal`. */
export function solidModeA(items: () => ReadonlyArray<{ value: string | number; label: string }>): unknown {
  return { component: SolidSelect, items };
}

/**
 * Angular (Mode A): `<smilodon-angular-select [items]="items" searchable />`.
 *
 * The Angular component is applied in an Angular template:
 *
 *   <smilodon-angular-select [items]="items" searchable></smilodon-angular-select>
 *
 * Items have the `SmilodonSelectItem` shape (`{ value, label, disabled?, group? }`).
 */
export interface AngularModeAItems {
  value: string | number;
  label: string;
  disabled?: boolean;
  group?: string;
}

export function angularModeA(items: AngularModeAItems[]): { tag: string; items: AngularModeAItems[] } {
  return { tag: 'smilodon-angular-select', items };
}

// ---------------------------------------------------------------------------------------------
// README §20 — Multi-tenant example
// ---------------------------------------------------------------------------------------------

export interface TenantSession {
  onLogin(tenant: string, epoch: number): Promise<number | null>;
  onLogout(): Promise<void>;
  onSwitchTenant(nextTenant: string, epoch: number): Promise<void>;
}

export function tenantSession(gate: AccessGate, hub: ScopedHub): TenantSession {
  const config = resolveConfig({});
  return {
    async onLogin(tenant: string, epoch: number) {
      gate.lock();
      gate.unlock(tenant, epoch); // strictly increasing epoch
      const tenantRef = { datasetKey: 'customers', scopeIdentity: tenant };
      const result = await bootstrap(tenantRef, { hub, config }); // cached/downloaded per tenant
      return result.revision;
    },
    async onLogout() {
      gate.revoke(); // every read now fails closed
    },
    async onSwitchTenant(nextTenant: string, epoch: number) {
      gate.lock(); // old tenant refs now mismatch
      gate.unlock(nextTenant, epoch);
      // any sparse provider/snapshot from the previous tenant must be discarded and re-opened.
    },
  };
}

// Keep a reference to the stored-record shape so unused-import linting stays clean across tools.
export type _StoredRecord = StoredRecord;
