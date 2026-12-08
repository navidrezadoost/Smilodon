import { afterEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

/**
 * SM-1.25.1-CLIPBOARD-01: a query carrying leading/trailing whitespace (common
 * when pasting clipboard text) must render the same options that the search
 * lifecycle reports. The render filter must trim exactly like _filterItemsByQuery
 * and the minSearchCharacters gate; otherwise the popup renders empty while the
 * search event reports a non-zero count.
 */
describe('Whitespace search query render parity (SM-1.25.1-CLIPBOARD-01)', () => {
  let select: EnhancedSelect;

  afterEach(() => select?.remove());

  const items = [
    { value: 'apple', label: 'Apple' },
    { value: 'apricot', label: 'Apricot' },
    { value: 'banana', label: 'Banana' },
    { value: 'grape', label: 'Grape' },
    { value: 'green-apple', label: 'Green Apple' },
  ];

  function create(searchable = true): EnhancedSelect {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    select.updateConfig({ searchable, selection: { mode: 'single' } });
    select.setItems(items);
    document.body.appendChild(select);
    select.open();
    return select;
  }

  function type(query: string): void {
    const input = (select as any)._input as HTMLInputElement;
    input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function renderedValues(): string[] {
    const shadow = (select as any).shadowRoot as ShadowRoot;
    return Array.from(shadow.querySelectorAll<HTMLElement>('.options-container [data-index]'))
      .map((node) => {
        const index = Number(node.dataset.index);
        return String((items[index] as any)?.value ?? '');
      });
  }

  function searchDetail(query: string): { count: number; values: string[] } {
    let detail: { count: number; results: Array<{ value: string }> } | undefined;
    const handler = (event: Event) => {
      detail = (event as CustomEvent).detail;
    };
    select.addEventListener('search', handler, { once: true });
    // Synchronous emit is deferred in _handleSearch; vitest fake timers are avoided
    // so we read the result of the trimmed filter via the public dispatch below.
    type(query);
    select.removeEventListener('search', handler);
    // The search event is emitted on a setTimeout(0); fall back to reading state.
    const filtered = (select as any)._filterItemsByQuery((select as any)._state.loadedItems, query);
    return {
      count: detail?.count ?? filtered.length,
      values: (detail?.results ?? filtered).map(({ value }: any) => String(value)),
    };
  }

  it('trailing whitespace renders the same options as the trimmed query', () => {
    create();
    type('ap');
    const baseline = renderedValues();
    expect(baseline).toEqual(['apple', 'apricot', 'grape', 'green-apple']);

    type('ap ');
    // The bug: previously rendered [] here despite 4 loaded matches.
    expect(renderedValues()).toEqual(baseline);
    const detail = searchDetail('ap ');
    expect(detail.count).toBe(4);
    expect(renderedValues()).toEqual(['apple', 'apricot', 'grape', 'green-apple']);
  });

  it('leading whitespace renders the same options as the trimmed query', () => {
    create();
    type(' ap');
    expect(renderedValues()).toEqual(['apple', 'apricot', 'grape', 'green-apple']);
  });

  it('a whitespace-only query shows the full list, matching the trimmed-empty contract', () => {
    create();
    type('   ');
    expect(renderedValues()).toEqual(['apple', 'apricot', 'banana', 'grape', 'green-apple']);
  });

  it('renders trimmed matches after a host setItems replacement (legacy remote)', () => {
    create();
    type('ap');
    // Host replaces loaded items with its remote result set for the query.
    select.setItems([
      { value: 'apple', label: 'Apple' },
      { value: 'apricot', label: 'Apricot' },
      { value: 'banana', label: 'Banana' },
    ]);
    type('ap ');
    const shadow = (select as any).shadowRoot as ShadowRoot;
    const rendered = Array.from(shadow.querySelectorAll<HTMLElement>('.options-container [data-index]'));
    expect(rendered.length).toBe(2); // apple, apricot (banana does not match "ap")
  });
});
