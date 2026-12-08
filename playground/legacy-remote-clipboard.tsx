import React, { StrictMode, useCallback, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Select, type SelectItem, type SelectHandle } from '@smilodon/react';

/**
 * SM-1.25.1-CLIPBOARD-01-R1 reproduction fixture.
 *
 * A minimal REAL React application using LEGACY remote search:
 *   - searchable single Select
 *   - Legacy onSearch callback (NO dataLoading protocol -> legacy contract)
 *   - React-managed items, replaced when new remote results arrive
 *   - deterministic asynchronous remote responses with explicit ordering control
 *   - loading state changes; optional empty-during-loading
 *   - controlled and uncontrolled selection variants
 *
 * ?match=label (default): server returns results whose label contains the query.
 * ?match=alias: server returns results that DO NOT contain the query substring in
 *   their label (fuzzy/token match) -> exercises Core's local re-filter in legacy
 *   remote mode.
 */

type RemoteRecord = { value: string; label: string; alias?: string };

const DATASET: RemoteRecord[] = [
  { value: 'apple', label: 'Apple', alias: 'apple fruit red' },
  { value: 'apricot', label: 'Apricot', alias: 'apricot stone orange' },
  { value: 'banana', label: 'Banana', alias: 'banana yellow' },
  { value: 'grape', label: 'Grape', alias: 'grape purple' },
  { value: 'gr-apple', label: 'Green Apple', alias: 'green apple' },
  { value: 'cherry', label: 'Cherry', alias: 'cherry red' },
  { value: 'mango', label: 'Mango', alias: 'mango tropical' },
];

const params = new URLSearchParams(window.location.search);
const MATCH_MODE = params.get('match') === 'alias' ? 'alias' : 'label';
const CONTROLLED = params.get('controlled') !== '0';
const EMPTY_WHILE_LOADING = params.get('emptyWhileLoading') === '1';
const LOCAL_MODE = params.get('local') === '1';
const GROUPED_MODE = params.get('grouped') === '1';
const LATENCY_MS = Number(params.get('latency') ?? '60');
const DELAY_SEQUENCE = (params.get('delays') ?? '')
  .split(',')
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isFinite(value) && value >= 0);

type LogEntry = { seq: number; type: string; [key: string]: unknown };
const log: LogEntry[] = [];
let logSeq = 0;
function record(type: string, details: Record<string, unknown> = {}) {
  log.push({ seq: ++logSeq, type, ...details });
}

let requestSeq = 0;
function serverSearch(query: string, latency: number): Promise<SelectItem[]> {
  const id = ++requestSeq;
  const q = query.toLowerCase().trim();
  const matches = q.length === 0
    ? []
    : DATASET.filter((r) => {
        const haystack = MATCH_MODE === 'alias'
          ? `${r.alias ?? ''} ${r.label}`
          : r.label;
        return haystack.toLowerCase().includes(q);
      });
  record('request', { id, query, latency, matchMode: MATCH_MODE });
  return new Promise((resolve) => {
    window.setTimeout(() => {
      const items: SelectItem[] = matches.map((r) => ({ value: r.value, label: r.label }));
      record('response', { id, query, values: items.map((i) => i.value) });
      resolve(items);
    }, latency);
  });
}

function toGroups(items: SelectItem[]): SelectItem[] {
  return items.map((i) => ({
    value: i.value,
    label: i.label,
    group: ['apple', 'apricot', 'gr-apple'].includes(String(i.value)) ? 'Pome' : 'Other',
  }));
}

const LOCAL_ITEMS: SelectItem[] = GROUPED_MODE ? toGroups(DATASET) : DATASET.map((r) => ({ value: r.value, label: r.label }));

const PRESELECT = params.get('preselect') ?? null;
// In legacy remote mode items start empty; a controlled `value` can only resolve
// its identity once a matching item is loaded. Seed the preselected record so the
// selected-option identity is available from mount.
const PRESELECT_ITEMS: SelectItem[] = PRESELECT
  ? (GROUPED_MODE ? toGroups(DATASET) : DATASET.map((r) => ({ value: r.value, label: r.label })))
      .filter((i) => String(i.value) === PRESELECT)
  : [];

function App() {
  // In local mode, items are the full dataset up front and onSearch only records.
  const [items, setItems] = useState<SelectItem[]>(LOCAL_MODE ? LOCAL_ITEMS : PRESELECT_ITEMS);
  const [loading, setLoading] = useState(false);
  const [value, setValue] = useState<string | null>(PRESELECT);
  const loadingCountRef = useRef(0);
  const handleRef = useRef<SelectHandle>(null);

  const onSearch = useCallback((query: string) => {
    record('onSearch', { query });
    if (LOCAL_MODE) return; // local search is handled inside the component
    loadingCountRef.current += 1;
    setLoading(true);
    if (EMPTY_WHILE_LOADING) setItems([]);
    const latency = DELAY_SEQUENCE.length > 0
      ? DELAY_SEQUENCE[(requestSeq) % DELAY_SEQUENCE.length] ?? LATENCY_MS
      : LATENCY_MS;
    void serverSearch(query, latency).then((remote) => {
      loadingCountRef.current -= 1;
      if (loadingCountRef.current <= 0) setLoading(false);
      const next = GROUPED_MODE ? toGroups(remote) : remote;
      record('setItems', { query, values: next.map((i) => i.value) });
      setItems(next);
    });
  }, []);

  return (
    <section aria-label="legacy remote search fixture">
      <output id="react-items">{JSON.stringify(items.map((i) => i.value))}</output>
      <output id="controlled-value">{value ?? 'null'}</output>
      <Select
        ref={handleRef}
        items={items}
        searchable
        placeholder="Search fruits"
        className="legacy-remote-select"
        {...(CONTROLLED ? { value: value ?? undefined } : { defaultValue: value ?? undefined })}
        loading={loading}
        onSearch={onSearch}
        onChange={(next) => {
          const v = Array.isArray(next) ? String(next[0] ?? '') : String(next ?? '');
          setValue(v || null);
          record('change', { value: v });
        }}
      />
    </section>
  );
}

const container = document.getElementById('legacy-remote-root');
if (!container) throw new Error('legacy-remote-root missing');
createRoot(container).render(<StrictMode><App /></StrictMode>);

function host(): HTMLElement | null {
  return document.querySelector('enhanced-select');
}

const api = {
  log: () => log.slice(),
  clearLog: () => { log.length = 0; },
  host,
  input: () => host()?.shadowRoot?.querySelector<HTMLInputElement>('[part="input"]') ?? null,
  coreLoadedValues: (): string[] => {
    const el = host() as any;
    return (el?.loadedItems ?? []).map((item: any) => String(item?.value ?? item));
  },
  renderedOptionValues: (): string[] => {
    const root = host()?.shadowRoot;
    if (!root) return [];
    return Array.from(root.querySelectorAll('[part="option"][data-value], [data-sm-selectable][data-value]'))
      .map((node) => (node as HTMLElement).getAttribute('data-value') ?? '');
  },
  selectedValues: (): Array<string | number> => (host() as any)?.getSelectedValues?.() ?? [],
  inputValue: (): string => host()?.shadowRoot?.querySelector<HTMLInputElement>('[part="input"]')?.value ?? '',
  open: (): boolean => Boolean((host() as any)?.isOpen ?? (host() as any)?._state?.isOpen),
};

(window as any).__smilodonLegacyRemote = api;
