import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { OptionRealizer } from '../src/components/enhanced/option-realizer';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const items = [
  { id: 'one', value: 'one', label: 'First' },
  { id: 'two', value: 'two', label: 'Second' },
  { id: 'three', value: 'three', label: 'Third' },
];

function realizerOf(select: EnhancedSelect): OptionRealizer {
  return (select as any)._optionRealizer as OptionRealizer;
}

describe('W1-R8 option realizer ownership', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => select.remove());

  it('is a single OptionRealizer instance on the component', () => {
    const realizer = realizerOf(select);
    expect(realizer).toBeInstanceOf(OptionRealizer);
    expect(realizerOf(select)).toBe(realizer);
  });

  it('holds no selection/active/registry/engine/scheduler authority', () => {
    const realizer: any = realizerOf(select);
    for (const forbidden of [
      'engine', 'state', 'itemRegistry', 'selectedKeys', 'activeKey',
      'renderPlan', '_renderScheduler', '_guarded', '_itemRegistry',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(realizer, forbidden)).toBe(false);
    }
    // Owns only the injected deps.
    expect(Object.getOwnPropertyNames(realizer)).toEqual(['deps']);
  });
});

describe('W1-R8 option rendering preservation (built-in path)', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.setItems(items);
  });

  afterEach(() => select.remove());

  it('renders SelectOption hosts with the data contract and generated ids', () => {
    const options = Array.from(select.shadowRoot!.querySelectorAll('[data-index]')) as HTMLElement[];
    expect(options).toHaveLength(items.length);
    const first = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    expect(first.getAttribute('part')).toBe('option');
    expect(first.dataset.value).toBe('one');
    expect(first.dataset.smIndex).toBe('0');
    expect(first.dataset.smValue).toBe('one');
    expect(first.id.length).toBeGreaterThan(0);
    // Generated id is `${uniqueId}-option-${index}` (uniqueId starts with enhanced-select-).
    expect(first.id.startsWith('enhanced-select-')).toBe(true);
    expect(first.id.endsWith('-option-0')).toBe(true);
  });

  it('reflects selected state on built-in options', () => {
    select.setSelectedValues(['two']);
    const second = select.shadowRoot!.querySelector<HTMLElement>('[data-index="1"]')!;
    expect(second.classList.contains('smilodon-option--selected')).toBe(true);
    expect(second.dataset.smState?.includes('selected') ?? false).toBe(true);
  });

  it('re-applies the active state on re-render while an active index persists (config-driven)', () => {
    select.open();
    select.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    // Re-render: the active option must be rebuilt with active=true from the
    // SelectOption config (distinct from the keyboard setActive path).
    select.setItems(items.slice());
    const first = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    expect(first.classList.contains('smilodon-option--active')).toBe(true);
    expect(first.dataset.smState?.includes('active') ?? false).toBe(true);
  });

  it('reflects the active state on built-in options across keyboard navigation', () => {
    select.open();
    const nav = (key: string) => select.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    nav('ArrowDown');
    const first = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    expect(first.classList.contains('smilodon-option--active')).toBe(true);
    nav('ArrowDown');
    expect(first.classList.contains('smilodon-option--active')).toBe(false);
    const second = select.shadowRoot!.querySelector<HTMLElement>('[data-index="1"]')!;
    expect(second.classList.contains('smilodon-option--active')).toBe(true);
  });

  it('selects on a single delegated container click (no per-option listener)', () => {
    select.open();
    const first = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    first.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    // One click → one selection (the removed native listener would double-toggle).
    expect(select.getSelectedValues()).toEqual(['one']);
  });
});

describe('W1-R8 option rendering preservation (custom renderer path)', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.optionRenderer = (item) => {
      const record = item as (typeof items)[number];
      const el = document.createElement('div');
      el.textContent = record.label;
      return el;
    };
    select.setItems(items);
  });

  afterEach(() => select.remove());

  it('delegates to the W1-R7 realizer (part/classes/data still applied)', () => {
    const first = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    expect(first.getAttribute('part')).toBe('option');
    expect(first.classList.contains('smilodon-option')).toBe(true);
    expect(first.dataset.smIndex).toBe('0');
    expect(first.getAttribute('dir')).toBe('ltr');
  });
});

describe('W1-R8 optionRemove wiring', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.updateConfig({ selection: { mode: 'multi', showRemoveButton: true } });
    select.setItems(items);
  });

  afterEach(() => select.remove());

  it('routes optionRemove to the component remove handler with the detail index', () => {
    const spy = vi.spyOn(select as any, '_handleOptionRemove');
    const first = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    first.dispatchEvent(new CustomEvent('optionRemove', { bubbles: true, detail: { index: 2 } }));
    expect(spy).toHaveBeenCalledWith(2);
  });
});
