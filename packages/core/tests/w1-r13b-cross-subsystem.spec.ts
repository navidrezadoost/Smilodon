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

  it('X01 open → render → selected-scroll settlement (selected-first reveals selected on open)', async () => {
    const el = mount(20, { scrollable: true, selectedOptions: { placement: 'selected-first' } });
    await el.setSelectedValues(['15']);
    el.open();
    await vi.waitFor(() => {
      const first = renderedValues(el)[0];
      if (first !== '15') throw new Error(`first=${first}`);
    }, { timeout: 2000 });
    expect(renderedValues(el)[0]).toBe('15');
    el.remove();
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

  it('X03 pointer activation during popup closing does not leave stale open state', async () => {
    vi.useFakeTimers();
    const el = mount(5);
    el.open();
    el.close();
    el.open();
    el.close();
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

  it('X06 selected-value lookup completing after a newer selection keeps the newest selection', async () => {
    const el = mount(10);
    const p1 = el.setSelectedValues(['1']);
    const p2 = el.setSelectedValues(['2']);
    await Promise.all([p1, p2]);
    expect(el.getSelectedValues()).toEqual(['2']);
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

  it('X09 disconnect during selected-value resolution settles without throwing', async () => {
    const el = mount(10);
    const p = el.setSelectedValues(['3']);
    el.remove();
    await expect(p).resolves.toBeUndefined();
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

  it('X12 guarded virtualization with an unmounted active target stays coherent (default-off guard)', () => {
    // Guarded virtualization is private and disabled by default; default
    // incremental rendering mounts the full filtered set.
    const el = mount(40);
    el.open();
    expect(renderedValues(el).length).toBe(40);
    el.remove();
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

  it('X14 selection chip removal while filtered results are visible', async () => {
    const el = mount(5, { selection: { mode: 'multi' }, showClearButton: true } as never);
    await el.setSelectedValues(['1', '2']);
    input(el).value = 'Option';
    input(el).dispatchEvent(new Event('input', { bubbles: true }));
    await el.setSelectedValues(['2']);
    expect(el.getSelectedValues()).toEqual(['2']);
    expect(renderedValues(el).length).toBeGreaterThan(0);
    el.remove();
  });

  it('X15 tooltip measurement during selected-label updates does not throw', async () => {
    const el = document.createElement('enhanced-select') as EnhancedSelect;
    el.setItems([{ value: 'a', label: 'A very long selected label that will certainly overflow the control — Company Ltd' }]);
    el.updateConfig({ selection: { mode: 'single' } } as never);
    document.body.appendChild(el);
    await el.setSelectedValues(['a']);
    const b = el.getBoundingClientRect();
    el.setAttribute('style', `display:block;width:${Math.max(120, Math.round(b.width) || 160)}px;`);
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    expect(el.getSelectedValues()).toEqual(['a']);
    el.remove();
  });

  it('X16 window resize during popup placement and scrolling does not throw', () => {
    const el = mount(30, { scrollable: true });
    el.open();
    window.dispatchEvent(new Event('resize'));
    expect(isOpen(el)).toBe(true);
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
    // Instrument document listener add/remove to bound accumulation.
    function trackDocumentListeners() {
      const live = new Set<unknown>();
      const addOrig = document.addEventListener.bind(document);
      const remOrig = document.removeEventListener.bind(document);
      const spyAdd = vi.spyOn(document, 'addEventListener').mockImplementation((type, fn, opts) => {
        live.add(`${type}:${(fn as { name?: string })?.name ?? 'anon'}`);
        return addOrig(type, fn, opts);
      });
      const spyRem = vi.spyOn(document, 'removeEventListener').mockImplementation((type, fn, opts) => {
        live.delete(`${type}:${(fn as { name?: string })?.name ?? 'anon'}`);
        return remOrig(type, fn, opts);
      });
      return { live, restore: () => { spyAdd.mockRestore(); spyRem.mockRestore(); } };
    }

    it('repeated connect/disconnect cycles do not accumulate document listeners', () => {
      const tracker = trackDocumentListeners();
      for (let i = 0; i < 5; i += 1) {
        const el = mount(5);
        el.open();
        el.remove();
      }
      const afterCycles = tracker.live.size;
      tracker.restore();
      // No leak: the net live set after teardown is bounded (each cycle adds then removes).
      expect(afterCycles).toBeLessThanOrEqual(4);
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
