/**
 * P03-S4 — Real React browser integration fixture (entry).
 *
 * Mounts the REAL `@smilodon/react` <Select> driven by the REAL
 * `@smilodon/data-hub-react` `useDataHubSelect` hook, over REAL IndexedDB and a REAL
 * persisted dataset installed through `@smilodon/data-hub`. The **legacy** data-loading
 * protocol (`config.dataLoading.protocol = 'legacy'`) is used — the binding's declared model.
 *
 * This module is bundled by `run.mjs` (esbuild, browser ESM) into a single hermetic file and
 * loaded by a blank host page. It exposes `window.__RB__`, an instrumentation API the Playwright
 * runner drives: mount/unmount, swap the controlled value, change the pinned revision, revoke the
 * scope, read option identities / selected values / request counters.
 *
 * Design notes:
 *  - The instrumented hub proxy and the request/event log live OUTSIDE React, so re-renders never
 *    produce a new `hub` identity (no render storm) and `hub` is created once per mount.
 *  - `onSearch` / `onLoadMore` wrappers are `useCallback`-stable and only forward to the hook.
 *  - Core's legacy `loadMore` event only fires when `infiniteScroll.enabled` is set; the fixture
 *    sets it so the runner can drive real pagination events.
 *  - A dataset "revision" change is applied by (1) installing a new snapshot into the same gated
 *    hub and (2) re-pinning the hook via the `revision` prop — the binding must drop cached pages.
 */
import React, { StrictMode, useCallback, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Select, type SelectHandle } from '@smilodon/react';
import {
  IdbStore,
  SnapshotInstaller,
  AccessGate,
  ScopedHub,
  type DatasetRef,
  type StoredRecord,
  type ScopedHub as ScopedHubType,
} from '@smilodon/data-hub';
import { useDataHubSelect } from '@smilodon/data-hub-react';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Instrumentation, stored OUTSIDE React.
// ---------------------------------------------------------------------------
interface EventLogEntry {
  type: string;
  [k: string]: unknown;
}
const inst = {
  requests: 0,
  revisionsSeen: new Set<number>(),
  events: [] as EventLogEntry[],
};
function resetInst() {
  inst.requests = 0;
  inst.revisionsSeen = new Set();
  inst.events = [];
}

/**
 * Wrap the real gated hub so the runner can observe how many `readPage` calls the binding issued
 * and against which revisions. The wrapper is created once per mount (never per render).
 */
function instrumentHub(hub: ScopedHubType): ScopedHubType {
  const wrappedReadPage: ScopedHubType['readPage'] = (ref, revision, opts) => {
    inst.requests += 1;
    inst.revisionsSeen.add(revision as number);
    return hub.readPage(ref, revision, opts);
  };
  // A plain delegating object is cheaper than a Proxy here and avoids identity games.
  const proxy = new Proxy(hub, {
    get(target, prop) {
      if (prop === 'readPage') return wrappedReadPage;
      const v = Reflect.get(target, prop);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  return proxy;
}

function makeRecords(n: number, keyPrefix = 'c', labelPrefix = 'Cust'): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ key: `${keyPrefix}${String(i).padStart(3, '0')}`, value: { label: `${labelPrefix} ${i}` } });
  }
  return out;
}

interface Graph {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHubType; // instrumented, used by the binding
}
let storeSeq = 0;
async function makeGraph(): Promise<Graph> {
  const store = new IdbStore({ databaseName: `rb-${Date.now()}-${storeSeq++}`, schemaVersion: 1 });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, gate, hub: instrumentHub(hub) };
}
async function install(g: Graph, ref: DatasetRef, records: StoredRecord[]): Promise<number> {
  const res = await g.installer.install(ref, [{ index: 0, records }]);
  return res.datasetRevision as number;
}

// ---------------------------------------------------------------------------
// Mount state.
// ---------------------------------------------------------------------------
const datasetRef: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

interface MountOpts {
  recordCount?: number;
  records?: StoredRecord[];
  pageSize?: number;
  multiple?: boolean;
  searchable?: boolean;
  initialValue?: string | number | Array<string | number>;
  autoLoad?: boolean;
  strict?: boolean;
}

interface Mounted {
  container: HTMLElement;
  root: Root;
  graph: Graph;
  handleRef: React.RefObject<SelectHandle | null>;
  controlledValue: string | number | Array<string | number> | undefined;
  revision: number;
  opts: MountOpts;
  strict: boolean;
  rerender: () => void;
}
let mounted: Mounted | null = null;

function SelectHost(props: {
  graph: Graph;
  handleRef: React.RefObject<SelectHandle | null>;
  value: string | number | Array<string | number> | undefined;
  revision: number;
  opts: MountOpts;
  onValueChange: (v: string | number | Array<string | number>) => void;
}) {
  const { graph, handleRef, value, revision, opts, onValueChange } = props;

  const { items, onSearch, onLoadMore, error } = useDataHubSelect({
    hub: graph.hub,
    ref: datasetRef,
    revision,
    pageSize: opts.pageSize ?? 10,
    // The legacy protocol never asks for initial data on mount (Core only emits `search` on
    // input); the binding's documented way to show data at first paint is `autoLoad` (default
    // true). Tests wanting the search-only model pass `autoLoad: false`.
    autoLoad: opts.autoLoad ?? true,
    onError: (e) => inst.events.push({ type: 'binding-error', message: String((e as Error)?.message ?? e) }),
  });

  const searchable = opts.searchable ?? true;
  void error; // surfaced via onError + event log

  const handleSearch = useCallback(
    (query: string) => {
      inst.events.push({ type: 'search', query });
      onSearch(query);
    },
    [onSearch],
  );
  const handleLoadMore = useCallback(
    (page: number) => {
      inst.events.push({ type: 'loadMore', page });
      onLoadMore(page);
    },
    [onLoadMore],
  );

  return (
    <Select
      ref={handleRef}
      items={items}
      value={value}
      multiple={opts.multiple ?? false}
      searchable={searchable}
      infiniteScroll
      pageSize={opts.pageSize ?? 10}
      config={{ dataLoading: { protocol: 'legacy' } }}
      onChange={(v) => {
        inst.events.push({ type: 'change', value: v });
        onValueChange(v);
      }}
      onSearch={handleSearch}
      onLoadMore={handleLoadMore}
    />
  );
}

function notMounted(): never {
  throw new Error('RB fixture: no mounted Select');
}

async function initRoot(opts: MountOpts, graph: Graph, revision: number): Promise<Mounted> {
  const rootEl = document.getElementById('app')!;
  rootEl.innerHTML = '';
  const container = document.createElement('div');
  rootEl.appendChild(container);
  const m: Mounted = {
    container,
    root: createRoot(container),
    graph,
    handleRef: createRef<SelectHandle>(),
    controlledValue: opts.initialValue,
    revision,
    opts,
    strict: !!opts.strict,
    rerender: () => undefined,
  };
  m.rerender = () => {
    const node = (
      <SelectHost
        graph={graph}
        handleRef={m.handleRef}
        value={m.controlledValue}
        revision={m.revision}
        opts={m.opts}
        onValueChange={(v) => {
          m.controlledValue = v;
          m.rerender();
        }}
      />
    );
    m.root.render(m.strict ? <StrictMode>{node}</StrictMode> : node);
  };
  return m;
}

/** Mount a fresh graph + dataset and render the Select. Resets instrumentation. */
async function mount(opts: MountOpts = {}): Promise<boolean> {
  if (mounted) await unmount();
  resetInst();
  const graph = await makeGraph();
  graph.gate.unlock(datasetRef.scopeIdentity, 1);
  const records = opts.records ?? makeRecords(opts.recordCount ?? 35);
  const revision = await install(graph, datasetRef, records);
  const m = await initRoot(opts, graph, revision);
  mounted = m;
  m.rerender();
  await sleep(120); // let the autoLoad first page settle
  return true;
}

function resetRequests() {
  inst.requests = 0;
  inst.revisionsSeen = new Set();
}

async function unmount(): Promise<void> {
  if (mounted) {
    mounted.root.unmount();
    mounted.container.innerHTML = '';
    mounted = null;
  }
  await sleep(20);
}

function setValue(v: string | number | Array<string | number>) {
  if (!mounted) notMounted();
  mounted!.controlledValue = v;
  mounted!.rerender();
}

/** Re-render with brand-new (but semantically equivalent) props — regression for prop churn. */
async function rerenderEquivalent(): Promise<{ readsBefore: number; readsAfter: number }> {
  if (!mounted) notMounted();
  const readsBefore = inst.requests;
  mounted!.rerender();
  mounted!.rerender();
  await sleep(60);
  return { readsBefore, readsAfter: inst.requests };
}

function setStrict(strict: boolean) {
  if (!mounted) notMounted();
  mounted!.strict = strict;
  mounted!.rerender();
}

/** Install a new snapshot (disjoint `new-*` key space) into the same hub and re-pin the hook. */
async function installNewRevision(): Promise<{ revision: number }> {
  if (!mounted) notMounted();
  const revision = await install(mounted!.graph, datasetRef, makeRecords(12, 'new-', 'New'));
  mounted!.revision = revision;
  mounted!.rerender();
  return { revision };
}

function revoke() {
  if (!mounted) notMounted();
  mounted!.graph.gate.revoke();
}
function rearm() {
  if (!mounted) notMounted();
  mounted!.graph.gate.rearm();
}

// ---------------------------------------------------------------------------
// DOM introspection (shadow-DOM piercing).
// ---------------------------------------------------------------------------
function hostOf(slot?: 'a' | 'b'): HTMLElement | null {
  const scope = slot && dual ? dual.container : (mounted?.container ?? document.getElementById('app'));
  return (scope?.querySelector('enhanced-select') as HTMLElement | null) ?? null;
}
function shadowOf(el: HTMLElement | null): ShadowRoot | null {
  return (el?.shadowRoot as ShadowRoot | null) ?? null;
}
function optionValues(slot?: 'a' | 'b'): string[] {
  const root = shadowOf(hostOf(slot));
  if (!root) return [];
  return Array.from(root.querySelectorAll('select-option')).map((o) => o.getAttribute('data-value') ?? '');
}
function optionLabels(slot?: 'a' | 'b'): string[] {
  const root = shadowOf(hostOf(slot));
  if (!root) return [];
  return Array.from(root.querySelectorAll('select-option')).map((o) => o.textContent?.trim() ?? '');
}
function selectedValues(): Array<string | number> {
  try {
    return mounted?.handleRef.current?.getSelectedValues() ?? [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Dual-select mode (RB-08): two independent bindings over one shared gated hub.
// ---------------------------------------------------------------------------
interface Dual {
  container: HTMLElement;
  root: Root;
  handleA: React.RefObject<SelectHandle | null>;
  handleB: React.RefObject<SelectHandle | null>;
}
let dual: Dual | null = null;

function DualChild(props: { graph: Graph; revision: number; handleRef: React.RefObject<SelectHandle | null> }) {
  const { graph, revision, handleRef } = props;
  const { items, onSearch, onLoadMore } = useDataHubSelect({
    hub: graph.hub,
    ref: datasetRef,
    revision,
    pageSize: 10,
    autoLoad: true,
  });
  const handleSearch = useCallback((q: string) => onSearch(q), [onSearch]);
  const handleLoadMore = useCallback((p: number) => onLoadMore(p), [onLoadMore]);
  return (
    <Select
      ref={handleRef}
      items={items}
      multiple
      searchable
      infiniteScroll
      config={{ dataLoading: { protocol: 'legacy' } }}
      onSearch={handleSearch}
      onLoadMore={handleLoadMore}
    />
  );
}

function DualApp(props: { graph: Graph; revision: number; handleA: React.RefObject<SelectHandle | null>; handleB: React.RefObject<SelectHandle | null> }) {
  const { graph, revision, handleA, handleB } = props;
  return (
    <div>
      <div id="dual-a" data-slot="a">
        <DualChild graph={graph} revision={revision} handleRef={handleA} />
      </div>
      <div id="dual-b" data-slot="b">
        <DualChild graph={graph} revision={revision} handleRef={handleB} />
      </div>
    </div>
  );
}

async function mountDual(opts: { recordCount?: number } = {}): Promise<boolean> {
  if (mounted) await unmount();
  if (dual) {
    dual.root.unmount();
    dual.container.innerHTML = '';
    dual = null;
  }
  resetInst();
  const graph = await makeGraph();
  graph.gate.unlock(datasetRef.scopeIdentity, 1);
  const revision = await install(graph, datasetRef, makeRecords(opts.recordCount ?? 20));
  const rootEl = document.getElementById('app')!;
  rootEl.innerHTML = '';
  const container = document.createElement('div');
  rootEl.appendChild(container);
  const handleA = createRef<SelectHandle>();
  const handleB = createRef<SelectHandle>();
  const root = createRoot(container);
  dual = { container, root, handleA, handleB };
  root.render(<DualApp graph={graph} revision={revision} handleA={handleA} handleB={handleB} />);
  await sleep(180);
  return true;
}

function dualSelected(slot: 'a' | 'b'): Array<string | number> {
  const h = slot === 'a' ? dual?.handleA : dual?.handleB;
  try {
    return (h?.current?.getSelectedValues() as Array<string | number>) ?? [];
  } catch {
    return [];
  }
}

async function unmountDual(): Promise<void> {
  if (dual) {
    dual.root.unmount();
    dual.container.innerHTML = '';
    dual = null;
  }
  await sleep(20);
}

// ---------------------------------------------------------------------------
// Public fixture API.
// ---------------------------------------------------------------------------
const RB: Record<string, unknown> = {
  mount,
  unmount,
  mountDual,
  unmountDual,
  dualSelected,
  dualOptionValues: (slot: 'a' | 'b') => optionValues(slot),
  installNewRevision,
  setValue,
  rerenderEquivalent,
  revoke,
  rearm,
  setStrict,
  optionValues,
  optionLabels,
  selectedValues,
  inst: () => ({ requests: inst.requests, revisions: Array.from(inst.revisionsSeen) }),
  resetRequests,
  events: () => inst.events.map((e) => ({ ...e })),
  clearEvents: () => {
    inst.events = [];
  },
  hasBindingError: () => inst.events.some((e) => e.type === 'binding-error'),
  isMounted: () => mounted !== null,
  ready: true,
};
(window as unknown as { __RB__: Record<string, unknown> }).__RB__ = RB;

// Do NOT auto-mount: the runner calls mount() explicitly per scenario so instrumentation
// starts from a clean baseline.
