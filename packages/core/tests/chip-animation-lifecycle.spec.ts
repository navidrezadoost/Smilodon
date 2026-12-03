import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type TestAnimation = Animation & { animationName: string };

function makeAnimation(endTime = 300) {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  const animation = {
    animationName: 'consumerChipExit',
    playState: 'running',
    effect: { getComputedTiming: () => ({ endTime }) },
    finished,
    cancel: vi.fn(),
  } as unknown as TestAnimation;
  return { animation, finish };
}

// W1-R19C.6 (Option A): the presenter now owns the exit lifecycle via WAAPI. It
// reads the *declared* animation from the badge's computed style, suppresses the
// engine animation, and creates a presenter-owned animation via `badge.animate()`.
// To exercise that seam in jsdom (which implements neither `Element.animate()`
// nor computed `animation-*`), we:
//   - report a declared `consumerChipExit` animation for any badge registered in
//     `declaredExits` via a single shared `getComputedStyle` spy (not per-badge,
//     so several badges in one test each resolve to their own declared animation),
//   - stub the badge's `animate()` to return a controllable fake `Animation`,
//   - install a real `@keyframes consumerChipExit` rule so the presenter can
//     resolve it from `document.styleSheets` (jsdom parses `@keyframes`).
const pristineGetComputedStyle = window.getComputedStyle.bind(window);
const declaredExits = new Map<Element, { animation: TestAnimation; endTime: number }>();
let computedStyleSpy: ReturnType<typeof vi.spyOn> | null = null;
let keyframesStyleEl: HTMLStyleElement | null = null;

function ensureExitHarness() {
  if (computedStyleSpy) return;
  keyframesStyleEl = document.createElement('style');
  keyframesStyleEl.setAttribute('data-test-keyframes', '');
  keyframesStyleEl.textContent =
    '@keyframes consumerChipExit { from { opacity: 1; } to { opacity: 0; } }';
  document.head.appendChild(keyframesStyleEl);
  computedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) => {
    const entry = declaredExits.get(element);
    if (entry) {
      return {
        animationName: 'consumerChipExit',
        animationDuration: `${entry.endTime}ms`,
        animationTimingFunction: 'linear',
        animationDelay: '0s',
        animationIterationCount: '1',
        animationDirection: 'normal',
        animationFillMode: 'both',
        getPropertyValue: () => '',
      } as unknown as CSSStyleDeclaration;
    }
    return pristineGetComputedStyle(element);
  });
}

type DeclaredExit = { animation: TestAnimation; finish: () => void; restore: () => void };

function stubExit(badge: HTMLElement, endTime = 300): DeclaredExit {
  ensureExitHarness();
  const { animation, finish } = makeAnimation(endTime);
  declaredExits.set(badge, { animation, endTime });
  const restoreAnimate = badge.animate;
  (badge as unknown as { animate: () => TestAnimation }).animate =
    vi.fn(() => animation) as unknown as typeof badge.animate;
  return {
    animation,
    finish,
    restore: () => {
      declaredExits.delete(badge);
      (badge as unknown as { animate: unknown }).animate = restoreAnimate;
    },
  };
}

describe('multi-select chip presentation lifecycle', () => {
  const selects: EnhancedSelect[] = [];

  afterEach(() => {
    selects.splice(0).forEach((select) => select.remove());
    declaredExits.clear();
    computedStyleSpy?.mockRestore();
    computedStyleSpy = null;
    keyframesStyleEl?.remove();
    keyframesStyleEl = null;
  });

  async function createSelect(values = ['a', 'b']): Promise<EnhancedSelect> {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    selects.push(select);
    select.updateConfig({
      placeholder: 'Choose a product',
      selection: { mode: 'multi', showRemoveButton: true },
      multiSelectDisplay: { mode: 'horizontal', overflowX: 'auto', scrollToLatestChip: false },
    });
    select.setItems([
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Beta' },
      { value: 'c', label: 'Gamma' },
    ]);
    document.body.appendChild(select);
    await select.setSelectedValues(values);
    return select;
  }

  function chips(select: EnhancedSelect): HTMLElement[] {
    return Array.from((select as any)._inputContent.querySelectorAll('.selection-badge'));
  }

  it('reuses unchanged chip nodes and updates metadata in place', async () => {
    const select = await createSelect();
    const [alpha, beta] = chips(select);

    select.updateConfig({ placeholder: 'unrelated update' });
    expect(chips(select)).toEqual([alpha, beta]);

    select.setItems([
      { value: 'a', label: 'Alpha revised' },
      { value: 'b', label: 'Beta revised' },
      { value: 'c', label: 'Gamma' },
    ]);
    expect(chips(select)).toEqual([alpha, beta]);
    expect(alpha.querySelector('.selection-badge-label')?.textContent).toBe('Alpha revised');
    expect(beta.querySelector('[part="chip-remove"]')?.getAttribute('aria-label')).toBe('Remove Beta revised');
  });

  it('removes synchronously when exit motion is disabled and emits one change', async () => {
    const select = await createSelect();
    const changes = vi.fn();
    select.addEventListener('change', changes);
    const [alpha] = chips(select);

    (alpha.querySelector('[part="chip-remove"]') as HTMLButtonElement).click();

    expect(select.getSelectedValues()).toEqual(['b']);
    expect(alpha.isConnected).toBe(false);
    expect(chips(select)).toHaveLength(1);
    expect(changes).toHaveBeenCalledTimes(1);
  });

  it('retains an inaccessible exit node until all its animations finish', async () => {
    const select = await createSelect();
    const [alpha, beta] = chips(select);
    const exit = stubExit(alpha);
    (alpha.querySelector('[part="chip-remove"]') as HTMLButtonElement).click();

    expect(select.getSelectedValues()).toEqual(['b']);
    expect(alpha.isConnected).toBe(true);
    expect(alpha.dataset.motion).toBe('exiting');
    expect(alpha.getAttribute('aria-hidden')).toBe('true');
    expect(alpha.hasAttribute('inert')).toBe(true);
    expect(alpha.getAttribute('part')).toBe('chip-exiting');
    expect((alpha.querySelector('[part="chip-remove"]') as HTMLButtonElement).disabled).toBe(true);

    select.updateConfig({ placeholder: 'refresh while exiting' });
    expect(chips(select)).toEqual([alpha, beta]);
    expect(chips(select).filter((chip) => chip.dataset.motion === 'exiting')).toEqual([alpha]);

    exit.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(alpha.isConnected).toBe(false);
    expect(chips(select)).toEqual([beta]);
  });

  it('keeps the placeholder hidden until the final outgoing chip is removed', async () => {
    const select = await createSelect(['a']);
    const [alpha] = chips(select);
    const exit = stubExit(alpha, 300);
    const input = (select as any)._input as HTMLInputElement;
    input.placeholder = 'Choose a product';

    (alpha.querySelector('[part="chip-remove"]') as HTMLButtonElement).click();

    expect(select.getSelectedValues()).toEqual([]);
    expect(chips(select)).toEqual([alpha]);
    expect(alpha.dataset.motion).toBe('exiting');
    expect(input.placeholder).toBe('');

    exit.finish();
    await Promise.resolve();
    await Promise.resolve();

    expect(chips(select)).toHaveLength(0);
    expect(input.placeholder).toBe('Choose a product');
  });

  it('keeps a reconfigured placeholder hidden during a focused searchable final-chip exit', async () => {
    const select = await createSelect(['a']);
    select.updateConfig({ searchable: true });
    select.open();
    const [alpha] = chips(select);
    const exit = stubExit(alpha, 300);
    const input = (select as any)._input as HTMLInputElement;
    input.focus();
    input.value = 'pharma';

    (alpha.querySelector('[part="chip-remove"]') as HTMLButtonElement).click();

    expect((select as any)._isActivelyEditingSearchInput()).toBe(true);
    expect(select.getSelectedValues()).toEqual([]);
    expect(alpha.isConnected).toBe(true);
    expect(input.placeholder).toBe('');
    input.value = 'pharma';

    select.updateConfig({ placeholder: 'Updated placeholder' });

    expect(input.placeholder).toBe('');
    expect(input.value).toBe('pharma');
    expect(alpha.isConnected).toBe(true);

    exit.finish();
    await Promise.resolve();
    await Promise.resolve();

    expect(alpha.isConnected).toBe(false);
    expect(input.placeholder).toBe('Updated placeholder');
    expect(input.value).toBe('pharma');
  });

  it('restores the placeholder synchronously without exit motion and normalizes empty horizontal scroll', async () => {
    const select = await createSelect(['a']);
    const input = (select as any)._input as HTMLInputElement;
    const content = (select as any)._inputContent as HTMLElement;
    input.placeholder = 'Choose a product';
    content.scrollLeft = 42;

    (chips(select)[0].querySelector('[part="chip-remove"]') as HTMLButtonElement).click();

    expect(select.getSelectedValues()).toEqual([]);
    expect(chips(select)).toHaveLength(0);
    expect(input.placeholder).toBe('Choose a product');
    expect(content.scrollLeft).toBe(0);
  });

  it('restores synchronously when reduced motion is requested and keeps focus on the input', async () => {
    const select = await createSelect(['a']);
    const [alpha] = chips(select);
    const exit = stubExit(alpha, 300);
    const input = (select as any)._input as HTMLInputElement;
    const removeButton = alpha.querySelector<HTMLButtonElement>('[part="chip-remove"]')!;
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true, media: '(prefers-reduced-motion: reduce)' }),
    });

    try {
      removeButton.focus();
      removeButton.click();

      expect(select.getSelectedValues()).toEqual([]);
      expect(chips(select)).toHaveLength(0);
      expect(input.placeholder).toBe('Choose a product');
      expect((select as any)._shadow.activeElement).toBe(input);
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
    }
  });

  it('waits for every simultaneous exit and does not reset scroll while an active chip remains', async () => {
    const select = await createSelect(['a', 'b']);
    const [alpha, beta] = chips(select);
    const alphaExit = stubExit(alpha, 100);
    const betaExit = stubExit(beta, 500);
    const input = (select as any)._input as HTMLInputElement;
    const content = (select as any)._inputContent as HTMLElement;
    input.placeholder = 'Choose a product';
    content.scrollLeft = 35;

    await select.setSelectedValues(['b']);
    expect(chips(select)).toEqual([alpha, beta]);
    expect(input.placeholder).toBe('');
    expect(content.scrollLeft).toBe(35);

    await select.setSelectedValues([]);
    expect(chips(select)).toEqual([alpha, beta]);
    expect(input.placeholder).toBe('');

    alphaExit.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(alpha.isConnected).toBe(false);
    expect(beta.isConnected).toBe(true);
    expect(input.placeholder).toBe('');
    expect(content.scrollLeft).toBe(35);

    betaExit.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(chips(select)).toHaveLength(0);
    expect(input.placeholder).toBe('Choose a product');
    expect(content.scrollLeft).toBe(0);
  });

  it('keeps the placeholder hidden when a chip is reselected during its exit', async () => {
    const select = await createSelect(['a']);
    const [alpha] = chips(select);
    const exit = stubExit(alpha, 300);
    const input = (select as any)._input as HTMLInputElement;
    input.placeholder = 'Choose a product';

    await select.setSelectedValues([]);
    expect(input.placeholder).toBe('');
    expect(alpha.dataset.motion).toBe('exiting');

    await select.setSelectedValues(['a']);

    expect(select.getSelectedValues()).toEqual(['a']);
    expect(chips(select)).toEqual([alpha]);
    expect(alpha.dataset.motion).toBeUndefined();
    expect(input.placeholder).toBe('');
    expect(exit.animation.cancel).toHaveBeenCalledTimes(1);
  });

  it('does not replace search text when the final exit restores the placeholder', async () => {
    const select = await createSelect(['a']);
    const [alpha] = chips(select);
    const exit = stubExit(alpha, 300);
    const input = (select as any)._input as HTMLInputElement;

    (alpha.querySelector('[part="chip-remove"]') as HTMLButtonElement).click();
    input.value = 'pharmaceutical';
    exit.finish();
    await Promise.resolve();
    await Promise.resolve();

    expect(input.placeholder).toBe('Choose a product');
    expect(input.value).toBe('pharmaceutical');
  });

  it('cancels a pending exit when the same key is selected again', async () => {
    const select = await createSelect();
    const [alpha] = chips(select);
    const exit = stubExit(alpha);
    await select.setSelectedValues(['b']);
    expect(alpha.dataset.motion).toBe('exiting');

    await select.setSelectedValues(['a', 'b']);

    expect(select.getSelectedValues()).toEqual(['a', 'b']);
    expect(chips(select).filter((chip) => chip === alpha)).toHaveLength(1);
    expect(alpha.isConnected).toBe(true);
    expect(alpha.hasAttribute('inert')).toBe(false);
    expect(alpha.hasAttribute('aria-hidden')).toBe(false);
    expect(alpha.getAttribute('part')).toBe('chip');
    expect(exit.animation.cancel).toHaveBeenCalledTimes(1);
  });

  it('finishes independent exits independently and clears pending exits on disconnect', async () => {
    const select = await createSelect();
    const [alpha, beta] = chips(select);
    const alphaExit = stubExit(alpha, 100);
    const betaExit = stubExit(beta, 800);
    await select.setSelectedValues([]);
    expect(select.getSelectedValues()).toEqual([]);
    expect(alpha.isConnected).toBe(true);
    expect(beta.isConnected).toBe(true);

    alphaExit.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(alpha.isConnected).toBe(false);
    expect(beta.isConnected).toBe(true);

    select.remove();
    expect(beta.isConnected).toBe(false);
    expect(betaExit.animation.cancel).toHaveBeenCalledTimes(1);
    expect((select as any)._chipPresenter.pendingExitCount).toBe(0);
  });

  it('uses a bounded fallback for animations that never finish', async () => {
    const select = await createSelect(['a']);
    const [alpha] = chips(select);
    vi.useFakeTimers();
    try {
      const neverFinishes = stubExit(alpha, Number.POSITIVE_INFINITY);
      await select.setSelectedValues([]);
      expect(alpha.isConnected).toBe(true);

      await vi.advanceTimersByTimeAsync(1000);
      expect(alpha.isConnected).toBe(false);
      expect(neverFinishes.animation.cancel).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears pending visual exits immediately when selection mode changes', async () => {
    const select = await createSelect();
    const [alpha, beta] = chips(select);
    const exit = stubExit(alpha);
    await select.setSelectedValues(['b']);
    expect(alpha.isConnected).toBe(true);

    select.updateConfig({ selection: { mode: 'single' } });

    expect(alpha.isConnected).toBe(false);
    expect(beta.isConnected).toBe(false);
    expect((select as any)._chipPresenter.pendingExitCount).toBe(0);
    expect(exit.animation.cancel).toHaveBeenCalledTimes(1);
  });

  it('moves focus out of an exiting chip and never focuses an inert remove control', async () => {
    const select = await createSelect();
    const [alpha, beta] = chips(select);
    const exit = stubExit(alpha);
    const alphaRemove = alpha.querySelector<HTMLButtonElement>('[part="chip-remove"]')!;
    alphaRemove.focus();

    await select.setSelectedValues(['b']);

    expect(alpha.hasAttribute('inert')).toBe(true);
    expect((select as any)._shadow.activeElement).not.toBe(alphaRemove);
    expect((select as any)._shadow.activeElement).toBe(beta.querySelector('[part="chip-remove"]'));
  });
});
