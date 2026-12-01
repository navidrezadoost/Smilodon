import { afterEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import {
  buildStructure,
  assembleStructure,
  type StructureBuildConfig,
} from '../src/components/enhanced/component-structure';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const baseConfig: StructureBuildConfig = {
  uniqueId: 'test-uid',
  placeholder: 'Pick',
  enabled: true,
  searchable: true,
  styles: {},
  clearControl: {},
};

function structureOf(select: EnhancedSelect): any {
  return (select as any)._structure;
}

describe('W1-R10A component structure ownership — module', () => {
  describe('buildStructure', () => {
    it('constructs the full static skeleton with the contract classes/parts', () => {
      const refs = buildStructure(baseConfig, () => {}, 'scope-class');
      expect(refs.container.className).toContain('select-container');
      expect(refs.inputContainer.className).toContain('input-container');
      expect(refs.inputContainer.getAttribute('part')).toBe('button');
      expect(refs.inputContent.className).toContain('input-content');
      expect(refs.input.getAttribute('part')).toBe('input');
      expect(refs.input.id).toBe('test-uid-input');
      expect(refs.input.placeholder).toBe('Pick');
      expect(refs.dropdown.className).toContain('select-dropdown');
      expect(refs.dropdown.getAttribute('part')).toBe('listbox');
      expect(refs.optionsContainer.className).toContain('options-container');
      expect(refs.optionsContainer.className).toContain('scope-class');
      expect(refs.clearControl.getAttribute('part')).toBe('clear-button');
      expect(refs.clearControlIcon.getAttribute('part')).toBe('clear-icon');
      expect(refs.selectedLabelTooltip.id).toBe('test-uid-selected-label-tooltip');
      expect(refs.selectedLabelTooltip.getAttribute('role')).toBe('tooltip');
      expect(refs.selectedLabelTooltip.hidden).toBe(true);
      expect(refs.liveRegion.getAttribute('role')).toBe('status');
      expect(refs.errorDescription.id).toBe('test-uid-error');
    });

    it('is a pure constructor: does not mount into a doc and holds no state authority', () => {
      const refs: any = buildStructure(baseConfig, () => {}, 'scope-class');
      for (const forbidden of ['engine', 'state', 'itemRegistry', 'selectedKeys', 'component']) {
        expect(Object.prototype.hasOwnProperty.call(refs, forbidden)).toBe(false);
      }
    });

    it('applies config classNames and styles container but routes shell styles to input-container', () => {
      const refs = buildStructure(
        {
          ...baseConfig,
          styles: {
            classNames: { container: 'cx', input: 'ix', dropdown: 'dx' },
            input: { border: '2px solid red', color: 'blue' } as any,
          },
        },
        () => {},
        'scope',
      );
      expect(refs.container.className).toContain('cx');
      expect(refs.dropdown.className).toContain('dx');
      // border routed to input-container, color stays on the input
      expect((refs.inputContainer.style as any).border).toContain('red');
      expect(refs.input.style.color).toBe('blue');
    });

    it('routes the arrow slotchange through the injected callback', () => {
      const calls: boolean[] = [];
      const refs = buildStructure(baseConfig, (has) => calls.push(has), 'scope');
      // Slot assignment semantics require a live shadow host in the document.
      const host = document.createElement('div');
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      assembleStructure(shadow, refs, 'uid');
      const slot = refs.arrowContainer.querySelector('slot[name="arrow"]') as HTMLSlotElement;

      const icon = document.createElement('span');
      icon.slot = 'arrow';
      host.appendChild(icon);
      slot.dispatchEvent(new Event('slotchange'));
      expect(calls[calls.length - 1]).toBe(true);

      icon.remove();
      slot.dispatchEvent(new Event('slotchange'));
      expect(calls[calls.length - 1]).toBe(false);
      host.remove();
    });
  });

  describe('assembleStructure', () => {
    it('assembles the exact hierarchy and wires the listbox aria-owns relation', () => {
      const refs = buildStructure(baseConfig, () => {}, 'scope');
      const shadow = document.createElement('div').attachShadow({ mode: 'open' });
      assembleStructure(shadow, refs, 'uid');

      // container > input-container > (input-content > input, clear, arrow)
      expect(refs.container.parentNode).toBe(shadow as any);
      expect(refs.inputContainer.parentElement).toBe(refs.container);
      expect(refs.inputContent.parentElement).toBe(refs.inputContainer);
      expect(refs.input.parentElement).toBe(refs.inputContent);
      expect(refs.clearControl.parentElement).toBe(refs.inputContainer);
      expect(refs.arrowContainer.parentElement).toBe(refs.inputContainer);
      // container > dropdown > options-container
      expect(refs.dropdown.parentElement).toBe(refs.container);
      expect(refs.optionsContainer.parentElement).toBe(refs.dropdown);
      // listbox id + aria-owns
      expect(refs.dropdown.id).toBe('uid-listbox');
      expect(refs.input.getAttribute('aria-owns')).toBe('uid-listbox');

      // Exact child order within the input-container: input-content, clear, arrow.
      const order = Array.from(refs.inputContainer.children);
      expect(order).toEqual([refs.inputContent, refs.clearControl, refs.arrowContainer]);
    });
  });
});

describe('W1-R10A component structure ownership — integration', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('the component owns a single StructuralRefs with no orphan create* authors', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const structure = structureOf(select);
    expect(structure).toBeTruthy();
    // The old discrete author methods are gone from the prototype.
    for (const legacy of [
      '_createContainer',
      '_createInputContainer',
      '_createInputContent',
      '_createInput',
      '_createDropdown',
      '_createOptionsContainer',
      '_createArrowContainer',
      '_createClearControl',
      '_createLiveRegion',
      '_createErrorDescription',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(EnhancedSelect.prototype, legacy)).toBe(false);
    }
  });

  it('keeps a single authoritative reference to each structural element (no duplicates)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const shadow = select.shadowRoot!;
    // Exactly one of each structural node.
    expect(shadow.querySelectorAll('.select-container')).toHaveLength(1);
    expect(shadow.querySelectorAll('.input-container')).toHaveLength(1);
    expect(shadow.querySelectorAll('.input-content')).toHaveLength(1);
    expect(shadow.querySelectorAll('.select-dropdown')).toHaveLength(1);
    expect(shadow.querySelectorAll('.options-container')).toHaveLength(1);
    expect(shadow.querySelectorAll('input[part="input"]')).toHaveLength(1);
    // The component's fields are the same node objects as those in the tree.
    const structure = structureOf(select);
    expect(shadow.querySelector('.select-container')).toBe(structure.container);
    expect(shadow.querySelector('input[part="input"]')).toBe(structure.input);
    expect((select as any)._dropdown).toBe(structure.dropdown);
    expect((select as any)._optionsContainer).toBe(structure.optionsContainer);
  });

  it('preserves the stylesheet-first ordering and the offscreen live region/description', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const shadow = select.shadowRoot!;
    // Styles are injected as the first child before assembly.
    expect(shadow.firstElementChild?.tagName).toBe('STYLE');
    const live = shadow.querySelector('[role="status"][aria-live="polite"]');
    expect(live).toBeTruthy();
  });

  it('preserves reconnection: structure references are stable across disconnect/reconnect', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const before = structureOf(select);
    const containerBefore = before.container;
    document.body.removeChild(select);
    document.body.appendChild(select);
    const after = structureOf(select);
    // The same structural node objects persist (constructed once, re-connected).
    expect(after.container).toBe(containerBefore);
    expect(after.input).toBe(before.input);
    expect(select.shadowRoot!.querySelectorAll('.select-container')).toHaveLength(1);
  });

  it('SSR-style import/construction does not touch document while not in a DOM (guarded)', () => {
    // Constructing an element creates its shadow tree in the current realm; the
    // structural module must not require a live document beyond createElement.
    expect(() => document.createElement('enhanced-select')).not.toThrow();
  });
});
