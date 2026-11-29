import { afterEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

describe('dropdown inline style configuration', () => {
  const selects: EnhancedSelect[] = [];

  afterEach(() => {
    selects.splice(0).forEach((select) => select.remove());
  });

  function createSelect(): EnhancedSelect {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    selects.push(select);
    document.body.append(select);
    return select;
  }

  it('updates existing dropdown styles and restores authored inline values when cleared', () => {
    const select = createSelect();
    const dropdown = (select as any)._dropdown as HTMLElement;
    dropdown.style.borderWidth = '7px';
    dropdown.style.marginTop = '11px';

    select.updateConfig({
      styles: { dropdown: { borderWidth: '3px', borderStyle: 'dashed' } },
    });

    expect(dropdown.style.borderWidth).toBe('3px');
    expect(dropdown.style.borderStyle).toBe('dashed');
    expect(dropdown.style.marginTop).toBe('11px');

    select.updateConfig({
      styles: { dropdown: { borderWidth: '', borderStyle: '' } },
    });

    expect(dropdown.style.borderWidth).toBe('7px');
    expect(dropdown.style.borderStyle).toBe('');
    expect(dropdown.style.marginTop).toBe('11px');
  });

  it('preserves an external inline edit when Core releases that property', () => {
    const select = createSelect();
    const dropdown = (select as any)._dropdown as HTMLElement;

    select.updateConfig({ styles: { dropdown: { borderColor: 'rgb(1, 2, 3)' } } });
    dropdown.style.borderColor = 'rgb(9, 8, 7)';
    select.updateConfig({ styles: { dropdown: { borderColor: '' } } });

    expect(dropdown.style.borderColor).toBe('rgb(9, 8, 7)');
  });

  it('restores authored border longhands and priorities after releasing a shorthand override', () => {
    const select = createSelect();
    const dropdown = (select as any)._dropdown as HTMLElement;
    dropdown.style.setProperty('border-width', '7px', 'important');

    select.updateConfig({ styles: { dropdown: { border: '2px dashed red' } } });
    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('2px');

    dropdown.style.setProperty('border-top-color', 'rgb(9, 8, 7)', 'important');
    select.updateConfig({ styles: { dropdown: { border: '' } } });

    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('7px');
    expect(dropdown.style.getPropertyValue('border-top-color')).toBe('rgb(9, 8, 7)');
  });

  it('restores an authored border shorthand after releasing a longhand override', () => {
    const select = createSelect();
    const dropdown = (select as any)._dropdown as HTMLElement;
    dropdown.style.setProperty('border', '5px solid blue', 'important');

    select.updateConfig({ styles: { dropdown: { borderWidth: '3px' } } });
    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('3px');

    select.updateConfig({ styles: { dropdown: { borderWidth: '' } } });

    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('5px');
    expect(dropdown.style.getPropertyValue('border-top-style')).toBe('solid');
    expect(dropdown.style.getPropertyValue('border-top-color')).not.toBe('');
  });

  it('restores the authored width when overlapping shorthand then longhand overrides are released', () => {
    const select = createSelect();
    const dropdown = (select as any)._dropdown as HTMLElement;
    dropdown.style.borderWidth = '7px';

    select.updateConfig({ styles: { dropdown: { border: '2px dashed red', borderWidth: '3px' } } });
    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('3px');

    select.updateConfig({ styles: { dropdown: { border: '', borderWidth: '3px' } } });
    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('3px');

    // An unrelated update must not replace the original authored baseline.
    select.updateConfig({ styles: { dropdown: { marginTop: '9px' } } });
    select.updateConfig({ styles: { dropdown: { borderWidth: '' } } });

    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(dropdown.style.getPropertyValue(`border-${side}-width`)).toBe('7px');
    }
    expect(dropdown.style.marginTop).toBe('9px');
  });

  it('restores the authored width when overlapping longhand then shorthand overrides are released', () => {
    const select = createSelect();
    const dropdown = (select as any)._dropdown as HTMLElement;
    dropdown.style.borderWidth = '7px';

    select.updateConfig({ styles: { dropdown: { borderWidth: '3px', border: '2px dashed red' } } });
    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('2px');

    select.updateConfig({ styles: { dropdown: { borderWidth: '', border: '2px dashed red' } } });
    expect(dropdown.style.getPropertyValue('border-top-width')).toBe('2px');

    // Preserve the rebased baseline across an unrelated runtime update.
    select.updateConfig({ styles: { dropdown: { marginTop: '9px' } } });
    select.updateConfig({ styles: { dropdown: { border: '' } } });

    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(dropdown.style.getPropertyValue(`border-${side}-width`)).toBe('7px');
    }
    expect(dropdown.style.marginTop).toBe('9px');
  });
});
