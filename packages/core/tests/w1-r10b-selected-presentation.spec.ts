import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import {
  ChipPresenter,
  planChipRender,
  deriveMultiSelectPlaceholder,
  type ChipPresenterEffects,
} from '../src/components/enhanced/selected-presentation';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type TestAnimation = Animation & { animationName: string };

// Capture the pristine `getComputedStyle` before any spy is installed, so the
// dispatch spy below never recurses into itself.
const pristineGetComputedStyle = window.getComputedStyle.bind(window);

// jsdom implements neither `Element.animate()` nor computed `animation-*`, so
// the presenter-owned WAAPI lifecycle (read computed animation → suppress →
// `animate()`) is exercised by:
//   - a single global `getComputedStyle` spy that reports a declared
//     `consumerChipExit` animation for any badge registered in `declaredExits`;
//   - stubbing `badge.animate()` to return a controllable fake `Animation`.
// A single shared spy (not one per badge) is required so several badges in one
// test each resolve to their own declared animation without nesting spies.
const declaredExits = new Map<Element, { animation: TestAnimation; endTime: number; finish: () => void }>();
let computedStyleSpy: ReturnType<typeof vi.spyOn> | null = null;

// The presenter materialises a declared animation by looking up its authored
// `@keyframes` (in `document.styleSheets`) and parsing the rule. jsdom parses
// `@keyframes` fine, but no such rule exists by default, so install a real one
// once, alongside the computed-style spy, so `ownDeclaredAnimations` can resolve
// it. Removed in `afterEach`.
let keyframesStyleEl: HTMLStyleElement | null = null;
function ensureKeyframesStyle() {
  if (keyframesStyleEl) return;
  keyframesStyleEl = document.createElement('style');
  keyframesStyleEl.setAttribute('data-test-keyframes', '');
  keyframesStyleEl.textContent =
    '@keyframes consumerChipExit { from { opacity: 1; } to { opacity: 0; } }';
  document.head.appendChild(keyframesStyleEl);
}

function ensureComputedStyleSpy() {
  if (computedStyleSpy) return;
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

type DeclaredExit = {
  animation: TestAnimation;
  finish: () => void;
  restore: () => void;
};

function stubDeclaredExit(badge: HTMLElement, endTime = 300): DeclaredExit {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  const animation = {
    animationName: 'consumerChipExit',
    playState: 'running',
    effect: { getComputedTiming: () => ({ endTime }) },
    finished,
    cancel: vi.fn(),
  } as unknown as TestAnimation;

  ensureComputedStyleSpy();
  ensureKeyframesStyle();
  declaredExits.set(badge, { animation, endTime, finish });

  const restoreAnimate = badge.animate;
  (badge as unknown as { animate: () => TestAnimation }).animate = vi.fn(() => animation) as unknown as typeof badge.animate;

  return {
    animation,
    finish,
    restore: () => {
      declaredExits.delete(badge);
      (badge as unknown as { animate: unknown }).animate = restoreAnimate;
    },
  };
}

afterEach(() => {
  declaredExits.clear();
  computedStyleSpy?.mockRestore();
  computedStyleSpy = null;
  keyframesStyleEl?.remove();
  keyframesStyleEl = null;
});


describe('W1-R10B selected-value presentation — pure planning', () => {
  describe('planChipRender', () => {
    it('mounts new keys in desired order and exits removed keys', () => {
      const plan = planChipRender(['a'], ['a', 'b']);
      expect(plan.toMount).toEqual(['b']);
      expect(plan.toExit).toEqual([]);
      expect(plan.orderedKeys).toEqual(['a', 'b']);
      expect(plan.orderChanged).toBe(true);
    });

    it('reports removed keys to exit and detects order change', () => {
      const plan = planChipRender(['a', 'b'], ['b']);
      expect(plan.toMount).toEqual([]);
      expect(plan.toExit).toEqual(['a']);
      expect(plan.orderChanged).toBe(true);
    });

    it('is a no-op plan when the mounted order already matches', () => {
      const plan = planChipRender(['a', 'b'], ['a', 'b']);
      expect(plan.toMount).toEqual([]);
      expect(plan.toExit).toEqual([]);
      expect(plan.orderChanged).toBe(false);
    });

    it('handles empty desired set (all exit)', () => {
      const plan = planChipRender(['a', 'b'], []);
      expect(plan.toExit).toEqual(['a', 'b']);
      expect(plan.orderedKeys).toEqual([]);
      expect(plan.orderChanged).toBe(true);
    });
  });

  describe('deriveMultiSelectPlaceholder', () => {
    it('shows the configured placeholder only when nothing is selected or mounted', () => {
      const d = deriveMultiSelectPlaceholder({
        mode: 'multi',
        hasLogicalSelection: false,
        hasMountedChip: false,
        placeholder: 'Pick',
        multiMode: 'wrap',
      });
      expect(d.isEmpty).toBe(true);
      expect(d.placeholder).toBe('Pick');
      expect(d.resetHorizontalScroll).toBe(false);
    });

    it('hides the placeholder when a logical selection exists', () => {
      const d = deriveMultiSelectPlaceholder({
        mode: 'multi',
        hasLogicalSelection: true,
        hasMountedChip: false,
        placeholder: 'Pick',
        multiMode: 'wrap',
      });
      expect(d.isEmpty).toBe(false);
      expect(d.placeholder).toBe('');
    });

    it('falls back to the default placeholder and resets horizontal scroll', () => {
      const d = deriveMultiSelectPlaceholder({
        mode: 'multi',
        hasLogicalSelection: false,
        hasMountedChip: false,
        placeholder: undefined,
        multiMode: 'horizontal',
      });
      expect(d.placeholder).toBe('Select an option...');
      expect(d.resetHorizontalScroll).toBe(true);
    });
  });
});

describe('W1-R10B selected-value presentation — ChipPresenter unit', () => {
  function makeHost() {
    const content = document.createElement('div');
    const input = document.createElement('input');
    content.appendChild(input);
    document.body.appendChild(content);
    return { content, input };
  }

  function makeEffects(overrides: Partial<ChipPresenterEffects> = {}): ChipPresenterEffects {
    return {
      getLabel: (item: any) => item?.label ?? String(item),
      showRemoveButton: () => true,
      isMultiMode: () => true,
      classNames: () => ({}),
      removeButtonIcon: () => undefined,
      setIconContent: (target, markup, fallback) => {
        target.textContent = markup && markup.trim() ? markup : fallback;
      },
      onLabelCreated: vi.fn(),
      onRemove: vi.fn(),
      isConnected: () => true,
      onExitFinished: vi.fn(),
      moveFocusOutOfChip: vi.fn(),
      onExitBeginLabel: vi.fn(),
      onAfterRender: vi.fn(),
      // W1-R12A: selected-label tooltip ownership deps.
      tooltipElement: () => document.createElement('div'),
      tooltipMeasureElement: () => document.createElement('span'),
      inputContent: () => document.createElement('div'),
      input: () => document.createElement('input'),
      resolveTooltipContent: () => null,
      isTooltipContentTruncated: () => false,
      isLabelTruncated: () => false,
      isLabelVisibleInViewport: () => true,
      shouldObserveInput: () => false,
      activeChipBadges: () => [],
      setTimer: (cb, delay) => window.setTimeout(cb, delay),
      clearTimer: (id) => window.clearTimeout(id),
      requestFrame: (cb) => requestAnimationFrame(cb),
      ...overrides,
    };
  }

  const hosts: HTMLElement[] = [];
  afterEach(() => {
    hosts.splice(0).forEach((h) => h.remove());
  });

  function host() {
    const h = makeHost();
    hosts.push(h.content);
    return h;
  }

  it('mounts chips in input order with label and remove button, invoking label-key registration', () => {
    const { content, input } = host();
    const register = vi.fn();
    const presenter = new ChipPresenter(makeEffects({ onLabelCreated: register }));
    presenter.render(content, input, [
      { key: 'a', index: 0, item: { label: 'Alpha' } },
      { key: 'b', index: 1, item: { label: 'Beta' } },
    ]);
    const badges = presenter.getActiveBadges(content);
    expect(badges.map((b) => b.querySelector('.selection-badge-label')!.textContent)).toEqual(['Alpha', 'Beta']);
    expect(badges.every((b) => b.querySelector('[part="chip-remove"]'))).toBe(true);
    // label registration happens for both mount and update of each chip.
    expect(register).toHaveBeenCalled();
  });

  it('reorders active badges when the desired order changes without remounting', () => {
    const { content, input } = host();
    const presenter = new ChipPresenter(makeEffects());
    presenter.render(content, input, [
      { key: 'a', index: 0, item: { label: 'Alpha' } },
      { key: 'b', index: 1, item: { label: 'Beta' } },
    ]);
    const [badgeA, badgeB] = presenter.getActiveBadges(content);
    presenter.render(content, input, [
      { key: 'b', index: 0, item: { label: 'Beta' } },
      { key: 'a', index: 1, item: { label: 'Alpha' } },
    ]);
    const reordered = presenter.getActiveBadges(content);
    expect(reordered[0]).toBe(badgeB);
    expect(reordered[1]).toBe(badgeA);
    expect(presenter.keyForBadge(reordered[0])).toBe('b');
  });

  it('moves focus out before beginning exit and marks the chip inert', () => {
    const { content, input } = host();
    const moveFocus = vi.fn();
    const beginLabel = vi.fn();
    const presenter = new ChipPresenter(makeEffects({ moveFocusOutOfChip: moveFocus, onExitBeginLabel: beginLabel }));
    presenter.render(content, input, [{ key: 'a', index: 0, item: { label: 'Alpha' } }]);
    const [badgeA] = presenter.getActiveBadges(content);
    Object.defineProperty(badgeA, 'getAnimations', { value: () => [] });

    presenter.render(content, input, []);

    expect(moveFocus).toHaveBeenCalledWith(badgeA);
    expect(beginLabel).toHaveBeenCalledTimes(1);
    expect(badgeA.hasAttribute('inert')).toBe(true);
    expect(presenter.pendingExitCount).toBe(0); // no animation -> finishes immediately
    expect(presenter.getActiveBadges(content)).toHaveLength(0);
  });

  it('tracks pending exit and finishes independently per chip, invoking onExitFinished', async () => {
    const { content, input } = host();
    const onExitFinished = vi.fn();
    const presenter = new ChipPresenter(makeEffects({ onExitFinished }));
    presenter.render(content, input, [
      { key: 'a', index: 0, item: { label: 'Alpha' } },
      { key: 'b', index: 1, item: { label: 'Beta' } },
    ]);
    const [badgeA, badgeB] = presenter.getActiveBadges(content);
    const aExit = stubDeclaredExit(badgeA, 100);
    const bExit = stubDeclaredExit(badgeB, 800);

    presenter.render(content, input, []);
    expect(presenter.pendingExitCount).toBe(2);

    (aExit.animation as { playState: string }).playState = 'finished';
    aExit.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(onExitFinished).toHaveBeenCalled();
    expect(badgeA.isConnected).toBe(false);
    expect(badgeB.isConnected).toBe(true);
    expect(presenter.pendingExitCount).toBe(1);
    aExit.restore();
    bExit.restore();
  });

  it('clear() cancels all exit resources and detaches chip DOM', () => {
    const { content, input } = host();
    const presenter = new ChipPresenter(makeEffects());
    presenter.render(content, input, [{ key: 'a', index: 0, item: { label: 'Alpha' } }]);
    const [badgeA] = presenter.getActiveBadges(content);
    const exit = stubDeclaredExit(badgeA, 1000);
    presenter.render(content, input, []);
    expect(presenter.pendingExitCount).toBe(1);
    presenter.clear(content);
    expect(presenter.pendingExitCount).toBe(0);
    expect(exit.animation.cancel).toHaveBeenCalled();
    expect(content.querySelectorAll('.selection-badge')).toHaveLength(0);
    exit.restore();
  });
});

describe('W1-R10B selected-value presentation — component integration', () => {
  const selects: EnhancedSelect[] = [];
  afterEach(() => {
    selects.splice(0).forEach((select) => select.remove());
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

  it('delegates chip DOM realization to the presenter (component owns no chip element map)', async () => {
    const select = await createSelect();
    // The component no longer keeps a parallel chip element map.
    expect((select as any)._chipElements).toBeUndefined();
    expect((select as any)._chipExitStates).toBeUndefined();
    expect((select as any)._chipPresenter).toBeInstanceOf(ChipPresenter);
    expect(chips(select)).toHaveLength(2);
    expect((select as any)._chipPresenter.pendingExitCount).toBe(0);
  });

  it('removes a chip through the presenter remove wiring and updates selection', async () => {
    const select = await createSelect();
    const [alpha] = chips(select);
    alpha.querySelector<HTMLButtonElement>('[part="chip-remove"]')!.click();
    await Promise.resolve();
    expect(select.getSelectedValues()).toEqual(['b']);
  });

  it('registers each chip label in the component label→key map via the presenter effect', async () => {
    const select = await createSelect(['a', 'b']);
    const labels = Array.from((select as any)._inputContent.querySelectorAll('.selection-badge-label')) as HTMLElement[];
    const map = (select as any)._selectedLabelKeys as WeakMap<HTMLElement, string>;
    expect(map.get(labels[0])).toBe('a');
    expect(map.get(labels[1])).toBe('b');
  });

  it('renders the default remove icon fallback through the presenter setIconContent effect', async () => {
    const select = await createSelect(['a']);
    const removeIcon = (select as any)._inputContent.querySelector('[part="chip-remove-icon"]') as HTMLElement;
    const fallback = removeIcon.querySelector('[data-smilodon-fallback-icon]') as HTMLElement;
    expect(fallback).not.toBeNull();
    expect(fallback.textContent).toBe('×');
  });

  it('relocates focus via the presenter active-badge query when the focused chip is removed', async () => {
    const select = await createSelect(['a', 'b']);
    const chipsBefore = chips(select);
    const alphaRemove = chipsBefore[0].querySelector<HTMLButtonElement>('[part="chip-remove"]')!;
    alphaRemove.focus();
    // Removing the first chip must move focus to a surviving chip's remove
    // control (path exercised through _getActiveChipBadges/_getActiveChipRemoveButtons).
    alphaRemove.click();
    await Promise.resolve();
    const active = (select as any)._shadow.activeElement as HTMLElement | null;
    expect(active).not.toBe(alphaRemove);
    expect(active?.getAttribute('part')).toBe('chip-remove');
  });

  it('preserves chip node identity and canonical order through a projection that normalizes selection order', async () => {
    const select = await createSelect(['a', 'b']);
    const [alpha, beta] = chips(select);
    // Selection order is normalized by the engine; chip nodes must be reused
    // in place (identity preserved) and reflect the canonical projection order.
    await select.setSelectedValues(['b', 'a']);
    const after = chips(select);
    expect(after).toEqual([alpha, beta]);
    expect(after.map((c) => c.querySelector('.selection-badge-label')!.textContent)).toEqual(['Alpha', 'Beta']);
  });

  it('keeps the placeholder hidden until the final chip exit completes', async () => {
    const select = await createSelect(['a']);
    const [alpha] = chips(select);
    const exit = stubDeclaredExit(alpha, 400);

    await select.setSelectedValues([]);
    // Exiting chip still present: placeholder must remain suppressed.
    expect((select as any)._input.placeholder).toBe('');
    expect(alpha.isConnected).toBe(true);

    (exit.animation as { playState: string }).playState = 'finished';
    exit.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect((select as any)._input.placeholder).toBe('Choose a product');
    exit.restore();
  });
});
