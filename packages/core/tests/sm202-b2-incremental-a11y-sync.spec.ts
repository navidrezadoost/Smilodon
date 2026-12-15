/**
 * SM-202 B2 — per-chunk accessibility sync must not be quadratic.
 *
 * The chunked cold-render path (flat, ungrouped, virtualize enabled, >300
 * filtered items) renders in 80-row chunks. Before this change each chunk
 * called `_syncRenderedOptionAccessibility()`, which re-scanned every mounted
 * `[data-index]` row and re-applied option ARIA (`role`, `aria-selected`,
 * `aria-disabled`) to *all* mounted keys — so the total ARIA work grows as
 * O(N²/chunk) and a given row is re-synced once per later chunk.
 *
 * The observable invariant tested here is that a realized row's option-ARIA
 * write count does not grow with the number of chunks that follow it, while
 * the end state (role/aria-selected/aria-disabled on every row) stays
 * identical to the baseline.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const OPTION_ARIA_ATTRIBUTES = new Set(['role', 'aria-selected', 'aria-disabled']);

function makeItems(count: number): Array<{ value: string; label: string; disabled?: boolean }> {
  return Array.from({ length: count }, (_, i) => ({
    value: `value-${i}`,
    label: `Option ${i}`,
    disabled: i === 4,
  }));
}

function optionNodes(select: EnhancedSelect): HTMLElement[] {
  return Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[part="option"]'));
}

function waitFor(predicate: () => boolean, timeout = 5000): Promise<void> {
  return vi.waitFor(() => expect(predicate()).toBe(true), { timeout });
}

/**
 * Count option-ARIA attribute writes per realized row while a full chunked
 * render runs to completion, and return the final mounted rows.
 */
async function measureAriaWritesPerRow(select: EnhancedSelect, count: number): Promise<{
  rows: HTMLElement[];
  writesByRow: Map<Element, number>;
}> {
  const writesByRow = new Map<Element, number>();
  const originalSetAttribute = Element.prototype.setAttribute;
  const spy = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
    this: Element,
    name: string,
    value: string,
  ) {
    if (OPTION_ARIA_ATTRIBUTES.has(name) && this.hasAttribute('data-index')) {
      writesByRow.set(this, (writesByRow.get(this) ?? 0) + 1);
    }
    return originalSetAttribute.call(this, name, value);
  });

  try {
    select.setItems(makeItems(count));
    select.open();
    await waitFor(() => optionNodes(select).length === count);
  } finally {
    spy.mockRestore();
  }

  return { rows: optionNodes(select), writesByRow };
}

/** Largest option-ARIA write count seen on any row of `rows`. */
function maxWritesPerRow(writesByRow: Map<Element, number>, rows: HTMLElement[]): number {
  return Math.max(...rows.map((row) => writesByRow.get(row) ?? 0));
}

describe('SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
    vi.restoreAllMocks();
  });

  it('does not re-sync an already-mounted row on every later chunk', async () => {
    // 5 chunks of 80. Baseline re-syncs every mounted row per chunk, so early
    // rows accumulate ~2 writes per later chunk (up to 12 for 400 items).
    const count = 400;
    const { rows, writesByRow } = await measureAriaWritesPerRow(select, count);

    expect(rows).toHaveLength(count);
    expect(rows.every((row) => (writesByRow.get(row) ?? 0) >= 1)).toBe(true);

    // A row is touched only when it is realized (plus the one-off construction
    // attribute writes): constant regardless of how many chunks follow it.
    expect(maxWritesPerRow(writesByRow, rows)).toBeLessThanOrEqual(6);
  });

  it('keeps per-row ARIA write count constant as the chunk count doubles', async () => {
    const small = await measureAriaWritesPerRow(select, 400);
    select.remove();
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const large = await measureAriaWritesPerRow(select, 800);

    // Quadratic baseline: 800 items => 10 chunks => early rows reach ~22 writes.
    // Incremental sync keeps the per-row constant independent of chunk count.
    expect(maxWritesPerRow(large.writesByRow, large.rows)).toBeLessThanOrEqual(6);
    expect(maxWritesPerRow(large.writesByRow, large.rows)).toBe(
      maxWritesPerRow(small.writesByRow, small.rows),
    );
  });

  it('keeps the final option ARIA identical to the full sync (role, selected, disabled)', async () => {
    const count = 320; // 4 chunks of 80
    const { rows } = await measureAriaWritesPerRow(select, count);

    expect(rows).toHaveLength(count);
    for (const row of rows) {
      expect(row.getAttribute('role')).toBe('option');
      expect(row.hasAttribute('aria-selected')).toBe(true);
    }
    // Disabled row index 4 carries aria-disabled; enabled rows do not.
    const disabled = rows.find((r) => r.dataset.value === 'value-4')!;
    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    const enabled = rows.find((r) => r.dataset.value === 'value-5')!;
    expect(enabled.hasAttribute('aria-disabled')).toBe(false);
  });

  it('applies aria-selected to the selected row after a selection in the chunked list', async () => {
    select.updateConfig({ selection: { mode: 'single' } });
    const count = 340;
    select.setItems(makeItems(count));
    select.open();
    await waitFor(() => optionNodes(select).length === count);

    const target = optionNodes(select).find((r) => r.dataset.value === 'value-100')!;
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await waitFor(() => optionNodes(select).find((r) => r.dataset.value === 'value-100')?.getAttribute('aria-selected') === 'true');

    expect(optionNodes(select).find((r) => r.dataset.value === 'value-100')?.getAttribute('aria-selected')).toBe('true');
  });

  it('applies option ARIA to custom-renderer rows as each chunk mounts', async () => {
    select.optionRenderer = (item: unknown) => {
      const el = document.createElement('div');
      el.textContent = String((item as { label: string }).label);
      return el;
    };
    const count = 400;

    // The first chunk is realized before the render completes; its rows must
    // already carry option ARIA while later chunks are still pending.
    const { rows, writesByRow } = await measureAriaWritesPerRow(select, count);

    expect(rows).toHaveLength(count);
    expect(maxWritesPerRow(writesByRow, rows)).toBeLessThanOrEqual(6);
    for (const row of rows) {
      expect(row.getAttribute('role')).toBe('option');
      expect(row.hasAttribute('aria-selected')).toBe(true);
    }
    // Custom rows are top-level `[data-index]` elements, one per item.
    expect(rows.every((row) => row.hasAttribute('data-index'))).toBe(true);
  });

  it('has option ARIA on the first chunk while the rest is still rendering', async () => {
    const count = 400;
    select.setItems(makeItems(count));
    select.open();

    // After the first chunk mounts, before the full render settles.
    await waitFor(() => optionNodes(select).length >= 80 && optionNodes(select).length < count);
    const mounted = optionNodes(select);
    for (const row of mounted) {
      expect(row.getAttribute('role')).toBe('option');
      expect(row.hasAttribute('aria-selected')).toBe(true);
    }
    expect(mounted.find((r) => r.dataset.value === 'value-4')?.getAttribute('aria-disabled')).toBe('true');
  });
});
