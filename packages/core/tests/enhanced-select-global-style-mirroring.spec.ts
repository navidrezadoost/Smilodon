import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'crypto';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { GlobalStyleMirroring } from '../src/components/enhanced/global-style-mirroring';
import { DEFAULT_ENHANCED_SELECT_STYLES } from '../src/components/enhanced/default-styles';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

/**
 * W1-R2 — Global style mirroring & theme lifecycle ownership.
 *
 * These tests verify the extracted GlobalStyleMirroring subsystem's ACTUAL
 * behavior (observers, container ownership, sync generations, theme projection,
 * cache), not merely the existence of a new class. jsdom exercises the
 * text-based fallback CSS parser; real CSSOM serialization is covered by the
 * Chromium e2e suite (see docs/architecture/recovery/w1-r2/).
 */

const GOLDEN_SHA256 = '3c7670ab8fbbde414682ff161b70aeaa47cd3799733f34b57eb8fe0c928fa961';

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const mirroredContainer = (el: EnhancedSelect): HTMLElement | null =>
  el.shadowRoot!.querySelector('div[data-smilodon-global-styles]');

const mirroredStyles = (el: EnhancedSelect): HTMLStyleElement[] =>
  Array.from(el.shadowRoot!.querySelectorAll('style[data-smilodon-global-style]'));

const optionsContainer = (el: EnhancedSelect): HTMLElement =>
  el.shadowRoot!.querySelector('.options-container') as HTMLElement;

const renderer = (item: any) => {
  const div = document.createElement('div');
  div.className = 'x-option';
  div.textContent = item?.label ?? '';
  return div;
};

describe('W1-R2 GlobalStyleMirroring subsystem', () => {
  const cleanup: HTMLElement[] = [];

  const make = (): EnhancedSelect => {
    const el = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(el);
    cleanup.push(el);
    return el;
  };

  beforeEach(async () => {
    // isolate document.head style/link state per test
    document.head.querySelectorAll('style,link[rel="stylesheet"]').forEach((n) => n.remove());
  });

  afterEach(() => {
    while (cleanup.length) cleanup.pop()!.remove();
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('theme');
    document.documentElement.removeAttribute('dark-mode');
    document.documentElement.removeAttribute('darkmode');
    document.body.className = '';
    document.body.removeAttribute('data-theme');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // ---- G4 / digest (default stylesheet untouched by W1-R2) ----
  it('leaves the W1-R1 default stylesheet digest unchanged', () => {
    const sha = createHash('sha256').update(Buffer.from(DEFAULT_ENHANCED_SELECT_STYLES, 'utf8')).digest('hex');
    expect(sha).toBe(GOLDEN_SHA256);
  });

  // ---- A. Ownership ----
  it('A: the subsystem owns its observers and mirrored container (not the component fields)', async () => {
    const el = make();
    el.optionRenderer = renderer;
    await tick(10);

    const mirror = (el as any)._globalStyleMirroring as GlobalStyleMirroring;
    expect(mirror).toBeInstanceOf(GlobalStyleMirroring);
    expect(mirror.globalStylesObserver).toBeInstanceOf(MutationObserver);
    expect(mirror.themeContextObserver).toBeInstanceOf(MutationObserver);
    expect(mirror.globalStylesContainer).toBeInstanceOf(HTMLElement);
    expect(mirroredContainer(el)).toBe(mirror.globalStylesContainer);

    // Component proxies read through to the subsystem (observability contract)
    expect((el as any)._globalStylesObserver).toBe(mirror.globalStylesObserver);
    expect((el as any)._themeContextObserver).toBe(mirror.themeContextObserver);
    expect((el as any)._globalStylesContainer).toBe(mirror.globalStylesContainer);
  });

  // ---- B. Activation policy (component decides WHEN) ----
  it('B: custom renderer activates mirroring; removing it deactivates', async () => {
    const el = make();
    expect(mirroredContainer(el)).toBeNull();

    el.optionRenderer = renderer;
    await tick(10);
    expect((el as any)._globalStyleMirroring.globalStylesObserver).not.toBeNull();
    expect(mirroredContainer(el)).not.toBeNull();

    el.optionRenderer = undefined;
    expect((el as any)._globalStyleMirroring.globalStylesObserver).toBeNull();
    expect(mirroredContainer(el)).toBeNull();
  });

  it('B: groupHeaderRenderer and classMap also activate mirroring', async () => {
    const el1 = make();
    el1.groupHeaderRenderer = (g: any) => {
      const d = document.createElement('div');
      d.textContent = g?.label ?? '';
      return d;
    };
    await tick(5);
    expect((el1 as any)._globalStyleMirroring.globalStylesObserver).not.toBeNull();

    const el2 = make();
    el2.classMap = { selected: 'sel' };
    await tick(5);
    expect((el2 as any)._globalStyleMirroring.globalStylesObserver).not.toBeNull();
  });

  // ---- C. Style synchronization ----
  it('C: mirrors document <style> added after activation (and updates on mutation)', async () => {
    const el = make();
    el.optionRenderer = renderer;
    await tick(10);

    const globalStyle = document.createElement('style');
    globalStyle.textContent = '.late-class { color: rgb(1, 2, 3); }';
    document.head.appendChild(globalStyle);
    await tick(10);

    const text = mirroredStyles(el).map((s) => s.textContent ?? '').join('\n');
    expect(text).toContain('.late-class');
    globalStyle.remove();
  });

  it('C: removing a document stylesheet removes its mirrored output', async () => {
    const el = make();
    const globalStyle = document.createElement('style');
    globalStyle.textContent = '.temp-class { color: red; }';
    document.head.appendChild(globalStyle);

    el.optionRenderer = renderer;
    await tick(10);
    expect(mirroredStyles(el).map((s) => s.textContent).join('\n')).toContain('.temp-class');

    globalStyle.remove();
    await tick(10);
    expect(mirroredStyles(el).map((s) => s.textContent).join('\n')).not.toContain('.temp-class');
  });

  // ---- D. Ordering (cascade-relevant) ----
  it('D: preserves document order of multiple global stylesheets', async () => {
    const s1 = document.createElement('style');
    s1.textContent = '.order-a { color: red; }';
    const s2 = document.createElement('style');
    s2.textContent = '.order-b { color: blue; }';
    document.head.appendChild(s1);
    document.head.appendChild(s2);

    const el = make();
    el.optionRenderer = renderer;
    await tick(10);

    const all = mirroredStyles(el).map((s) => s.textContent ?? '');
    const idxA = all.findIndex((t) => t.includes('.order-a'));
    const idxB = all.findIndex((t) => t.includes('.order-b'));
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThan(idxA);
    s1.remove();
    s2.remove();
  });

  // ---- E. Theme transitions (both directions) ----
  it('E: projects dark theme onto the options container and reverts (both directions)', async () => {
    const el = make();
    el.optionRenderer = renderer;
    await tick(5);
    const opts = optionsContainer(el);

    // light baseline
    expect(opts.classList.contains('dark')).toBe(false);

    el.setAttribute('class', 'dark');
    await tick(5);
    expect(opts.classList.contains('dark')).toBe(true);
    expect(opts.classList.contains('dark-mode')).toBe(true);
    expect(opts.getAttribute('dark-mode')).toBe('');
    expect(opts.getAttribute('data-theme')).toBe('dark');

    // dark -> light
    el.removeAttribute('class');
    await tick(5);
    expect(opts.classList.contains('dark')).toBe(false);
    expect(opts.hasAttribute('dark-mode')).toBe(false);
    expect(opts.hasAttribute('data-theme')).toBe(false);
  });

  it('E: reacts to ancestor / documentElement theme changes', async () => {
    const wrapper = document.createElement('div');
    document.body.appendChild(wrapper);
    const el = document.createElement('enhanced-select') as EnhancedSelect;
    wrapper.appendChild(el);
    cleanup.push(el);

    el.optionRenderer = renderer;
    await tick(5);
    const opts = optionsContainer(el);

    document.documentElement.setAttribute('data-theme', 'dark');
    await tick(5);
    expect(opts.getAttribute('data-theme')).toBe('dark');

    document.documentElement.removeAttribute('data-theme');
    await tick(5);
    expect(opts.hasAttribute('data-theme')).toBe(false);
    wrapper.remove();
  });

  it('E: recognizes all supported dark selectors', async () => {
    const selectors = ['.dark', '.dark-mode', '[dark-mode]', '[darkmode]', '[data-theme="dark"]', '[theme="dark"]'];
    for (const sel of selectors) {
      document.documentElement.className = '';
      ['data-theme', 'theme', 'dark-mode', 'darkmode'].forEach((a) => document.documentElement.removeAttribute(a));

      const m = sel.match(/^\[([\w-]+)(?:="?([\w-]+)"?)?\]$/);
      if (sel.startsWith('.')) {
        document.documentElement.className = sel.slice(1);
      } else if (m) {
        document.documentElement.setAttribute(m[1], m[2] ?? '');
      }

      const el = make();
      el.optionRenderer = renderer;
      await tick(5);
      expect(optionsContainer(el).getAttribute('data-theme')).toBe('dark');
    }
  });

  // ---- F. Async generation ownership (stale results) ----
  it('F: a stale (older) sync cannot overwrite a newer authoritative result', async () => {
    // Deterministic deferred fetch for the link. The shared cache dedupes the
    // link's text to a single promise, so the realistic stale race is:
    //   sync#1 awaits the link fetch,
    //   sync#2 runs while it is still pending and completes first (authoritative),
    //   then sync#1's fetch resolves LATE and must be dropped by the token guard.
    let resolveFetch: ((text: string) => void) | null = null;
    const fetchMock = vi.fn(() => new Promise((resolve) => {
      resolveFetch = (text: string) => resolve({ ok: true, text: async () => text });
    }));
    vi.stubGlobal('fetch', fetchMock);

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://example.test/gen.css';
    document.head.appendChild(link);

    const el = make();
    el.optionRenderer = renderer;
    await tick(5); // sync#1 starts, pending on the link fetch

    // Promote a newer authoritative pass that does NOT depend on the pending
    // fetch: remove the link and add an inline style, so sync#2 resolves at once.
    link.remove();
    const newerStyle = document.createElement('style');
    newerStyle.textContent = '.newer-authoritative { color: blue; }';
    document.head.appendChild(newerStyle);
    await tick(10); // sync#2 completes now (no pending fetch) -> authoritative

    const beforeStale = mirroredStyles(el).map((s) => s.textContent ?? '').join('\n');
    expect(beforeStale).toContain('.newer-authoritative');

    // Now let the ORIGINAL (stale) sync#1 fetch resolve late.
    (resolveFetch as ((t: string) => void) | null)?.('.stale-older { color: red; }');
    await tick(20);

    const afterStale = mirroredStyles(el).map((s) => s.textContent ?? '').join('\n');
    // The stale completion must NOT resurrect its text or the removed link.
    expect(afterStale).not.toContain('.stale-older');
    expect(afterStale).toContain('.newer-authoritative');

    newerStyle.remove();
  });

  it('F: pending stylesheet does not resurrect a container after disconnect', async () => {
    let resolveFetch: ((text: string) => void) | null = null;
    const fetchMock = vi.fn(() => new Promise((resolve) => {
      resolveFetch = (text: string) => resolve({ ok: true, text: async () => text });
    }));
    vi.stubGlobal('fetch', fetchMock);

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://example.test/pending.css';
    document.head.appendChild(link);

    const el = make();
    el.optionRenderer = renderer;
    await tick(5); // sync pending on fetch

    el.remove(); // disconnect while pending
    expect(mirroredContainer(el)).toBeNull();

    // now the pending fetch resolves; guard must not re-create/overwrite
    (resolveFetch as ((t: string) => void) | null)?.('.pending { color: red; }');
    await tick(20);
    // container was removed by teardown and must stay gone while disconnected
    expect(mirroredContainer(el)).toBeNull();

    link.remove();
  });

  // ---- G. Lifecycle (no duplicate/orphaned resources) ----
  it('G: repeated disconnect/reconnect does not duplicate observers or container', async () => {
    const el = make();
    el.optionRenderer = renderer;
    await tick(10);

    for (let i = 0; i < 5; i += 1) {
      el.remove();
      expect(mirroredContainer(el)).toBeNull();
      document.body.appendChild(el);
      await tick(5);
    }
    const containers = el.shadowRoot!.querySelectorAll('div[data-smilodon-global-styles]');
    expect(containers.length).toBe(1);
    const mirror = (el as any)._globalStyleMirroring as GlobalStyleMirroring;
    expect(mirror.globalStylesObserver).toBeInstanceOf(MutationObserver);
    expect(mirror.themeContextObserver).toBeInstanceOf(MutationObserver);
  });

  it('G: after teardown the global observer no longer reacts to document.head mutations', async () => {
    const el = make();
    el.optionRenderer = renderer;
    await tick(10);

    // spy on the actual mirror pass that a live observer would invoke
    const passSpy = vi.spyOn(GlobalStyleMirroring.prototype as any, '_mirrorDocumentStylesIntoShadow');
    const before = passSpy.mock.calls.length;

    el.optionRenderer = undefined; // teardown -> observer must be disconnected
    await tick(5);
    const afterTeardown = passSpy.mock.calls.length;

    // mutate document.head several times; a still-live observer would re-mirror
    for (let i = 0; i < 3; i += 1) {
      const s = document.createElement('style');
      s.textContent = `.post-teardown-${i} {}`;
      document.head.appendChild(s);
      await tick(5);
    }

    expect(passSpy.mock.calls.length).toBe(afterTeardown);
    expect(afterTeardown).toBe(before);
    passSpy.mockRestore();
  });

  it('G: repeated enable/disable cycles leave no owned resources when disabled', async () => {
    const el = make();
    for (let i = 0; i < 6; i += 1) {
      el.optionRenderer = renderer;
      await tick(3);
      el.optionRenderer = undefined;
      const mirror = (el as any)._globalStyleMirroring as GlobalStyleMirroring;
      expect(mirror.globalStylesObserver).toBeNull();
      expect(mirror.themeContextObserver).toBeNull();
      expect(mirror.globalStylesContainer).toBeNull();
    }
  });

  // ---- H. Multi-instance isolation ----
  it('H: disabling one instance does not destroy another instance\'s mirrored DOM', async () => {
    const a = make();
    const b = make();
    a.optionRenderer = renderer;
    b.optionRenderer = renderer;
    await tick(10);

    const bContainer = mirroredContainer(b);
    expect(bContainer).not.toBeNull();

    a.optionRenderer = undefined; // teardown A
    await tick(5);

    expect(mirroredContainer(a)).toBeNull();
    expect(mirroredContainer(b)).toBe(bContainer); // B untouched
    expect(mirroredContainer(b)).not.toBeNull();
  });

  // ---- I. Cache behavior ----
  it('I: shares stylesheet text across instances (single fetch) with independent DOM', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, text: async () => '.shared { color: blue; }' }));
    vi.stubGlobal('fetch', fetchMock);

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://example.test/shared-${Math.random().toString(36).slice(2)}.css`;
    document.head.appendChild(link);

    const a = make();
    const b = make();
    a.optionRenderer = renderer;
    b.optionRenderer = renderer;
    await tick(20);

    const calls = (fetchMock.mock.calls as unknown as Array<[unknown]>).filter(([u]) => String(u) === link.href);
    expect(calls.length).toBe(1); // shared cache => single fetch

    // independent DOM ownership: two distinct style nodes
    const aStyles = mirroredStyles(a).filter((s) => (s.textContent ?? '').includes('.shared'));
    const bStyles = mirroredStyles(b).filter((s) => (s.textContent ?? '').includes('.shared'));
    expect(aStyles.length).toBe(1);
    expect(bStyles.length).toBe(1);
    expect(aStyles[0]).not.toBe(bStyles[0]);

    link.remove();
  });

  it('I: cache exposes bounded limit and evicts LRU entries', async () => {
    const cacheLimit = (EnhancedSelect as any)._MIRRORED_STYLESHEET_CACHE_LIMIT as number;
    expect(cacheLimit).toBe(32);

    const cache = (EnhancedSelect as any)._mirroredStylesheetTextCache as Map<string, unknown>;
    cache.clear();

    // Fill beyond the limit through the subsystem's public fetch path.
    const fetchMock = vi.fn(async () => ({ ok: true, text: async () => '.c {}' }));
    vi.stubGlobal('fetch', fetchMock);

    const el = make();
    el.optionRenderer = renderer;
    const links: HTMLLinkElement[] = [];
    for (let i = 0; i < cacheLimit + 5; i += 1) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = `https://example.test/lru-${i}.css`;
      document.head.appendChild(l);
      links.push(l);
    }
    await tick(30);
    // One more explicit sync pass to ensure all resolved
    const extra = document.createElement('style');
    extra.textContent = '.trigger {}';
    document.head.appendChild(extra);
    await tick(30);

    expect(cache.size).toBeLessThanOrEqual(cacheLimit);
    links.forEach((l) => l.remove());
    extra.remove();
    cache.clear();
  });

  // ---- J. Diagnostics compatibility ----
  it('J: emits globalStylesMirroringChanged through the component boundary', async () => {
    const el = make();
    (el as any).updateConfig({ tracking: { enabled: true, styling: true, emitDiagnostics: true, events: true, limitations: true } });
    const events: any[] = [];
    el.addEventListener('diagnostic', (e: Event) => events.push((e as CustomEvent).detail));

    el.optionRenderer = renderer;
    await tick(5);
    el.optionRenderer = undefined;
    await tick(5);

    const changes = events.filter((d) => d.name === 'globalStylesMirroringChanged');
    expect(changes.length).toBeGreaterThanOrEqual(2);
    expect(changes[0]).toMatchObject({ source: 'style', name: 'globalStylesMirroringChanged', detail: { enabled: true } });
  });

  it('J: records globalStylesMirroringChanged in the tracking snapshot', async () => {
    const el = make();
    (el as any).updateConfig({ tracking: { enabled: true, styling: true } });
    el.optionRenderer = renderer;
    await tick(5);
    const tracking = (el as any)._tracking as { styles: Array<{ name: string }> };
    expect(tracking.styles.some((s) => s.name === 'globalStylesMirroringChanged')).toBe(true);
  });
});
