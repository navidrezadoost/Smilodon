/**
 * W1-R11B — Navigation execution ownership.
 *
 * Two layers:
 *   1. `NavigationExecutor` unit tests — verifies the stateless dispatcher routes
 *      each resolved `KeyboardIntent` to exactly the correct injected effect and
 *      treats `native-space` / `none` as inert (dispatch-only, no authority).
 *   2. End-to-end navigation scenarios (B4) — drives real `keydown`s on the public
 *      combobox input through the component, proving that delegating dispatch to
 *      the executor preserves open/move/boundary/activate/select-all/typeahead/
 *      escape/tab behavior across single/multi, searchable, disabled, empty, and
 *      page-boundary configurations.
 *
 * The end-to-end layer uses ONLY the public surface (setItems / updateConfig /
 * setSelectedValues / keydown / aria-activedescendant / getSelectedValues) so it
 * characterizes observable behavior, not internals.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { SelectOption } from '../src/components/select-option';
import {
  NavigationExecutor,
  type NavigationEffects,
  type NavigationModifiers,
} from '../src/components/enhanced/navigation-executor';
import type { KeyboardIntent } from '../src/components/enhanced/keyboard-intents';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}
if (!customElements.get('select-option')) {
  customElements.define('select-option', SelectOption);
}

// ===========================================================================
// Layer 1 — NavigationExecutor unit dispatch
// ===========================================================================

function makeEffects(): NavigationEffects & Record<string, ReturnType<typeof vi.fn>> {
  return {
    open: vi.fn(),
    move: vi.fn(),
    boundary: vi.fn(),
    activate: vi.fn(),
    selectAll: vi.fn(),
    closeEscape: vi.fn(),
    closeTab: vi.fn(),
    typeAhead: vi.fn(),
  };
}

const MODS: NavigationModifiers = { shiftKey: true, toggleKey: false };

describe('W1-R11B NavigationExecutor — dispatch unit', () => {
  it.each<[KeyboardIntent, keyof NavigationEffects]>([
    [{ type: 'open' }, 'open'],
    [{ type: 'move', delta: 1 }, 'move'],
    [{ type: 'move', delta: -10 }, 'move'],
    [{ type: 'boundary', boundary: 'first' }, 'boundary'],
    [{ type: 'boundary', boundary: 'last' }, 'boundary'],
    [{ type: 'activate' }, 'activate'],
    [{ type: 'select-all' }, 'selectAll'],
    [{ type: 'close-escape' }, 'closeEscape'],
    [{ type: 'close-tab' }, 'closeTab'],
    [{ type: 'type-ahead', char: 'x' }, 'typeAhead'],
  ])('routes %j to effects.%s and returns true', (intent, effectName) => {
    const effects = makeEffects();
    const executor = new NavigationExecutor(effects);
    const dispatched = executor.execute(intent, MODS);
    expect(dispatched).toBe(true);
    // Exactly the mapped effect fires.
    (Object.keys(effects) as Array<keyof NavigationEffects>).forEach((name) => {
      const fn = effects[name];
      if (name === effectName) expect(fn).toHaveBeenCalledTimes(1);
      else expect(fn).not.toHaveBeenCalled();
    });
  });

  it('passes the intent payload (delta / boundary / char) and modifiers through verbatim', () => {
    const effects = makeEffects();
    const executor = new NavigationExecutor(effects);
    executor.execute({ type: 'move', delta: 7 }, MODS);
    expect(effects.move).toHaveBeenCalledWith(7, MODS);
    executor.execute({ type: 'boundary', boundary: 'last' }, MODS);
    expect(effects.boundary).toHaveBeenCalledWith('last', MODS);
    executor.execute({ type: 'type-ahead', char: 'q' }, MODS);
    expect(effects.typeAhead).toHaveBeenCalledWith('q');
  });

  it.each<KeyboardIntent>([
    { type: 'native-space' },
    { type: 'dismiss-tooltip' },
    { type: 'none' },
  ])('treats %j as inert (no effects, returns false)', (intent) => {
    const effects = makeEffects();
    const executor = new NavigationExecutor(effects);
    const dispatched = executor.execute(intent, MODS);
    expect(dispatched).toBe(false);
    (Object.keys(effects) as Array<keyof NavigationEffects>).forEach((name) => {
      expect(effects[name]).not.toHaveBeenCalled();
    });
  });
});

// ===========================================================================
// Layer 2 — End-to-end navigation through the component
// ===========================================================================

type Item = { id: string; value: string; label: string; disabled?: boolean };

function mount(items: Item[], config: Record<string, unknown> = {}): EnhancedSelect {
  const el = document.createElement('enhanced-select') as EnhancedSelect;
  el.setItems(items);
  if (Object.keys(config).length > 0) el.updateConfig(config as any);
  document.body.appendChild(el);
  return el;
}

function input(el: EnhancedSelect): HTMLInputElement {
  return el.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
}

function combobox(el: EnhancedSelect): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!;
}

function key(
  el: EnhancedSelect,
  k: string,
  opts: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; target?: HTMLElement } = {},
): void {
  (opts.target ?? input(el)).dispatchEvent(
    new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      shiftKey: opts.shiftKey,
      ctrlKey: opts.ctrlKey,
      metaKey: opts.metaKey,
    }),
  );
}

function activeValue(el: EnhancedSelect): string | null {
  const ad = combobox(el).getAttribute('aria-activedescendant');
  if (!ad) return null;
  const opt = el.shadowRoot!.getElementById(ad);
  return opt ? opt.getAttribute('data-value') : null;
}

function isOpen(el: EnhancedSelect): boolean {
  return el.hasAttribute('data-open');
}

const FOUR: Item[] = [
  { id: 'a', value: 'a', label: 'Apple' },
  { id: 'b', value: 'b', label: 'Banana', disabled: true },
  { id: 'c', value: 'c', label: 'Cherry' },
  { id: 'd', value: 'd', label: 'Date' },
];

const TEN: Item[] = Array.from({ length: 12 }, (_, i) => ({
  id: `o${i}`,
  value: String(i),
  label: `Option ${i}`,
}));

describe('W1-R11B — end-to-end navigation execution', () => {
  let el: EnhancedSelect;
  afterEach(() => {
    el?.remove();
    document.body.innerHTML = '';
  });

  it('ArrowDown/ArrowUp on closed popup open it (open intent)', () => {
    el = mount(FOUR);
    key(el, 'ArrowDown');
    expect(isOpen(el)).toBe(true);
    el.remove();
    document.body.innerHTML = '';
    el = mount(FOUR);
    key(el, 'ArrowUp');
    expect(isOpen(el)).toBe(true);
  });

  it('ArrowDown skips disabled options and advances active (move intent)', () => {
    el = mount(FOUR);
    key(el, 'ArrowDown'); // open
    key(el, 'ArrowDown'); // first selectable -> a
    expect(activeValue(el)).toBe('a');
    key(el, 'ArrowDown'); // skip disabled b -> c
    expect(activeValue(el)).toBe('c');
    key(el, 'ArrowUp'); // back to a
    expect(activeValue(el)).toBe('a');
  });

  it('PageDown / PageUp move by a page of ten (move intent with delta ±10)', () => {
    el = mount(TEN);
    key(el, 'ArrowDown'); // open (no initial active)
    key(el, 'ArrowDown'); // materialize first selectable
    expect(activeValue(el)).toBe('0');
    key(el, 'PageDown');
    expect(activeValue(el)).toBe('10');
    key(el, 'PageUp');
    expect(activeValue(el)).toBe('0');
  });

  it('Home / End jump to first / last selectable (boundary intent)', () => {
    el = mount(FOUR);
    key(el, 'ArrowDown'); // open + first selectable
    key(el, 'End');
    expect(activeValue(el)).toBe('d');
    key(el, 'Home');
    expect(activeValue(el)).toBe('a');
  });

  it('Enter activates the active option and selects it (activate intent)', () => {
    el = mount(FOUR);
    key(el, 'ArrowDown'); // open
    key(el, 'ArrowDown'); // active a
    key(el, 'Enter');
    expect(el.getSelectedValues()).toEqual(['a']);
  });

  it('Escape closes the popup (close-escape intent)', () => {
    el = mount(FOUR);
    key(el, 'ArrowDown');
    expect(isOpen(el)).toBe(true);
    key(el, 'Escape');
    expect(isOpen(el)).toBe(false);
  });

  it('Tab closes an open popup (close-tab intent)', () => {
    el = mount(FOUR);
    key(el, 'ArrowDown');
    expect(isOpen(el)).toBe(true);
    key(el, 'Tab');
    expect(isOpen(el)).toBe(false);
  });

  it('type-ahead on a searchable open popup selects the first matching option', async () => {
    el = mount(FOUR, { searchable: true });
    key(el, 'ArrowDown'); // open
    await new Promise((r) => setTimeout(r, 0));
    key(el, 'c', { target: input(el) });
    key(el, 'h', { target: input(el) });
    // "ch" matches Cherry only; active descendant resolves to it.
    expect(activeValue(el)).toBe('c');
  });

  it('Ctrl/Cmd+A selects all in multi mode (select-all intent)', async () => {
    el = mount(FOUR, { selection: { mode: 'multi' } });
    await el.setSelectedValues(['a', 'c']);
    key(el, 'ArrowDown'); // open
    key(el, 'a', { ctrlKey: true });
    expect((el.getSelectedValues() as string[]).slice().sort()).toEqual(['a', 'c', 'd']);
  });

  it('Shift+ArrowDown extends a keyboard range in multi mode (move intent w/ shift)', async () => {
    el = mount(FOUR, { selection: { mode: 'multi' } });
    await el.setSelectedValues(['a']);
    key(el, 'ArrowDown'); // open + active a
    key(el, 'ArrowDown', { shiftKey: true }); // extend over disabled b to c
    expect((el.getSelectedValues() as string[]).slice().sort()).toEqual(['a', 'c']);
  });

  it('Shift+End extends a keyboard range to the last selectable in multi mode (boundary w/ shift)', async () => {
    el = mount(FOUR, { selection: { mode: 'multi' } });
    await el.setSelectedValues(['a']);
    key(el, 'ArrowDown'); // open + active a
    key(el, 'ArrowDown', { shiftKey: true }); // establish shift anchor at a, extend to c
    key(el, 'End', { shiftKey: true }); // extend a..d (over disabled b)
    expect((el.getSelectedValues() as string[]).slice().sort()).toEqual(['a', 'c', 'd']);
  });

  it('empty dataset: arrow keys open but no option becomes active', () => {
    el = mount([]);
    key(el, 'ArrowDown');
    expect(isOpen(el)).toBe(true);
    key(el, 'ArrowDown');
    expect(activeValue(el)).toBeNull();
  });
});
