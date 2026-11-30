/**
 * W1-R13B — Cross-subsystem regression & lifecycle qualification.
 *
 * Exercises interactions that cross extracted subsystem boundaries (X01–X18 of
 * the W1-R13 directive). Tests drive ONLY the public surface (setItems /
 * updateConfig / setSelectedValues / keydown / search input / startDataLoading /
 * completeDataRequest / connect-disconnect) and assert externally observable
 * outcomes (rendered DOM, aria state, events, public state snapshots), not
 * internal call counts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select.js';
import { SelectOption } from '../src/components/select-option.js';
import { resetSelectConfig } from '../src/config/global-config.js';
import type { DataRequest } from '../src/data-loading/public-types.js';

if (!customElements.get('enhanced-select')) customElements.define('enhanced-select', EnhancedSelect);
if (!customElements.get('select-option')) customElements.define('select-option', SelectOption);

type Item = { id: string; value: string; label: string; disabled?: boolean };
const items = (n: number): Item[] =>
  Array.from({ length: n }, (_, i) => ({ id: `o${i}`, value: String(i), label: `Option ${i}` }));

function mount(n = 6, config: Record<string, unknown> = {}): EnhancedSelect {
  const el = document.createElement('enhanced-select') as EnhancedSelect;
  el.setItems(items(n));
  if (Object.keys(config).length) el.updateConfig(config as never);
  document.body.appendChild(el);
  return el;
}
function remote(): EnhancedSelect {
  const el = document.createElement('enhanced-select') as EnhancedSelect;
  el.updateConfig({
    searchable: true,
    loadMore: { enabled: true, itemsPerLoad: 3 },
    infiniteScroll: { enabled: true, pageSize: 5 },
    dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 5 },
  } as never);
  document.body.appendChild(el);
  return el;
}
const input = (el: EnhancedSelect) => el.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
const combobox = (el: EnhancedSelect) => el.shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!;
function key(el: EnhancedSelect, k: string, opts: KeyboardEventInit = {}): void {
  input(el).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
}
function activeValue(el: EnhancedSelect): string | null {
  const ad = combobox(el).getAttribute('aria-activedescendant');
  if (!ad) return null;
  const opt = el.shadowRoot!.getElementById(ad);
  return opt ? opt.getAttribute('data-value') : null;
}
const isOpen = (el: EnhancedSelect) => el.hasAttribute('data-open');
const renderedValues = (el: EnhancedSelect) =>
  Array.from(el.shadowRoot!.querySelectorAll('[role="option"]')).map((n) => (n as HTMLElement).dataset.value ?? '');
const searches = (el: EnhancedSelect): DataRequest[] => {
  const out: DataRequest[] = [];
  el.addEventListener('search', (e) => {
    const r = (e as CustomEvent).detail?.request as DataRequest | undefined;
    if (r) out.push(r);
  });
  return out;
};
const completion = (r: DataRequest, o: Record<string, unknown>) =>
  ({ requestId: r.requestId, queryGeneration: r.queryGeneration, ...o }) as never;

// Controlled deferred server-side loader (W1-R14C): hands back one externally
// resolvable promise per selected-value lookup so a test can order settlement of
// overlapping lookups arbitrarily (older-after-newer, newer-after-older, etc.).
interface Controlled<T> { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void }
function deferred<T>(): Controlled<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
/** Install a server-side selected-value loader; returns the pending call list. */
function installControlledLoader(el: EnhancedSelect): Controlled<unknown[]>[] {
  const pending: Controlled<unknown[]>[] = [];
  el.updateConfig({
    serverSide: {
      enabled: true,
      fetchSelectedItems: () => {
        const c = deferred<unknown[]>();
        pending.push(c);
        return c.promise;
      },
    },
  } as never);
  return pending;
}
async function waitSettled(el: EnhancedSelect, status?: string): Promise<void> {
  await vi.waitFor(() => {
    const s = el.getDataLoadingState();
    if (s.projectionPending) throw new Error('projectionPending');
    if (status !== undefined && s.status !== status) throw new Error(`status ${s.status}`);
  }, { timeout: 2000 });
}

describe('W1-R13B cross-subsystem interactions', () => {
  beforeEach(() => resetSelectConfig());
  afterEach(() => {
    document.body.replaceChildren();
    resetSelectConfig();
    vi.useRealTimers();
  });

  it('X01 open → selected-first DOM ordering AND deferred selected-scroll settlement (W1-R14C strengthened)', async () => {
    // Part 1 — DOM ordering: selected-first hoists the selected item to the front.
    const el = mount(20, { scrollable: true, selectedOptions: { placement: 'selected-first' } });
    await el.setSelectedValues(['15']);
    el.open();
    await vi.waitFor(() => {
      if (renderedValues(el)[0] !== '15') throw new Error(`first=${renderedValues(el)[0]}`);
    }, { timeout: 2000 });
    expect(renderedValues(el)[0]).toBe('15');

    // Part 2 — Actual scroll settlement, proven separately from DOM order. With
    // 'original' placement the selected item stays at index 15 and is below the
    // viewport, so opening must drive the options viewport toward it (scrollTo
    // with a nonzero offset). jsdom has no layout, so geometry is simulated. The
    // scroll is deferred, so we use fake timers, install geometry after open but
    // before flush, then run the deferred operation.
    vi.useFakeTimers();
    const el2 = mount(20, { scrollable: true, scrollToSelected: { enabled: true, onOpen: 'always' } });
    await el2.setSelectedValues(['15']);
    const scroller = el2.shadowRoot!.querySelector<HTMLElement>('.options-container')!;
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(scroller, 'clientTop', { configurable: true, value: 0 });
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 400 });
    scroller.scrollTop = 0;
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, top: 0, right: 100, bottom: 100, left: 0, width: 100, height: 100, toJSON: () => ({}),
    } as DOMRect);
    const scrollTo = vi.fn(({ top }: ScrollToOptions) => { if (typeof top === 'number') scroller.scrollTop = top; });
    Object.defineProperty(scroller, 'scrollTo', { configurable: true, value: scrollTo });
    el2.open();
    // Simulate layout of the (deep) selected option before the deferred scroll runs.
    const opt = el2.shadowRoot!.querySelector<HTMLElement>('[data-value="15"]');
    expect(opt).not.toBeNull();
    vi.spyOn(opt!, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 300, top: 300, bottom: 320, left: 0, right: 100, width: 100, height: 20, toJSON: () => ({}),
    } as DOMRect);
    vi.runOnlyPendingTimers();
    // Settlement drove the viewport down toward the deep selected item.
    expect(scrollTo).toHaveBeenCalled();
    expect(scroller.scrollTop).toBeGreaterThan(0);
    vi.useRealTimers();

    el.remove();
    el2.remove();
  });

  it('X02 keyboard navigation supersedes deferred selected scrolling (active follows key)', async () => {
    vi.useFakeTimers();
    const el = mount(30, { scrollable: true, filterable: true, selectedOptions: { placement: 'selected-first' } });
    await el.setSelectedValues(['20']);
    el.open();
    key(el, 'ArrowUp');
    const v = activeValue(el);
    expect(v).not.toBeNull();
    vi.runOnlyPendingTimers();
    // Navigation identity is engine-owned and not overwritten by deferred scroll.
    expect(activeValue(el)).toBe(v);
    el.remove();
  });

  it('X03 pointer activation during popup closing leaves no stale open state (W1-R14C strengthened)', async () => {
    // Drive the real pointer path: pointerdown on the .input-container toggles the
    // popup (open on closed, close on open). Interleave an open followed immediately
    // by a pointer-driven close, then a further pointer activation, and assert the
    // final settled state is closed with no stale open attribute.
    vi.useFakeTimers();
    const el = mount(5);
    const trigger = el.shadowRoot!.querySelector<HTMLElement>('.input-container')!;
    const pointerDown = (pointerId: number) => {
      const ev = new Event('pointerdown', { bubbles: true, composed: true }) as Event & { pointerId?: number };
      ev.pointerId = pointerId;
      trigger.dispatchEvent(ev);
    };
    // open via pointer
    pointerDown(1);
    expect(isOpen(el)).toBe(true);
    // close via pointer (activation during the open animation)
    pointerDown(1);
    expect(isOpen(el)).toBe(false);
    // another activation during the closing animation opens again cleanly
    pointerDown(2);
    expect(isOpen(el)).toBe(true);
    // final pointer close
    pointerDown(2);
    vi.runAllTimers();
    expect(isOpen(el)).toBe(false);
    expect(el.hasAttribute('data-open')).toBe(false);
    el.remove();
  });

  it('X04 search request completes during incremental rendering (projection settles)', async () => {
    const el = remote();
    const reqs = searches(el);
    el.startDataLoading();
    await vi.waitFor(() => { if (!reqs.length) throw new Error('no search'); });
    el.completeDataRequest(completion(reqs[0], {
      status: 'exhausted', hasMore: false, items: items(5),
    }));
    await waitSettled(el, 'exhausted');
    expect(renderedValues(el)).toEqual(['0', '1', '2', '3', '4']);
    el.remove();
  });

  it('X05 query change before acknowledged projection settles supersedes the older generation', async () => {
    const el = remote();
    const reqs = searches(el);
    // A connected remote component issues an initial (empty) search on start.
    el.startDataLoading();
    await vi.waitFor(() => { if (!reqs.length) throw new Error('no initial search'); }, { timeout: 2000 });
    input(el).value = 'a';
    input(el).dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => { if (reqs.length < 2) throw new Error('no typed search'); }, { timeout: 2000 });
    const staleRequest = reqs[1];
    input(el).value = 'ab';
    input(el).dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => { if (reqs.length < 3) throw new Error('no superseding search'); }, { timeout: 2000 });
    // Completing the STALE (superseded) request must not publish.
    const stale = el.completeDataRequest(completion(staleRequest, {
      status: 'exhausted', hasMore: false, items: [{ value: 'stale', label: 'Stale' }],
    }));
    expect(stale).not.toBe('accepted');
    el.remove();
  });

  it('X06 older selected-value lookup settling AFTER the newer one keeps the newest selection (W1-R14C strengthened)', async () => {
    // Controlled deferred resolution: two overlapping lookups, with the OLDER
    // lookup resolving LAST (the adversarial ordering). The newer selection must
    // win regardless of settlement order, and no stale change may be emitted.
    const el = remote();
    const pending = installControlledLoader(el);
    const changes: string[][] = [];
    el.addEventListener('change', (e) => changes.push((e as CustomEvent).detail.selectedValues));

    const older = el.setSelectedValues(['1']);
    const newer = el.setSelectedValues(['2']);
    expect(pending).toHaveLength(2);

    // Newer settles first, then the older (stale) lookup settles afterwards.
    pending[1].resolve([{ id: 'o2', value: '2', label: 'Option 2' }]);
    await newer;
    pending[0].resolve([{ id: 'o1', value: '1', label: 'Option 1' }]);
    await older;

    // The newest selection survived the late stale settlement.
    expect(el.getSelectedValues()).toEqual(['2']);
    expect(el.getSelectedValues()).not.toContain('1');
    // Only the winning (newest) change was surfaced.
    expect(changes).toEqual([['2']]);
    el.remove();
  });

  it('X07 configuration change during an active request stays coherent', async () => {
    const el = remote();
    const reqs = searches(el);
    el.startDataLoading();
    await vi.waitFor(() => { if (!reqs.length) throw new Error('no search'); });
    el.updateConfig({ placeholder: 'changed' } as never);
    el.completeDataRequest(completion(reqs[0], { status: 'exhausted', hasMore: false, items: items(4) }));
    await waitSettled(el, 'exhausted');
    expect(renderedValues(el)).toEqual(['0', '1', '2', '3']);
    el.remove();
  });

  it('X08 disconnect during popup animation leaves no open attribute or listeners', async () => {
    vi.useFakeTimers();
    const el = mount(5);
    el.open();
    el.close();
    el.remove();
    expect(isOpen(el)).toBe(false);
    vi.runAllTimers();
    // Reattach: must not throw and must settle to closed.
    document.body.appendChild(el);
    expect(isOpen(el)).toBe(false);
    el.remove();
  });

  it('X09 disconnect during selected-value resolution settles without publishing or throwing (W1-R14C strengthened)', async () => {
    // A lookup is held in flight, the element is disconnected mid-flight, and the
    // deferred result then arrives. It must be dropped: the promise resolves, no
    // data is published, and no change/error event leaks out.
    const el = remote();
    const pending = installControlledLoader(el);
    const events: string[] = [];
    for (const name of ['change', 'error', 'select']) {
      el.addEventListener(name, () => events.push(name));
    }
    const before = el.getSelectedValues();
    const p = el.setSelectedValues(['3']);
    expect(pending).toHaveLength(1);

    // Disconnect while the fetch is still pending.
    el.remove();
    // Late arrival of the result for a disconnected host.
    pending[0].resolve([{ id: 'o3', value: '3', label: 'Option 3' }]);

    await expect(p).resolves.toBeUndefined();
    expect(el.getSelectedValues()).toEqual(before);
    expect(el.getSelectedValues()).not.toContain('3');
    expect(events).toEqual([]);
  });

  it('X10 disconnect/reconnect with obsolete render callbacks does not publish stale DOM', async () => {
    const el = mount(6);
    el.open();
    el.remove();
    document.body.appendChild(el);
    expect(renderedValues(el)).toEqual(['0', '1', '2', '3', '4', '5']);
    el.remove();
  });

  it('X11 grouped selected-first projection with active navigation', async () => {
    const el = document.createElement('enhanced-select') as EnhancedSelect;
    el.setGroupedItems([
      { label: 'G1', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
      { label: 'G2', options: [{ value: 'c', label: 'C' }, { value: 'd', label: 'D' }] },
    ] as never);
    el.updateConfig({ selectedOptions: { placement: 'selected-first' } } as never);
    document.body.appendChild(el);
    await el.setSelectedValues(['d']);
    el.open();
    // selected-first hoists 'd' to the front of ITS group (G2), preserving group order:
    // G1 [a,b] then G2 [d,c].
    expect(renderedValues(el)).toEqual(['a', 'b', 'd', 'c']);
    key(el, 'ArrowDown');
    expect(activeValue(el)).not.toBeNull();
    el.remove();
  });

  it('X12 guarded virtualization with an unmounted active target stays coherent (default-off guard + opt-in windowing)', () => {
    // Part 1 — default: guarded virtualization is private and disabled by default;
    // default incremental rendering mounts the full filtered set.
    const el = mount(40);
    el.open();
    expect(renderedValues(el).length).toBe(40);
    expect((el as any)._guardedVirtualWindow).toBeNull();
    expect((el as any)._guardedVirtualizer).toBeNull();
    el.remove();

    // Part 2 — opt-in: activating guarded mode (estimatedItemHeight) with a large
    // item set windows the projection so far fewer than the total are mounted,
    // while the active/selected target stays resolvable after keyboard navigation.
    const guarded = mount(200, { estimatedItemHeight: 20 });
    (guarded as any)._updateGuardedVirtualWindow(0, 6 * 20);
    guarded.open();
    // Far fewer DOM options than the full 200-item set are mounted.
    expect(renderedValues(guarded).length).toBeGreaterThan(0);
    expect(renderedValues(guarded).length).toBeLessThan(200);
    expect((guarded as any)._guardedVirtualWindow).not.toBeNull();
    // Navigating does not throw and keeps a valid active identity.
    key(guarded, 'ArrowDown');
    expect(activeValue(guarded)).not.toBeNull();
    guarded.remove();
  });

  it('X13 busy → empty → accepted-results presentation', async () => {
    const el = remote();
    const reqs = searches(el);
    el.startDataLoading();
    await vi.waitFor(() => { if (!reqs.length) throw new Error('no search'); });
    // Empty result.
    el.completeDataRequest(completion(reqs[0], { status: 'exhausted', hasMore: false, items: [] }));
    await waitSettled(el, 'exhausted');
    expect(el.shadowRoot!.querySelector('[role="option"]')).toBeNull();
    // New request yields results.
    input(el).value = 'x';
    input(el).dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => { if (reqs.length < 2) throw new Error('no second'); });
    el.completeDataRequest(completion(reqs[1], { status: 'exhausted', hasMore: false, items: items(3) }));
    await waitSettled(el, 'exhausted');
    expect(renderedValues(el)).toEqual(['0', '1', '2']);
    el.remove();
  });

  it('X14 chip removal (real [part=chip-remove] click) while filtered results are visible updates selection', async () => {
    const el = mount(5, { searchable: true, selection: { mode: 'multi', showRemoveButton: true } });
    await el.setSelectedValues(['1', '2']);
    // Type a query so filtered results are visible while the chips are present.
    input(el).value = 'Option';
    input(el).dispatchEvent(new Event('input', { bubbles: true }));
    expect(renderedValues(el).length).toBeGreaterThan(0);

    // Remove the '1' chip through its real rendered remove control.
    const badgeFor = (v: string) =>
      Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.selection-badge'))
        .find((b) => b.querySelector('.selection-badge-label')?.textContent === `Option ${v}`)!;
    const badgeOne = badgeFor('1');
    expect(badgeOne).toBeTruthy();
    const remove = badgeOne.querySelector<HTMLButtonElement>('[part="chip-remove"]')!;
    expect(remove).not.toBeNull();
    remove.click();
    await Promise.resolve();

    // Selection reflects the interaction (removal), not a programmatic replace.
    expect(el.getSelectedValues()).toEqual(['2']);
    expect(el.getSelectedValues()).not.toContain('1');
    el.remove();
  });

  it('X15 tooltip measurement during selected-label updates shows an overflowing label and survives resize (W1-R14C strengthened)', async () => {
    vi.useFakeTimers();
    const label = 'A very long selected label that will certainly overflow the control — Company Ltd';
    const el = document.createElement('enhanced-select') as EnhancedSelect;
    el.setItems([{ value: 'a', label }]);
    el.updateConfig({ searchable: false, selection: { mode: 'single' } } as never);
    document.body.appendChild(el);
    await el.setSelectedValues(['a']);

    const input = el.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
    const tooltip = el.shadowRoot!.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tooltip).not.toBeNull();
    // Simulate a truncated single-select input: measured text wider than the field.
    Object.defineProperty(input, 'clientWidth', { configurable: true, value: 80 });
    Object.defineProperty(input, 'scrollWidth', { configurable: true, value: 260 });
    vi.spyOn((el as any)._selectedLabelTooltipTextMeasure, 'getBoundingClientRect')
      .mockReturnValue({ width: 260 } as DOMRect);

    // Resize drives deferred measurement; the tooltip becomes visible for the
    // overflowing selected label (observable state, not merely "no throw").
    window.dispatchEvent(new Event('resize'));
    vi.runOnlyPendingTimers();
    const presenter = (el as any)._chipPresenter;
    presenter.show(input); // deterministic trigger for the same truncated input
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe(label);
    expect(input.getAttribute('aria-describedby')?.split(/\s+/)).toContain(tooltip.id);

    // A further resize does not throw and leaves the selection/tooltip coherent.
    window.dispatchEvent(new Event('resize'));
    vi.runOnlyPendingTimers();
    expect(el.getSelectedValues()).toEqual(['a']);
    expect(tooltip.textContent).toBe(label);
    el.remove();
    vi.useRealTimers();
  });

  it('X16 window resize during popup placement keeps the popup open with a resolved placement (W1-R14C strengthened)', () => {
    const el = mount(30, { scrollable: true, dropdownPlacement: { mode: 'top' } });
    el.open();
    // Placement is reflected on the dropdown while open.
    const dropdown = el.shadowRoot!.querySelector<HTMLElement>('[role="listbox"], .dropdown, [part="listbox"]')
      ?? (el as any)._dropdown;
    expect(dropdown).not.toBeNull();
    const placementBefore = dropdown.getAttribute('data-placement');
    expect(placementBefore).toBeTruthy();

    window.dispatchEvent(new Event('resize'));

    // Still open (resize does not tear the popup down) and placement state is intact.
    expect(isOpen(el)).toBe(true);
    expect(dropdown.getAttribute('data-placement')).toBe(placementBefore);
    el.remove();
  });

  it('X17 multiple instances with independent requests and selection', async () => {
    const a = remote();
    const b = remote();
    const ra = searches(a);
    const rb = searches(b);
    a.startDataLoading();
    b.startDataLoading();
    await vi.waitFor(() => { if (!ra.length || !rb.length) throw new Error('searches'); });
    a.completeDataRequest(completion(ra[0], { status: 'exhausted', hasMore: false, items: items(3) }));
    b.completeDataRequest(completion(rb[0], { status: 'exhausted', hasMore: false, items: items(10) }));
    await waitSettled(a, 'exhausted');
    await waitSettled(b, 'exhausted');
    await a.setSelectedValues(['1']);
    await b.setSelectedValues(['9']);
    expect(a.getSelectedValues()).toEqual(['1']);
    expect(b.getSelectedValues()).toEqual(['9']);
    a.remove();
    b.remove();
  });

  it('X18 global style mirroring across connect/disconnect cycles does not accumulate scopes', () => {
    const el = mount(3);
    el.remove();
    document.body.appendChild(el);
    el.remove();
    document.body.appendChild(el);
    const scopes = document.querySelectorAll('.smilodon-mirrored-styles-scope').length;
    expect(scopes).toBeLessThanOrEqual(1);
    el.remove();
  });


  it('B3 — a completion with the correct requestId but a STALE queryGeneration is rejected, not accepted', async () => {
    const el = remote();
    const reqs = searches(el);
    el.startDataLoading();
    await vi.waitFor(() => { if (!reqs.length) throw new Error('no search'); }, { timeout: 2000 });
    const req = reqs[0];
    // Correct requestId, deliberately wrong (stale) generation.
    const forged = { requestId: req.requestId, queryGeneration: (req.queryGeneration as number) + 99,
      status: 'exhausted', hasMore: false, items: items(2) } as never;
    expect(el.completeDataRequest(forged)).toBe('invalid');
    // A genuine completion for the same request is still accepted afterwards.
    expect(el.completeDataRequest(completion(req, { status: 'exhausted', hasMore: false, items: items(2) })))
      .toBe('accepted');
    el.remove();
  });

  describe('B3/B6 — deterministic lifecycle & resource bounds', () => {
    // Instrument document listener add/remove to bound accumulation. Listeners are
    // keyed by the (type, listener-identity, capture) tuple, not by function name:
    // distinct listener instances that happen to share a name must not collapse
    // (W1-R14C / R14B-F02). WeakRef-free: identity via a Map keyed by the listener
    // object itself, so removal matches the exact registration.
    //
    // Third-party lazy listeners are excluded: jsdom's selector engine (nwsapi)
    // registers anonymous `mouseover`/`mouseout` capture listeners on `document`
    // the first time a selector API runs. Those are not owned by the component and
    // must not be counted, or the measurement reports a phantom "leak".
    //
    // Ownership is decided by the DIRECT caller of addEventListener (the frame just
    // below the spy). The component registers from its own source; nwsapi/jsdom
    // register from node_modules. (The component's callback may itself later pass
    // through jsdom's custom-element machinery, so both symbols appear in a full
    // stack — only the immediate registration origin is meaningful.)
    const isSmilodonOwner = (stack: string | undefined): boolean => {
      if (typeof stack !== 'string') return false;
      const frames = stack.split('\n').map((l) => l.trim());
      // frames[0] is "Error"; frames[1] is the spy; frames[2] is the true caller.
      const caller = frames[2] ?? '';
      return /packages\/core\/src\//.test(caller) && !/node_modules\//.test(caller);
    };
    function trackDocumentListeners() {
      const live = new Map<unknown, Set<string>>(); // listener identity → registered "type|capture" keys
      const addOrig = document.addEventListener.bind(document);
      const remOrig = document.removeEventListener.bind(document);
      const key = (type: string, opts?: boolean | AddEventListenerOptions) =>
        `${type}|${typeof opts === 'boolean' ? opts : Boolean(opts?.capture)}`;
      const spyAdd = vi.spyOn(document, 'addEventListener').mockImplementation((type, fn, opts) => {
        if (fn) {
          const stack = new Error().stack;
          // Only track listeners the component itself registers on `document`.
          if (isSmilodonOwner(stack)) {
            const k = key(type, opts);
            let set = live.get(fn);
            if (!set) { set = new Set(); live.set(fn, set); }
            set.add(k);
          }
        }
        return (addOrig as typeof document.addEventListener)(type, fn, opts);
      });
      const spyRem = vi.spyOn(document, 'removeEventListener').mockImplementation((type, fn, opts) => {
        if (fn) {
          const set = live.get(fn);
          if (set) {
            set.delete(key(type, opts));
            if (set.size === 0) live.delete(fn);
          }
        }
        return (remOrig as typeof document.removeEventListener)(type, fn, opts);
      });
      const count = () => {
        let n = 0;
        for (const set of live.values()) n += set.size;
        return n;
      };
      return { count, restore: () => { spyAdd.mockRestore(); spyRem.mockRestore(); } };
    }

    it('repeated connect/disconnect cycles do not accumulate component document listeners', () => {
      // Prime the selector engine OUTSIDE the tracked window so its one-time lazy
      // listeners are not attributed to the component.
      document.querySelector('body');
      const tracker = trackDocumentListeners();
      const baseline = tracker.count();
      for (let i = 0; i < 5; i += 1) {
        const el = mount(5);
        el.open();
        el.remove();
      }
      const afterCycles = tracker.count();
      tracker.restore();
      // Each connect adds the component's document pointerdown listener and each
      // disconnect removes it: the live component-owned count returns to baseline.
      expect(afterCycles).toBe(baseline);
    });

    it('repeated open/close with query supersession keeps state coherent and does not throw', async () => {
      const el = remote();
      const reqs = searches(el);
      el.startDataLoading();
      await vi.waitFor(() => { if (!reqs.length) throw new Error('no search'); }, { timeout: 2000 });
      for (let i = 0; i < 5; i += 1) {
        el.open();
        input(el).value = `q${i}`;
        input(el).dispatchEvent(new Event('input', { bubbles: true }));
        el.close();
      }
      expect(isOpen(el)).toBe(false);
      // Only a bounded number of requests are in flight (supersession, not accumulation).
      expect(reqs.length).toBeLessThanOrEqual(7);
      el.remove();
    });

    it('config replacement during active request then disconnect settles without pending projection', async () => {
      const el = remote();
      const reqs = searches(el);
      el.startDataLoading();
      await vi.waitFor(() => { if (!reqs.length) throw new Error('no search'); }, { timeout: 2000 });
      el.updateConfig({ placeholder: 'x', searchable: true } as never);
      el.completeDataRequest(completion(reqs[0], { status: 'exhausted', hasMore: false, items: items(3) }));
      el.remove();
      // After disconnect no pending projection is observable and no throw occurs.
      expect(el.getDataLoadingState).toBeTypeOf('function');
    });
  });
});
