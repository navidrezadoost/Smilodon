import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { CustomOptionRealizer } from '../src/components/enhanced/custom-option-realizer';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const items = [
  { id: 'one', value: 'one', label: 'First' },
  { id: 'two', value: 'two', label: 'Second' },
];

function optionByIndex(select: EnhancedSelect, index: number): HTMLElement {
  const node = select.shadowRoot!.querySelector<HTMLElement>(`[data-index="${index}"]`);
  expect(node).toBeTruthy();
  return node!;
}

function down(select: EnhancedSelect): void {
  select.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
}

function realizerOf(select: EnhancedSelect): CustomOptionRealizer {
  return (select as any)._customOptions as CustomOptionRealizer;
}

describe('W1-R7 custom option realizer ownership', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => select.remove());

  it('is a single CustomOptionRealizer and the component no longer owns the per-element WeakMaps', () => {
    const realizer = realizerOf(select);
    expect(realizer).toBeInstanceOf(CustomOptionRealizer);

    // Component no longer holds the per-element bookkeeping fields directly.
    for (const field of [
      '_customOptionBoundElements',
      '_customOptionManagedActiveClasses',
      '_customOptionNormalizedIds',
      '_customOptionNormalizedLabels',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(select, field)).toBe(false);
    }

    // The realizer owns them (instance fields).
    const own = Object.getOwnPropertyNames(realizer);
    for (const field of ['boundElements', 'managedActiveClasses', 'normalizedIds', 'normalizedLabels']) {
      expect(own).toContain(field);
    }
  });

  it('holds no selection/active/registry/engine authority', () => {
    const realizer: any = realizerOf(select);
    for (const forbidden of ['engine', 'state', 'itemRegistry', 'selectedKeys', 'activeKey', 'renderPlan']) {
      expect(Object.prototype.hasOwnProperty.call(realizer, forbidden)).toBe(false);
    }
  });
});

describe('W1-R7 custom option normalization preservation', () => {
  let select: EnhancedSelect;
  let cached: Map<string, HTMLElement>;

  beforeEach(() => {
    cached = new Map();
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.optionRenderer = (item) => {
      const record = item as (typeof items)[number];
      let el = cached.get(record.id);
      if (!el) {
        el = document.createElement('div');
        el.textContent = record.label;
        cached.set(record.id, el);
      }
      return el;
    };
    select.setItems(items);
  });

  afterEach(() => select.remove());

  it('applies part, namespaced/legacy classes and the data-attribute contract', () => {
    const el = optionByIndex(select, 0);
    expect(el.getAttribute('part')).toBe('option');
    expect(el.classList.contains('smilodon-option')).toBe(true);
    expect(el.classList.contains('option')).toBe(true);
    expect(el.hasAttribute('data-selectable')).toBe(true);
    expect(el.hasAttribute('data-sm-selectable')).toBe(true);
    expect(el.dataset.index).toBe('0');
    expect(el.dataset.value).toBe('one');
    expect(el.dataset.smIndex).toBe('0');
    expect(el.dataset.smValue).toBe('one');
    expect(el.tabIndex).toBe(-1);
  });

  it('generates a component id but preserves a renderer-supplied id', () => {
    const generated = optionByIndex(select, 0);
    expect(generated.id.length).toBeGreaterThan(0);

    // A renderer that supplies its own id must keep it across normalization.
    cached.clear();
    select.optionRenderer = (item) => {
      const record = item as (typeof items)[number];
      let el = cached.get(record.id);
      if (!el) {
        el = document.createElement('div');
        el.id = `custom-${record.id}`;
        el.textContent = record.label;
        cached.set(record.id, el);
      }
      return el;
    };
    select.setItems(items.slice());
    expect(optionByIndex(select, 0).id).toBe('custom-one');
  });

  it('sets aria-label from the item label and demotes nested focusables', () => {
    cached.clear();
    select.optionRenderer = (item) => {
      const record = item as (typeof items)[number];
      const el = document.createElement('div');
      el.innerHTML = `<button>${record.label}</button>`;
      return el;
    };
    select.setItems(items);
    const el = optionByIndex(select, 0);
    expect(el.getAttribute('aria-label')).toBe('First');
    const nested = el.querySelector('button')!;
    expect(nested.tabIndex).toBe(-1);
    expect(nested.getAttribute('role')).toBe('presentation');
  });

  it('applies selected state classes via normalizeElement on re-render (internal selected branch)', () => {
    select.setSelectedValues(['one']);
    // Force a re-render that reuses the cached element and re-normalizes it with
    // selected=true, isolating the internal selected-class branch.
    select.setItems(items.slice());
    const el = optionByIndex(select, 0);
    expect(el.classList.contains('smilodon-option--selected')).toBe(true);
    expect(el.dataset.smState?.includes('selected') ?? false).toBe(true);

    const other = optionByIndex(select, 1);
    expect(other.classList.contains('smilodon-option--selected')).toBe(false);
    expect(other.dataset.smState?.includes('selected') ?? false).toBe(false);
  });

  it('applies active classes via normalizeElement when an active option is re-rendered (internal active branch)', () => {
    select.open();
    down(select);
    // Leave index 0 active, then re-render so normalizeElement runs with
    // active=true — isolating the internal syncActiveClasses call made inside
    // normalizeElement (the keyboard-only path uses the external delegate).
    select.setItems(items.slice());
    const activeEl = select.shadowRoot!.querySelector<HTMLElement>('[data-index="0"]')!;
    expect(activeEl.classList.contains('smilodon-option--active')).toBe(true);
    expect(activeEl.dataset.smState?.includes('active') ?? false).toBe(true);
  });

  it('synchronizes active classes on keyboard navigation (delegated syncActiveClasses)', () => {
    select.open();
    down(select);
    const first = optionByIndex(select, 0);
    expect(first.classList.contains('smilodon-option--active')).toBe(true);
    expect(first.dataset.smState?.includes('active') ?? false).toBe(true);

    down(select);
    expect(first.classList.contains('smilodon-option--active')).toBe(false);
    expect(first.classList.contains('active')).toBe(false);
    expect(first.dataset.smState?.includes('active') ?? false).toBe(false);
  });
});

/**
 * Direct unit probes against the realizer with mock deps. These isolate the
 * internal normalizeElement selected/active branches without going through the
 * component's external active-sync path (which would otherwise pre-set classes
 * and mask a missing internal branch).
 */
describe('W1-R7 custom option realizer unit branches', () => {
  function mkMeta(over: Partial<import('../src/components/enhanced/custom-option-realizer').CustomOptionMeta> = {}) {
    return {
      index: 0,
      value: 'v',
      label: 'L',
      selected: false,
      active: false,
      disabled: false,
      disabledBehavior: { selectable: false, hoverable: false, focusable: false },
      id: 'opt-0',
      ...over,
    };
  }

  it('adds selected classes and smState=selected when meta.selected (internal branch)', () => {
    const realizer = new CustomOptionRealizer({ classMap: () => undefined, classNames: () => undefined });
    const el = realizer.normalizeElement(document.createElement('div'), mkMeta({ selected: true }));
    expect(el.classList.contains('smilodon-option--selected')).toBe(true);
    // classMap/default aliases from `selectedClasses` (the mutated line).
    expect(el.classList.contains('selected')).toBe(true);
    expect(el.classList.contains('sm-selected')).toBe(true);
    expect(el.dataset.smState?.includes('selected') ?? false).toBe(true);

    const notSel = realizer.normalizeElement(document.createElement('div'), mkMeta({ selected: false }));
    expect(notSel.classList.contains('smilodon-option--selected')).toBe(false);
    expect(notSel.classList.contains('selected')).toBe(false);
    expect(notSel.classList.contains('sm-selected')).toBe(false);
    expect(notSel.dataset.smState?.includes('selected') ?? false).toBe(false);
  });

  it('adds active classes and smState=active when meta.active (internal syncActiveClasses branch)', () => {
    const realizer = new CustomOptionRealizer({ classMap: () => undefined, classNames: () => undefined });
    const el = realizer.normalizeElement(document.createElement('div'), mkMeta({ active: true }));
    expect(el.classList.contains('smilodon-option--active')).toBe(true);
    expect(el.dataset.smState?.includes('active') ?? false).toBe(true);

    const notActive = realizer.normalizeElement(document.createElement('div'), mkMeta({ active: false }));
    expect(notActive.classList.contains('smilodon-option--active')).toBe(false);
    expect(notActive.dataset.smState?.includes('active') ?? false).toBe(false);
  });
});
