/**
 * SM-201 React controlled-selection ownership fixture.
 *
 * Exercises `@smilodon/react`'s controlled `value` contract in a real browser.
 * Two harnesses are exposed on `window.__sm201`:
 *
 *  - `single(mode)` and `multi(mode)` mount a controlled `Select`. `mode` decides
 *    how the parent reacts to a user proposal:
 *      'accept'  – commits immediately (onChange -> setState)
 *      'reject'  – keeps the committed value (silent rejection)
 *      'defer'   – commits after `deferMs`, never before (deferred acceptance)
 *      'deferReject' – waits then keeps the committed value (deferred rejection)
 *
 *  - Probe helpers read independent sources of truth:
 *      `native()`      – Core's public `getSelectedValues()` (native getter)
 *      `rendered()`    – the rendered selected label text
 *      `onChangeLog`   – every consumer proposal the parent observed
 *      `sameElement()` – whether the enhanced-select host was ever remounted
 *      `activeTag()`   – the focused element tag inside the shadow root
 *
 * Bundled by `build-react-fixture.mjs` into a single IIFE (offline, esbuild).
 */
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Select, type SelectHandle } from '@smilodon/react';

type Mode = 'accept' | 'reject' | 'defer' | 'deferReject';
type Rec = { value: string; label: string };

const ITEMS: Rec[] = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'gamma', label: 'Gamma' },
  { value: 'delta', label: 'Delta' },
];

const PAGE_1: Rec[] = [
  { value: 'p1-1', label: 'P1 One' },
  { value: 'p1-2', label: 'P1 Two' },
];
const PAGE_2: Rec[] = [
  { value: 'p2-1', label: 'P2 One' },
  { value: 'p2-2', label: 'P2 Two' },
];

declare global {
  interface Window {
    __sm201: {
      single: (mode: Mode, initial?: string, deferMs?: number) => void;
      multi: (mode: Mode, initial?: string[], deferMs?: number) => void;
      hydrated: (mode: Mode, initial?: string[], fetchSelectedItems?: (values: string[]) => Promise<Rec[]>) => void;
      setDir: (dir: 'ltr' | 'rtl') => void;
      removeChip: (index: number) => void;
      probe: () => {
        native: string[];
        rendered: string[];
        onChangeLog: Array<string | string[]>;
        sameElement: boolean;
        activeTag: string | null;
        committedDisplay: string;
        dir: string;
        hostIsEnhanced: boolean;
      };
      setCommitted: (values: string | string[] | null) => void;
      clear: () => void;
      open: () => void;
      clickOption: (index: number) => void;
      /** Acknowledged pagination harness: mount page 1, then `paginate()` appends page 2. */
      paginated: (initial?: string[]) => void;
      paginate: () => void;
      loadedItemCount: () => number;
      /**
       * Deterministic deferred-commit barrier. `deferBarrier()` mounts a controlled
       * Select whose parent NEVER commits on its own: every proposal is held pending
       * until `releaseDeferred()` is called explicitly by the test. This replaces the
       * previous 40 ms wall-clock window with an explicit, test-controlled gate while
       * preserving a *genuine* asynchronous boundary (acceptance still crosses a real
       * timer/microtask; it is not made synchronous).
       */
      deferBarrier: (multiple: boolean, initial: string | string[], kind?: 'accept' | 'reject') => void;
      /**
       * Release the deferred proposal through a real async boundary and resolve once
       * the parent has actually committed (accept) or restored (reject). Returns the
       * kind that was released ('accept' | 'reject' | 'none').
       */
      releaseDeferred: () => Promise<'accept' | 'reject' | 'none'>;
      /** True when a proposal is pending on the barrier (captured, not yet released). */
      pendingDeferred: () => boolean;
      /** True when the deferred release has fully settled (commit applied / reject restored). */
      deferredSettled: () => boolean;
    };
  }
}

/**
 * Deferred commit barrier state. A proposal captured by the barriered parent is
 * stored here and applied only when the test explicitly releases it. The release
 * is scheduled through `queueMicrotask` + `setTimeout(0)` so the boundary stays
 * genuinely asynchronous (never synchronous), while being fully test-controlled.
 */
type DeferredProposal = { value: string | string[]; kind: 'accept' | 'reject' };
let deferredPending: DeferredProposal | null = null;
let deferredSettledFlag = true;
let deferredApply: ((p: DeferredProposal) => void) | null = null;

const onChangeLog: Array<string | string[]> = [];
const handleRef: { current: SelectHandle | null } = { current: null };
let hostElement: HTMLElement | null = null;
let setCommittedExternal: (values: string | string[] | null) => void = () => {};

type HydrateFn = (values: string[]) => Promise<Rec[]>;

function makeParent(
  multiple: boolean,
  mode: Mode,
  initialValues: string[],
  deferMs: number,
  serverHydrate?: HydrateFn,
  dir: 'ltr' | 'rtl' = 'ltr',
) {
  return function Parent() {
    const initial = multiple ? initialValues : initialValues[0] ?? '';
    const [value, setValue] = React.useState<string | string[]>(initial as string);
    setCommittedExternal = (values) => {
      if (values === null) setValue(multiple ? [] : '');
      else setValue(values as string | string[]);
    };
    React.useEffect(() => {
      hostElement = document.querySelector('enhanced-select');
    });
    const onChange = (v: string | string[]) => {
      onChangeLog.push(Array.isArray(v) ? [...v] : (v as string));
      if (mode === 'accept') {
        setValue(v as string | string[]);
      } else if (mode === 'defer') {
        setTimeout(() => setValue(v as string | string[]), deferMs);
      } else if (mode === 'deferReject') {
        setTimeout(() => {
          // Keep the committed value by re-asserting it (no state change).
          setValue((prev) => prev);
        }, deferMs);
      }
      // 'reject' => do nothing.
    };
    const config = serverHydrate
      ? { serverSide: { enabled: true, fetchSelectedItems: serverHydrate } }
      : undefined;
    return (
      <Select
        ref={handleRef as any}
        items={ITEMS}
        multiple={multiple}
        value={value as any}
        config={config as any}
        direction={dir}
        searchable
        onChange={onChange as any}
      />
    );
  };
}

// Acknowledged pagination harness: a controlled multiple Select whose source
// grows from PAGE_1 to PAGE_1+PAGE_2 via `appendPage()`. Used to prove accepted
// pages and selection survive a remote page append (acknowledged protocol).
let appendPage: () => void = () => {};
function makePaginatedParent(initialValues: string[]) {
  return function PaginatedParent() {
    const [value, setValue] = React.useState<string[]>(initialValues);
    const [source, setSource] = React.useState<Rec[]>(PAGE_1);
    appendPage = () => setSource(PAGE_1.concat(PAGE_2));
    setCommittedExternal = (values) => {
      setValue(values === null ? [] : (values as string[]));
    };
    React.useEffect(() => {
      hostElement = document.querySelector('enhanced-select');
    });
    const onChange = (v: string | string[]) => {
      onChangeLog.push(Array.isArray(v) ? [...v] : (v as string));
      setValue(Array.isArray(v) ? [...v] : [v as string]);
    };
    return (
      <Select
        ref={handleRef as any}
        items={source}
        multiple
        value={value as any}
        direction="ltr"
        searchable
        config={{ dataLoading: { protocol: 'acknowledged', searchMode: 'local' } } as any}
        onChange={onChange as any}
      />
    );
  };
}

// Deterministic deferred-commit barrier parent. It mounts a controlled Select and,
// on every proposal, records the proposal but DELIBERATELY does not commit. The
// commit is applied only when the test calls `releaseDeferred()`, which schedules
// the application through a real asynchronous boundary (setTimeout(0)) so timing
// is test-controlled but acceptance still crosses a genuine async hop.
function makeBarrieredParent(
  multiple: boolean,
  initialValues: string[],
  kind: 'accept' | 'reject',
) {
  return function BarrieredParent() {
    const initial = multiple ? initialValues : initialValues[0] ?? '';
    const [value, setValue] = React.useState<string | string[]>(initial as string);
    setCommittedExternal = (values) => {
      if (values === null) setValue(multiple ? [] : '');
      else setValue(values as string | string[]);
    };
    React.useEffect(() => {
      hostElement = document.querySelector('enhanced-select');
    });
    // Wire the release hook to THIS parent instance's state setters.
    deferredApply = (p) => {
      if (p.kind === 'accept') {
        setValue(p.value);
      } else {
        // 'reject': keep the committed value (no state change), but re-assert it so
        // reconciliation runs against the unchanged controlled value.
        setValue((prev) => (Array.isArray(prev) ? [...prev] : prev));
      }
    };
    const onChange = (v: string | string[]) => {
      const copy = Array.isArray(v) ? [...v] : (v as string);
      onChangeLog.push(copy);
      // Defer: capture the proposal, block commit until releaseDeferred().
      deferredPending = { value: copy, kind };
      deferredSettledFlag = false;
    };
    return (
      <Select
        ref={handleRef as any}
        items={ITEMS}
        multiple={multiple}
        value={value as any}
        direction="ltr"
        searchable
        onChange={onChange as any}
      />
    );
  };
}

let root: Root | null = null;
function mount(node: React.ReactElement) {
  onChangeLog.length = 0;
  hostElement = null;
  deferredPending = null;
  deferredSettledFlag = true;
  deferredApply = null;
  const host = document.getElementById('root')!;
  if (root) root.unmount();
  root = createRoot(host);
  root.render(node);
}

function options() {
  const el = document.querySelector('enhanced-select');
  if (!el?.shadowRoot) return [] as HTMLElement[];
  return Array.from(
    el.shadowRoot.querySelectorAll('select-option[data-index]'),
  ).sort(
    (a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')),
  ) as HTMLElement[];
}

function selectedValuesFromRendered(multiple: boolean): string[] {
  const el = document.querySelector('enhanced-select');
  const shadow = el?.shadowRoot as ShadowRoot | null;
  if (!shadow) return [];
  const labelToValue = new Map(ITEMS.map((it) => [it.label.toLowerCase(), it.value]));

  // Chip presentation (multiple select): the committed selection is rendered as
  // selection badges regardless of dropdown open state.
  const badges = Array.from(shadow.querySelectorAll('.selection-badge-label'))
    .map((node) => (node.textContent ?? '').trim().toLowerCase())
    .filter(Boolean);
  if (multiple || badges.length > 0) {
    return badges.map((label) => labelToValue.get(label) ?? label);
  }

  // Single select: the committed selection is mirrored into the combobox input.
  const input = shadow.querySelector<HTMLInputElement>('input[part="input"], input');
  const text = (input?.value ?? '').trim().toLowerCase();
  if (!text) return [];
  const value = labelToValue.get(text);
  return value ? [value] : [];
}

let currentMultiple = false;
let currentDir: 'ltr' | 'rtl' = 'ltr';
let currentHydrator: HydrateFn | undefined;
let currentMode: Mode = 'accept';
let currentInitial: string[] = [];

/**
 * Correction A — safe host-readiness predicate installed on `window` so browser
 * `waitForFunction` bodies never dereference a possibly-null host.
 *
 *   window.__sm201Ready(readNative, want)
 *
 * Returns false (never throws) when:
 *   1. the `enhanced-select` host does not yet exist,
 *   2. the required public API (`getSelectedValues`) is not yet available,
 *   3. the host is not yet ready to satisfy the required state,
 * and true only when the native selection equals `want` (JSON array). `want=null`
 * only requires a mounted host with the API present (existence + API readiness).
 *
 * Exceptions thrown by the public API itself are NOT swallowed: they propagate so
 * unexpected API faults surface as visible failures rather than silent pending.
 */
function __sm201Ready(readNative: boolean, want: string[] | null): boolean {
  const el = document.querySelector('enhanced-select') as any;
  if (!el) return false; // (1) host absent
  if (typeof el.getSelectedValues !== 'function') return false; // (2) API unavailable
  if (!readNative) return true; // existence + API ready only
  const got = el.getSelectedValues();
  if (want === null) return true; // host ready, no state requirement
  return JSON.stringify(got) === JSON.stringify(want); // (3) readiness contract
}
(window as any).__sm201Ready = __sm201Ready;

window.__sm201 = {
  single: (mode, initial = 'alpha', deferMs = 40) => {
    currentMultiple = false;
    currentDir = 'ltr';
    currentHydrator = undefined;
    currentMode = mode;
    currentInitial = [initial];
    mount(React.createElement(makeParent(false, mode, [initial], deferMs)));
  },
  multi: (mode, initial = ['alpha'], deferMs = 40) => {
    currentMultiple = true;
    currentDir = 'ltr';
    currentHydrator = undefined;
    currentMode = mode;
    currentInitial = initial;
    mount(React.createElement(makeParent(true, mode, initial, deferMs)));
  },
  hydrated: (mode, initial = ['alpha'], fetchSelectedItems) => {
    currentMultiple = true;
    currentMode = mode;
    currentInitial = initial;
    currentHydrator = fetchSelectedItems;
    mount(React.createElement(makeParent(true, mode, initial, 40, fetchSelectedItems, currentDir)));
  },
  setDir: (dir) => {
    currentDir = dir;
    mount(
      React.createElement(
        makeParent(currentMultiple, currentMode, currentInitial, 40, currentHydrator, currentDir),
      ),
    );
  },
  removeChip: (index) => {
    const el = document.querySelector('enhanced-select');
    const shadow = el?.shadowRoot;
    if (!shadow) throw new Error('no shadow');
    const buttons = Array.from(shadow.querySelectorAll('[part="chip-remove"]')) as HTMLElement[];
    const btn = buttons[index];
    if (!btn) throw new Error(`no chip-remove ${index}`);
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
  },
  setCommitted: (values) => setCommittedExternal(values),
  clear: () => handleRef.current?.clear(),
  open: () => {
    handleRef.current?.open();
  },
  clickOption: (index) => {
    const option = options()[index];
    if (!option) throw new Error(`no option ${index}`);
    option.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
  },
  paginated: (initial = ['p1-1']) => {
    currentMultiple = true;
    currentDir = 'ltr';
    currentHydrator = undefined;
    currentMode = 'accept';
    currentInitial = initial;
    mount(React.createElement(makePaginatedParent(initial)));
  },
  paginate: () => appendPage(),
  loadedItemCount: () => {
    const el = document.querySelector('enhanced-select') as any;
    return (el?.loadedItems?.length ?? 0) as number;
  },
  deferBarrier: (multiple, initial, kind = 'accept') => {
    currentMultiple = multiple;
    currentDir = 'ltr';
    currentHydrator = undefined;
    currentMode = kind;
    currentInitial = multiple ? (initial as string[]) : [initial as string];
    mount(React.createElement(makeBarrieredParent(multiple, currentInitial, kind)));
  },
  pendingDeferred: () => deferredPending !== null,
  deferredSettled: () => deferredSettledFlag,
  releaseDeferred: () =>
    new Promise<'accept' | 'reject' | 'none'>((resolveReady) => {
      const pending = deferredPending;
      const apply = deferredApply;
      if (!pending || !apply) {
        resolveReady('none');
        return;
      }
      deferredPending = null;
      // Real async boundary: release on a subsequent macrotask, never synchronously.
      setTimeout(() => {
        apply(pending);
        // Two rAFs let React commit + Core reconcile before we declare settled.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            deferredSettledFlag = true;
            resolveReady(pending.kind);
          });
        });
      }, 0);
    }),
  probe: () => {
    const el = document.querySelector('enhanced-select') as any;
    const shadow = el?.shadowRoot as ShadowRoot | null;
    const active = shadow?.activeElement as HTMLElement | null;
    const display =
      (shadow?.querySelector('.selection-badge, .selected-value, [part="value"]')?.textContent ?? '').trim();
    return {
      native: (el?.getSelectedValues?.() ?? []) as string[],
      rendered: selectedValuesFromRendered(currentMultiple),
      onChangeLog: onChangeLog.map((v) => (Array.isArray(v) ? [...v] : v)),
      sameElement: hostElement !== null ? el === hostElement : true,
      activeTag: active ? active.tagName.toLowerCase() : null,
      committedDisplay: display,
      dir: (el?.getAttribute('dir') ?? '') as string,
      hostIsEnhanced: Boolean(el && el.tagName.toLowerCase() === 'enhanced-select'),
    };
  },
};
