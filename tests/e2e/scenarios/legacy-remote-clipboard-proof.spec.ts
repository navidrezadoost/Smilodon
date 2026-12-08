import { test, expect, type Page } from '@playwright/test';

/**
 * SM-1.25.1-CLIPBOARD-01 regression: whitespace-normalization parity between the
 * search/notification lifecycle and the option-rendering filter, exercised through
 * a real React Legacy Remote Search fixture (and its local-mode variant).
 *
 * Root cause: EnhancedSelect._renderOptions filtered with the raw (untrimmed)
 * query while _handleSearch / the minSearchCharacters gate trimmed. A pasted or
 * typed query carrying leading/trailing whitespace notified a non-zero count but
 * rendered an empty (or partial) popup. Fix: trim the effective render filter.
 *
 * These tests fail on unmodified 1.25.0 and pass with the fix.
 */

// Use `localhost` to match the Playwright webServer readiness URL. The Vite dev
// server may bind only one loopback family (observed: IPv6 `[::1]` in CI), so a
// hardcoded `127.0.0.1` IPv4 literal can be refused even while the server is up.
const BASE = 'http://localhost:5173/legacy-remote-clipboard.html';

async function ready(page: Page, query = '') {
  await page.goto(BASE + query);
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector('enhanced-select')))).toBe(true);
}
const input = (page: Page) => page.locator('enhanced-select [part="input"]');
const settle = (page: Page) => page.waitForTimeout(350);

const state = (page: Page) => page.evaluate(() => {
  const api = (window as any).__smilodonLegacyRemote;
  const el = document.querySelector('enhanced-select') as any;
  return {
    value: api.inputValue(),
    query: el?._state?.searchQuery,
    lastNotifiedQuery: el?._state?.lastNotifiedQuery,
    lastNotifiedResultCount: el?._state?.lastNotifiedResultCount,
    open: api.open(),
    coreLoaded: api.coreLoadedValues(),
    rendered: api.renderedOptionValues(),
    selected: api.selectedValues(),
    changeCount: (window as any).__smilodonLegacyRemote.log().filter((e: any) => e.type === 'change').length,
  };
});

const AP = ['apple', 'apricot', 'grape', 'gr-apple']; // labels containing "ap"

async function typeAndSettle(page: Page, text: string) {
  const inp = input(page);
  await inp.click();
  await inp.type(text, { delay: 20 });
  await settle(page);
}

async function insertText(page: Page, text: string) {
  await page.evaluate((value) => {
    const el = document.querySelector('enhanced-select')!.shadowRoot!.querySelector('[part="input"]') as HTMLInputElement;
    el.focus();
    document.execCommand('insertText', false, value);
  }, text);
}

// ---------------------------------------------------------------------------
// Rendering parity (the core defect). Legacy remote.
// ---------------------------------------------------------------------------

test.describe('render parity — legacy remote @all', () => {
  test('trailing whitespace renders all matches', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
    await input(page).press('Control+A');
    await insertText(page, 'ap ');
    await settle(page);
    const s = await state(page);
    expect(s.value).toBe('ap ');
    expect(s.lastNotifiedResultCount).toBe(4);
    expect(s.rendered.sort()).toEqual([...AP].sort());
  });

  test('leading whitespace renders all matches', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    await input(page).press('Control+A');
    await insertText(page, ' ap');
    await settle(page);
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
  });

  test('leading AND trailing whitespace renders all matches', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    await input(page).press('Control+A');
    await insertText(page, '  ap  ');
    await settle(page);
    const s = await state(page);
    expect(s.value).toBe('  ap  ');
    expect(s.rendered.sort()).toEqual([...AP].sort());
  });

  test('internal spaces are preserved (not globally trimmed/collapsed)', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'green apple');
    const s = await state(page);
    expect(s.value).toBe('green apple');
    expect(s.rendered).toEqual(['gr-apple']);
    await input(page).press('Control+A');
    await insertText(page, ' green apple ');
    await settle(page);
    expect((await state(page)).rendered).toEqual(['gr-apple']);
  });

  test('whitespace-only query is consistent with the trimmed-empty contract', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    await input(page).press('Control+A');
    await insertText(page, '   ');
    await settle(page);
    const s = await state(page);
    // remote returns [] for trimmed-empty; render must be empty and consistent
    expect(s.rendered).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Clipboard operations carrying whitespace. Legacy remote + local.
// ---------------------------------------------------------------------------

test.describe('clipboard whitespace — legacy remote @all', () => {
  test('copy/paste a whitespace-wrapped value renders matches', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    await input(page).press('Control+A');
    await input(page).press('Control+C');
    await page.evaluate(() => {
      const el = document.querySelector('enhanced-select')!.shadowRoot!.querySelector('[part="input"]') as HTMLInputElement;
      el.focus(); document.execCommand('insertText', false, 'ap ');
    });
    await settle(page);
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
  });

  test('cut then paste a whitespace-wrapped value renders matches', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    await input(page).press('Control+A');
    await input(page).press('Control+X');
    await settle(page);
    await insertText(page, ' ap ');
    await settle(page);
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
  });
});

test.describe('render parity — local search @all', () => {
  test('trailing whitespace renders matches locally', async ({ page }) => {
    await ready(page, '?local=1');
    await typeAndSettle(page, 'ap');
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
    await input(page).press('Control+A');
    await insertText(page, 'ap ');
    await settle(page);
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
  });
});

// ---------------------------------------------------------------------------
// Non-regression: selection identity, grouped-empty, no spurious change events,
// raw search event query preserved.
// ---------------------------------------------------------------------------

test.describe('non-regression @all', () => {
  test('existing selected option identity preserved across whitespace query', async ({ page }) => {
    await ready(page, '?preselect=banana');
    await expect.poll(async () => (await state(page)).selected).toEqual(['banana']);
    // Opening a single Select restores the selected label into the input; replace
    // it via a real input edit so the search lifecycle runs.
    await input(page).click();
    await input(page).press('Control+A');
    await input(page).type('ap', { delay: 20 });
    await settle(page);
    const s = await state(page);
    expect(s.selected).toEqual(['banana']);
    expect(s.rendered.sort()).toEqual([...AP].sort());
    expect(s.changeCount).toBe(0);
  });

  test('grouped options restore when the effective query becomes empty', async ({ page }) => {
    // Local + grouped: the full dataset is present up front, so clearing the query
    // must restore every grouped option (remote empty-query returns [] by contract).
    await ready(page, '?grouped=1&local=1');
    await typeAndSettle(page, 'ap');
    expect((await state(page)).rendered.sort()).toEqual([...AP].sort());
    await input(page).press('Control+A');
    await insertText(page, '');
    await settle(page);
    expect((await state(page)).rendered.sort()).toEqual(['apple', 'apricot', 'banana', 'cherry', 'grape', 'gr-apple', 'mango'].sort());
  });

  test('no unintended change/select events during whitespace search', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap');
    await input(page).press('Control+A');
    await insertText(page, 'ap ');
    await settle(page);
    expect((await state(page)).changeCount).toBe(0);
  });

  test('raw search event query is preserved (not trimmed) in the callback contract', async ({ page }) => {
    await ready(page);
    await typeAndSettle(page, 'ap ');
    const queries = await page.evaluate(() =>
      (window as any).__smilodonLegacyRemote.log().filter((e: any) => e.type === 'onSearch').map((e: any) => e.query));
    expect(queries[queries.length - 1]).toBe('ap ');
  });
});
