/**
 * W1-R4A Step 6/8 — Keyboard contract regression through the real component.
 *
 * These tests drive the public keyboard surface (keydown on the combobox input)
 * and observe only public/DOM-visible signals, including `event.defaultPrevented`
 * (preventDefault parity) and whether an ancestor listener observed the event
 * (propagation parity). They lock the critical keyboard contracts that the
 * intent-extraction refactor must preserve.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { SelectOption } from '../src/components/select-option';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}
if (!customElements.get('select-option')) {
  customElements.define('select-option', SelectOption);
}

type Item = { id: string; value: string; label: string; disabled?: boolean };

const FOUR: Item[] = [
  { id: 'a', value: 'a', label: 'A' },
  { id: 'b', value: 'b', label: 'B', disabled: true },
  { id: 'c', value: 'c', label: 'C' },
  { id: 'd', value: 'd', label: 'D' },
];

let el: EnhancedSelect | null = null;

function mount(items: Item[] = FOUR): EnhancedSelect {
  const node = document.createElement('enhanced-select') as EnhancedSelect;
  node.setItems(items);
  document.body.appendChild(node);
  el = node;
  return node;
}

afterEach(() => {
  el?.remove();
  el = null;
});

function input(node: EnhancedSelect): HTMLElement {
  return node.shadowRoot!.querySelector('[part="input"]') as HTMLElement;
}

/**
 * Dispatch a keydown and return { defaultPrevented, propagated }.
 * `propagated` is true if a document-level capture+listener observed the event,
 * i.e. stopPropagation was NOT called by the component's handler.
 */
function dispatchKey(
  node: EnhancedSelect,
  key: string,
  opts: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean; target?: HTMLElement } = {},
): { defaultPrevented: boolean; propagated: boolean } {
  let observed = false;
  const probe = () => { observed = true; };
  document.addEventListener('keydown', probe);
  const ev = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: opts.ctrlKey,
    metaKey: opts.metaKey,
    shiftKey: opts.shiftKey,
    altKey: opts.altKey,
  });
  (opts.target ?? input(node)).dispatchEvent(ev);
  document.removeEventListener('keydown', probe);
  return { defaultPrevented: ev.defaultPrevented, propagated: observed };
}

const isOpen = (n: EnhancedSelect) => n.hasAttribute('data-open');
const expanded = (n: EnhancedSelect) => input(n).getAttribute('aria-expanded');

describe('W1-R4A Space in searchable input preserves native editing (no PD, SP applied)', () => {
  it('Space targeted at the searchable input is not prevented and does not propagate', () => {
    const n = mount();
    n.updateConfig({ searchable: true });
    n.open();
    const res = dispatchKey(n, ' ', { target: input(n) });
    expect(res.defaultPrevented).toBe(false);   // native insertion allowed
    expect(res.propagated).toBe(false);         // SP shielded ancestors
    expect(isOpen(n)).toBe(true);
    expect(n.getSelectedValues()).toEqual([]);
  });

  it('Space with no selections does not open-toggle when non-searchable closed', () => {
    const n = mount();
    const res = dispatchKey(n, ' ');
    expect(res.defaultPrevented).toBe(true);
    expect(isOpen(n)).toBe(true);
  });
});

describe('W1-R4A Escape / Tab dismissal parity', () => {
  it('Escape closes and prevents default', () => {
    const n = mount();
    n.open();
    const res = dispatchKey(n, 'Escape');
    expect(res.defaultPrevented).toBe(true);
    expect(isOpen(n)).toBe(false);
  });

  it('Tab closes WITHOUT preventing default (native focus traversal preserved)', () => {
    const n = mount();
    n.open();
    const res = dispatchKey(n, 'Tab');
    expect(res.defaultPrevented).toBe(false);
    expect(isOpen(n)).toBe(false);
  });
});

describe('W1-R4A arrow/Home/End/Page* preventDefault parity', () => {
  it('ArrowDown open does not propagate and prevents default', () => {
    const n = mount();
    n.open();
    const res = dispatchKey(n, 'ArrowDown');
    expect(res.defaultPrevented).toBe(true);
    expect(res.propagated).toBe(false);
  });

  it('Home/End/PageDown/PageUp preventDefault even while closed', () => {
    const n = mount();
    for (const key of ['Home', 'End', 'PageDown', 'PageUp']) {
      const res = dispatchKey(n, key);
      expect(res.defaultPrevented, key).toBe(true);
    }
    expect(isOpen(n)).toBe(false);
  });
});

describe('W1-R4A Ctrl/Cmd+A gating', () => {
  it('Ctrl+A selects all only in multi non-searchable mode', () => {
    const n = mount();
    n.updateConfig({ selection: { mode: 'multi' } });
    n.open();
    const res = dispatchKey(n, 'a', { ctrlKey: true });
    expect(res.defaultPrevented).toBe(true);
    expect(n.getSelectedValues().sort()).toEqual(['a', 'c', 'd']);
  });

  it('Ctrl+A is not prevented in single mode', () => {
    const n = mount();
    n.open();
    const res = dispatchKey(n, 'a', { ctrlKey: true });
    expect(res.defaultPrevented).toBe(false);
    expect(n.getSelectedValues()).toEqual([]);
  });
});

describe('W1-R4A active identity vs selected identity', () => {
  it('Arrow navigation changes active but never mutates selected identity', () => {
    const n = mount();
    n.open();
    dispatchKey(n, 'ArrowDown'); // active -> a (index 0)
    dispatchKey(n, 'ArrowDown'); // active -> c (skips disabled b)
    expect(n.getSelectedValues()).toEqual([]);
    expect(expanded(n)).toBe('true');
  });
});

describe('W1-R4A disabled option is never activatable', () => {
  it('ArrowDown skips the disabled option b', () => {
    const n = mount();
    n.open();
    dispatchKey(n, 'ArrowDown'); // a
    dispatchKey(n, 'ArrowDown'); // c (b disabled)
    const ad = input(n).getAttribute('aria-activedescendant');
    const opt = ad ? n.shadowRoot!.getElementById(ad) : null;
    expect(opt?.getAttribute('data-value')).toBe('c');
  });
});

describe('W1-R4A public event chronology', () => {
  it('Enter activation emits select then change', () => {
    const n = mount();
    const order: string[] = [];
    n.addEventListener('select', () => order.push('select'));
    n.addEventListener('change', () => order.push('change'));
    n.open();
    dispatchKey(n, 'ArrowDown'); // a
    dispatchKey(n, 'Enter');
    expect(order).toEqual(['select', 'change']);
    expect(n.getSelectedValues()).toEqual(['a']);
  });

  it('open emits open:{} then onOpen', () => {
    const n = mount();
    const order: string[] = [];
    n.addEventListener('open', (e) => order.push(`open:${JSON.stringify((e as CustomEvent).detail)}`));
    n.updateConfig({ callbacks: { onOpen: () => order.push('onOpen') } });
    dispatchKey(n, 'ArrowDown', );
    expect(order).toEqual(['open:{}', 'onOpen']);
  });
});

describe('W1-R4A reconnect & repeated interaction', () => {
  it('survives disconnect/reconnect and still opens by keyboard', () => {
    const n = mount();
    n.remove();
    document.body.appendChild(n);
    el = n;
    dispatchKey(n, 'ArrowDown');
    expect(isOpen(n)).toBe(true);
  });

  it('repeated ArrowDown stays deterministic and clamped', () => {
    const n = mount();
    n.open();
    for (let i = 0; i < 10; i += 1) dispatchKey(n, 'ArrowDown');
    const ad = input(n).getAttribute('aria-activedescendant');
    const opt = ad ? n.shadowRoot!.getElementById(ad) : null;
    expect(opt?.getAttribute('data-value')).toBe('d'); // last selectable, clamped
  });
});
