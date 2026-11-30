/**
 * W1-R4B — Popup presentation & accessibility execution ownership.
 *
 * These tests pin the ownership boundary established by extracting
 * `PopupPresentation` out of EnhancedSelect. They assert *behavior* (DOM
 * presentation lifecycle, ARIA interactivity timing, resource cleanup,
 * stale-safe completion, reduced-motion handling) — never the internal shape
 * of the subsystem's private methods.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { PopupPresentation } from '../src/platform/web/popup-presentation';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

function makeSelect(): EnhancedSelect {
  const select = document.createElement('enhanced-select') as EnhancedSelect;
  document.body.appendChild(select);
  select.setItems([
    { value: 'one', label: 'One' },
    { value: 'two', label: 'Two' },
    { value: 'three', label: 'Three' },
  ]);
  return select;
}

function dropdownOf(select: EnhancedSelect): HTMLElement {
  return select.shadowRoot!.querySelector<HTMLElement>('.select-dropdown')!;
}

function inputOf(select: EnhancedSelect): HTMLInputElement {
  return select.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
}

describe('W1-R4B popup presentation ownership', () => {
  let select: EnhancedSelect;
  let dropdown: HTMLElement;

  beforeEach(() => {
    select = makeSelect();
    dropdown = dropdownOf(select);
    // jsdom has no animation timeline; give the exit a deterministic duration.
    vi.spyOn((select as any)._popupPresentation, 'getExitDurationMs').mockReturnValue(120);
  });

  afterEach(() => {
    select.remove();
    vi.restoreAllMocks();
  });

  describe('A. Popup DOM presentational lifecycle', () => {
    it('opening makes the popup visible and interactive', () => {
      select.open();
      expect(dropdown.style.display).toBe('block');
      expect(dropdown.hasAttribute('inert')).toBe(false);
      expect(dropdown.hasAttribute('aria-hidden')).toBe(false);
      expect(dropdown.hasAttribute('data-motion')).toBe(false);
    });

    it('closing keeps the popup visible but noninteractive during the exit', () => {
      select.open();
      select.close();
      expect(dropdown.style.display).toBe('block');
      expect(dropdown.getAttribute('data-motion')).toBe('closing');
      expect(dropdown.hasAttribute('inert')).toBe(true);
      expect(dropdown.getAttribute('aria-hidden')).toBe('true');
    });

    it('a completed exit hides the popup and clears the closing marker', () => {
      select.open();
      select.close();
      dropdown.dispatchEvent(new Event('animationend', { bubbles: true }));
      expect(dropdown.style.display).toBe('none');
      expect(dropdown.hasAttribute('data-motion')).toBe(false);
    });
  });

  describe('B. ARIA/interactivity timing', () => {
    it('applies inert + aria-hidden at LOGICAL close, before any animation', () => {
      select.open();
      select.close();
      // No animationend dispatched yet, but interactivity is already off.
      expect(dropdown.hasAttribute('inert')).toBe(true);
      expect(dropdown.getAttribute('aria-hidden')).toBe('true');
    });

    it('lowers aria-expanded on the combobox at logical close', () => {
      select.open();
      expect(inputOf(select).getAttribute('aria-expanded')).toBe('true');
      select.close();
      expect(inputOf(select).getAttribute('aria-expanded')).toBe('false');
    });

    it('restores interactivity when reopened during an exit', () => {
      select.open();
      select.close();
      select.open();
      expect(dropdown.hasAttribute('inert')).toBe(false);
      expect(dropdown.hasAttribute('aria-hidden')).toBe(false);
      expect(inputOf(select).getAttribute('aria-expanded')).toBe('true');
    });
  });

  describe('C. Exit invalidation on reopen', () => {
    it('reopen cancels the pending exit; a stale animationend cannot hide it', () => {
      select.open();
      select.close();
      select.open();
      // Stale animationend from the prior close must be a no-op.
      dropdown.dispatchEvent(new Event('animationend', { bubbles: true }));
      expect(dropdown.style.display).toBe('block');
      expect(select.hasAttribute('data-open')).toBe(true);
    });

    it('a stale timer cannot hide a freshly reopened popup', async () => {
      vi.spyOn((select as any)._popupPresentation, 'getExitDurationMs').mockReturnValue(10);
      select.open();
      select.close();
      select.open();
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(dropdown.style.display).toBe('block');
    });
  });

  describe('D. Descendant / composite animation safety', () => {
    it('ignores animationend bubbling from descendants', () => {
      select.open();
      select.close();
      const child = document.createElement('div');
      dropdown.appendChild(child);
      child.dispatchEvent(new Event('animationend', { bubbles: true }));
      expect(dropdown.style.display).toBe('block');
      dropdown.dispatchEvent(new Event('animationend', { bubbles: true }));
      expect(dropdown.style.display).toBe('none');
    });
  });

  describe('E. Cleanup / idempotency', () => {
    it('repeated close during an exit does not replay the close event', () => {
      const closed = vi.fn();
      select.addEventListener('close', closed);
      select.open();
      select.close();
      select.close();
      select.close();
      expect(closed).toHaveBeenCalledTimes(1);
    });

    it('disconnect leaves no visible exit and releases resources', () => {
      select.open();
      select.close();
      select.remove();
      expect(dropdown.style.display).toBe('none');
      expect(dropdown.hasAttribute('data-motion')).toBe(false);
      const pp: PopupPresentation = (select as any)._popupPresentation;
      expect(pp.isClean()).toBe(true);
    });

    it('reconnect then open/close cycles leave no residual exit state', () => {
      for (let i = 0; i < 3; i++) {
        select.open();
        expect(dropdown.hasAttribute('data-motion')).toBe(false);
        select.close();
        dropdown.dispatchEvent(new Event('animationend', { bubbles: true }));
        expect(dropdown.style.display).toBe('none');
      }
    });
  });

  describe('F. Cross-select sibling auto-close ordering', () => {
    it('opening a sibling closes the other first, then opens self', () => {
      const first = makeSelect();
      const firstDropdown = dropdownOf(first);
      vi.spyOn((first as any)._popupPresentation, 'getExitDurationMs').mockReturnValue(120);

      select.open();
      first.open();

      expect(select.hasAttribute('data-open')).toBe(false);
      expect(first.hasAttribute('data-open')).toBe(true);
      // The inactive one keeps its visual exit noninteractive.
      expect(dropdown.hasAttribute('inert')).toBe(true);
      expect(firstDropdown.hasAttribute('inert')).toBe(false);
      first.remove();
    });
  });
});

describe('W1-R4B reduced-motion & immediate exit', () => {
  let select: EnhancedSelect;
  let dropdown: HTMLElement;

  beforeEach(() => {
    select = makeSelect();
    dropdown = dropdownOf(select);
  });

  afterEach(() => {
    select.remove();
    vi.restoreAllMocks();
  });

  it('zero-duration exit hides immediately', () => {
    vi.spyOn((select as any)._popupPresentation, 'getExitDurationMs').mockReturnValue(0);
    select.open();
    select.close();
    expect(dropdown.style.display).toBe('none');
    expect(dropdown.hasAttribute('data-motion')).toBe(false);
    expect(dropdown.hasAttribute('inert')).toBe(true);
  });

  it('reduced-motion preference short-circuits the exit to immediate', () => {
    // No duration override: rely on the subsystem's real reduced-motion path.
    // jsdom does not implement matchMedia, so install a controllable stub.
    const original = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
    });
    try {
      select.open();
      select.close();
      expect(dropdown.style.display).toBe('none');
    } finally {
      if (original) {
        Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: original });
      }
    }
  });
});
