import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const items = [
  { value: 'before', label: 'Before' },
  { value: 'disabled', label: 'Disabled', disabled: true },
  { value: 'after', label: 'After' },
];

describe('disabled option click policy', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.setItems(items);
    select.open();
  });

  afterEach(() => {
    select.remove();
  });

  const clickDisabled = (target?: Element) => {
    const option = select.shadowRoot?.querySelector<HTMLElement>('[data-value="disabled"]');
    expect(option).toBeTruthy();
    (target ?? option!).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  };

  it('keeps the popup open and emits no selection or change for a blocked disabled click by default', () => {
    const selectEvent = vi.fn();
    const changeEvent = vi.fn();
    const onSelect = vi.fn();
    const onChange = vi.fn();
    select.addEventListener('select', selectEvent);
    select.addEventListener('change', changeEvent);
    select.updateConfig({ callbacks: { onSelect, onChange } });

    clickDisabled();

    expect((select as any)._state.isOpen).toBe(true);
    expect(select.getSelectedValues()).toEqual([]);
    expect(selectEvent).not.toHaveBeenCalled();
    expect(changeEvent).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('closes on a blocked disabled click only when closeOnClick is true', () => {
    select.updateConfig({ selection: { disabledOptionBehavior: { closeOnClick: true } } });
    const closeSpy = vi.spyOn(select as any, '_handleClose');

    clickDisabled();

    expect((select as any)._state.isOpen).toBe(false);
    expect(select.getSelectedValues()).toEqual([]);
    expect(closeSpy).toHaveBeenCalledWith('disabled-option-click');
  });

  it('does not select a neighboring option when a middle disabled option is clicked', () => {
    clickDisabled();
    expect(select.getSelectedValues()).toEqual([]);
    expect((select as any)._state.isOpen).toBe(true);
  });

  it('applies the same blocked-click policy to normalized custom-rendered options and nested content', () => {
    select.remove();
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.optionRenderer = (item) => {
      const nested = document.createElement('span');
      nested.className = 'nested-disabled-content';
      nested.textContent = (item as { label: string }).label;
      const wrapper = document.createElement('div');
      wrapper.append(nested);
      return wrapper;
    };
    select.updateConfig({ selection: { mode: 'multi' } });
    select.setItems(items);
    select.open();
    const nested = select.shadowRoot?.querySelector('[data-value="disabled"] .nested-disabled-content');
    expect(nested).toBeTruthy();

    clickDisabled(nested!);

    expect((select as any)._state.isOpen).toBe(true);
    expect(select.getSelectedValues()).toEqual([]);
  });

  it('preserves selectable true as an explicit opt-in to normal selection and closeOnSelect', () => {
    select.updateConfig({ selection: { disabledOptionBehavior: { selectable: true } } });

    clickDisabled();

    expect(select.getSelectedValues()).toEqual(['disabled']);
    expect((select as any)._state.isOpen).toBe(false);
  });
});
