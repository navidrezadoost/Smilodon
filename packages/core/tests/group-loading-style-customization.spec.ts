import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

describe('grouped, option, and loading presentation hooks', () => {
  const instances: EnhancedSelect[] = [];

  afterEach(() => {
    instances.splice(0).forEach((instance) => instance.remove());
    vi.unstubAllGlobals();
  });

  function createSelect(): EnhancedSelect {
    const instance = document.createElement('enhanced-select') as EnhancedSelect;
    instances.push(instance);
    document.body.append(instance);
    return instance;
  }

  it('maps group, option, and shared loader styles to runtime CSS tokens', () => {
    const select = createSelect();
    select.updateConfig({
      styles: {
        groupHeader: { position: 'relative', top: '4px', zIndex: 240 },
        option: { zIndex: 18 },
        loader: { color: 'rgb(1, 2, 3)', padding: '9px', gap: '5px' },
      },
    });

    expect(select.style.getPropertyValue('--select-group-header-position')).toBe('relative');
    expect(select.style.getPropertyValue('--select-group-header-top')).toBe('4px');
    expect(select.style.getPropertyValue('--select-group-header-z-index')).toBe('240');
    expect(select.style.getPropertyValue('--select-option-z-index')).toBe('18');
    expect(select.style.getPropertyValue('--select-loader-color')).toBe('rgb(1, 2, 3)');
    expect(select.style.getPropertyValue('--select-loader-padding')).toBe('9px');
    expect(select.style.getPropertyValue('--select-loader-gap')).toBe('5px');
  });

  it('applies loader styles and class names to the busy bucket and reconciles runtime updates', () => {
    const select = createSelect();
    select.updateConfig({
      styles: {
        loader: { color: 'rgb(1, 2, 3)' },
        classNames: { loader: 'loader-custom initial-loader' },
      },
    });

    (select as any)._setBusy(true);
    let bucket = select.shadowRoot?.querySelector<HTMLElement>('.busy-bucket') as HTMLElement;
    expect(bucket.getAttribute('role')).toBe('status');
    expect(bucket.getAttribute('aria-live')).toBe('polite');
    expect(bucket.classList.contains('loader-custom')).toBe(true);
    expect(bucket.querySelector('[part="loading-spinner"]')).not.toBeNull();
    expect(bucket.querySelector('[part="loading-message"]')?.textContent).toBe('Loading...');

    select.updateConfig({
      styles: {
        loader: { color: 'rgb(4, 5, 6)' },
        classNames: { loader: 'loader-custom updated-loader' },
      },
    });
    bucket = select.shadowRoot?.querySelector<HTMLElement>('.busy-bucket') as HTMLElement;
    expect(select.style.getPropertyValue('--select-loader-color')).toBe('rgb(4, 5, 6)');
    expect(bucket.classList.contains('initial-loader')).toBe(false);
    expect(bucket.classList.contains('updated-loader')).toBe(true);
  });

  it('creates an accessible searching status with independent spinner and message parts', () => {
    const select = createSelect();
    select.updateConfig({
      searchingMessage: 'Looking through the catalog…',
      styles: { classNames: { loader: 'searching-loader' } },
    });

    const searching = (select as any)._createSearchingState() as HTMLElement;
    expect(searching.getAttribute('part')?.split(/\s+/)).toEqual(['loading', 'searching']);
    expect(searching.getAttribute('role')).toBe('status');
    expect(searching.getAttribute('aria-live')).toBe('polite');
    expect(searching.querySelector('[part="searching-spinner"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(searching.querySelector('[part="searching-message"]')?.textContent).toBe('Looking through the catalog…');
    expect(searching.classList.contains('searching-loader')).toBe(true);
  });

  it('exposes the manual load-more container and button parts with a configurable label', () => {
    const select = createSelect();
    select.updateConfig({ loadMore: { enabled: true, label: 'Fetch the next page' } });
    (select as any)._addLoadMoreTrigger();

    const container = select.shadowRoot?.querySelector('[part="load-more-container"]');
    const button = container?.querySelector<HTMLButtonElement>('[part="load-more-button"]');
    expect(button?.textContent).toBe('Fetch the next page');
    expect(button?.tagName).toBe('BUTTON');
    expect(button?.tabIndex).toBe(0);
  });

  it('keeps the automatic infinite-scroll sentinel invisible and separate from the manual action', () => {
    const observedTargets: Element[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      observe(target: Element) { observedTargets.push(target); }
      unobserve() {}
      disconnect() {}
    });
    const select = createSelect();
    select.updateConfig({ infiniteScroll: { enabled: true } });
    (select as any)._addLoadMoreTrigger();

    const sentinel = select.shadowRoot?.querySelector<HTMLElement>('.infinite-scroll-sentinel');
    expect(sentinel?.style.opacity).toBe('0');
    expect(sentinel?.getAttribute('aria-hidden')).toBe('true');
    expect(select.shadowRoot?.querySelector('[part="load-more-container"]')).not.toBeNull();
    expect(observedTargets).toContain(sentinel);
  });
});
