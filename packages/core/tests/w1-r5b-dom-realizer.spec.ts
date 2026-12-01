/**
 * W1-R5B — DomRealizer unit tests.
 *
 * Verifies the narrow DOM realization boundary: group header normalization
 * (default + renderer + misuse fallback) and built-in option decoration
 * (part/dir/dataset/state classes). No interaction wiring is bound here.
 */
import { describe, expect, it, vi } from 'vitest';
import { buildGroupHeader, decorateBuiltInOption } from '../src/components/enhanced/dom-realizer';

describe('buildGroupHeader', () => {
  it('default header carries label, class, part, presentation role', () => {
    const header = buildGroupHeader({ label: 'Fruits', options: [] }, 0);
    expect(header.tagName).toBe('DIV');
    expect(header.textContent).toBe('Fruits');
    expect(header.classList.contains('group-header')).toBe(true);
    expect(header.getAttribute('part')).toBe('group-header');
    expect(header.getAttribute('role')).toBe('presentation');
  });

  it('applies custom class names', () => {
    const header = buildGroupHeader({ label: 'G', options: [] }, 0, { customClassName: 'a  b c' });
    expect(header.classList.contains('a')).toBe(true);
    expect(header.classList.contains('b')).toBe(true);
    expect(header.classList.contains('c')).toBe(true);
    // blank tokens filtered
    expect(Array.from(header.classList).some((c) => c === '')).toBe(false);
  });

  it('respects a renderer-supplied role', () => {
    const renderer = vi.fn((group: { label: string }) => {
      const el = document.createElement('h3');
      el.textContent = group.label;
      el.setAttribute('role', 'heading');
      return el;
    });
    const header = buildGroupHeader({ label: 'G', options: [] }, 2, { renderer });
    expect(header.tagName).toBe('H3');
    expect(renderer).toHaveBeenCalledWith({ label: 'G', options: [] }, 2);
    expect(header.getAttribute('role')).toBe('heading');
    expect(header.getAttribute('part')).toBe('group-header');
    expect(header.classList.contains('group-header')).toBe(true);
  });

  it('falls back to a default header when the renderer returns a non-HTMLElement', () => {
    const renderer = vi.fn(() => null as any);
    const header = buildGroupHeader({ label: 'Safe', options: [] }, 0, { renderer });
    expect(header.tagName).toBe('DIV');
    expect(header.textContent).toBe('Safe');
    expect(header.getAttribute('part')).toBe('group-header');
  });
});

describe('decorateBuiltInOption', () => {
  function makeOption(): HTMLElement {
    return document.createElement('div');
  }

  it('applies config class names, dir, part, and data contract', () => {
    const option = makeOption();
    decorateBuiltInOption(option, {
      index: 3,
      value: 'v3',
      optionClassName: 'opt',
      selectedOptionClassName: 'sel',
      activeOptionClassName: 'act',
      disabledOptionClassName: 'dis',
      direction: 'rtl',
      selected: true,
      active: true,
      disabled: true,
    });
    expect(option.classList.contains('opt')).toBe(true);
    expect(option.classList.contains('sel')).toBe(true);
    expect(option.classList.contains('act')).toBe(true);
    expect(option.classList.contains('dis')).toBe(true);
    expect(option.getAttribute('dir')).toBe('rtl');
    expect(option.getAttribute('part')).toBe('option');
    expect(option.dataset.index).toBe('3');
    expect(option.dataset.value).toBe('v3');
    expect(option.dataset.smIndex).toBe('3');
    expect(option.dataset.smValue).toBe('v3');
    expect(option.hasAttribute('data-sm-selectable')).toBe(true);
  });

  it('omits state classes for unselected/inactive/enabled', () => {
    const option = makeOption();
    decorateBuiltInOption(option, {
      index: 0,
      value: 'v',
      selectedOptionClassName: 'sel',
      activeOptionClassName: 'act',
      disabledOptionClassName: 'dis',
      selected: false,
      active: false,
      disabled: false,
    });
    expect(option.classList.contains('sel')).toBe(false);
    expect(option.classList.contains('act')).toBe(false);
    expect(option.classList.contains('dis')).toBe(false);
    expect(option.getAttribute('dir')).toBe('ltr'); // default
  });

  it('does not set smValue when value is null', () => {
    const option = makeOption();
    decorateBuiltInOption(option, {
      index: 1, value: null, selected: false, active: false, disabled: false,
    });
    expect(option.dataset.smValue).toBeUndefined();
    expect(option.dataset.value).toBe('null'); // String(null)
  });

  it('does not bind any click/remove listeners', () => {
    const option = makeOption();
    const spy = vi.spyOn(option, 'addEventListener');
    decorateBuiltInOption(option, { index: 0, value: 'v', selected: false, active: false, disabled: false });
    expect(spy).not.toHaveBeenCalled();
  });
});
