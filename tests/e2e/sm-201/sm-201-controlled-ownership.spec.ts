import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * SM-201 — React controlled-selection ownership, native browser qualification.
 *
 * Drives a real controlled `@smilodon/react` `Select` in Chromium, Firefox and
 * WebKit. Assertions read independent sources of truth:
 *   - `native`      : Core public `getSelectedValues()` (native getter)
 *   - `rendered`    : the `aria-selected` options in the shadow DOM
 *   - `onChangeLog` : the consumer proposals the parent observed
 *   - `sameElement` : whether the enhanced-select host was remounted
 *   - `activeTag`   : the focused element inside the shadow root
 */

const here = dirname(fileURLToPath(import.meta.url));
const bundlePath = resolve(here, 'react-fixture.bundle.js');

function ensureBundle() {
  if (existsSync(bundlePath)) return;
  execFileSync('node', [resolve(here, 'build-react-fixture.mjs')], { stdio: 'inherit' });
}

/**
 * Correction A — safe host-readiness observation.
 *
 * All host reads go through the fixture-installed `window.__sm201Ready` predicate,
 * which returns false (never throws) while the host or its public API is absent,
 * and true only when the required native state is satisfied. We never dereference
 * a possibly-null host inside `waitForFunction`, and we never swallow API faults:
 * unexpected exceptions thrown by the public API propagate and fail the test.
 *
 * `want === null` waits only for a mounted host whose `getSelectedValues` API is
 * available (existence + API readiness), without asserting a state.
 */
async function waitReady(page: Page, want: string[] | null, timeout = 5000) {
  await page.waitForFunction(
    (w) => (window as any).__sm201Ready(true, w),
    want,
    { timeout },
  );
}

async function boot(page: Page) {
  ensureBundle();
  await page.setContent(
    '<!doctype html><html><body style="height:900px"><div id="root"></div></body></html>',
  );
  await page.addScriptTag({ path: bundlePath });
  await page.waitForFunction(() => typeof (window as any).__sm201 !== 'undefined');
}

async function mountSingle(page: Page, mode: string, initial = 'alpha') {
  await page.evaluate(([m, i]) => (window as any).__sm201.single(m, i), [mode, initial]);
  await page.waitForFunction(
    (w) => (window as any).__sm201Ready(true, w),
    [initial],
  );
}

async function mountMulti(page: Page, mode: string, initial: string[]) {
  await page.evaluate(([m, i]) => (window as any).__sm201.multi(m, i), [mode, initial]);
  await page.waitForFunction(
    (w) => (window as any).__sm201Ready(true, w),
    initial,
  );
}

async function probe(page: Page) {
  return page.evaluate(() => (window as any).__sm201.probe());
}

async function openAndClick(page: Page, index: number) {
  await page.evaluate(() => (window as any).__sm201.open());
  await page.waitForFunction(
    (i) => {
      const el = document.querySelector('enhanced-select') as any;
      return (el?.shadowRoot?.querySelectorAll('select-option[data-index]').length ?? 0) > i;
    },
    index,
  );
  await page.evaluate((i) => (window as any).__sm201.clickOption(i), index);
}

const settle = (page: Page) => page.waitForTimeout(120);

test.describe('SM-201 controlled selection ownership (native)', () => {
  // Correction D — record the ACTUAL runtime browser version for every execution.
  // Playwright 1.59.1 serializes this at spec.tests[].annotations[]; the evidence
  // validator requires exactly one non-empty sm201-browser-version per mandatory
  // successful execution and consistency within each browser project.
  test.beforeEach(async ({ browser }, testInfo) => {
    testInfo.annotations.push({
      type: 'sm201-browser-version',
      description: browser.version(),
    });
  });

  test('single — silent rejection restores the committed value', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    await openAndClick(page, 1); // beta
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.rendered).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual(['beta']);
    expect(p.sameElement).toBe(true);
  });

  test('single — immediate acceptance commits', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'accept', 'alpha');
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['beta']);
    expect(p.rendered).toEqual(['beta']);
    expect(p.onChangeLog).toEqual(['beta']);
  });

  test('single — deferred acceptance does not prematurely commit', async ({ page }) => {
    await boot(page);
    // Deterministic barrier: the parent captures the proposal but never commits
    // until we explicitly release it. No wall-clock window is relied upon.
    await page.evaluate(() => (window as any).__sm201.deferBarrier(false, 'alpha', 'accept'));
    await waitReady(page, ['alpha']);
    const hostBefore = await probe(page);

    // Genuine user interaction (native option click -> proposal emitted).
    await openAndClick(page, 1); // beta

    // Observe the proposal callback fired exactly once, carrying beta.
    expect((await probe(page)).onChangeLog).toEqual(['beta']);

    // Parent commit still blocked: committed/native/rendered must all remain alpha.
    const blocked = await probe(page);
    expect(blocked.native).toEqual(['alpha']);
    expect(blocked.rendered).toEqual(['alpha']);
    expect(blocked.sameElement).toBe(true);
    expect(await page.evaluate(() => (window as any).__sm201.pendingDeferred())).toBe(true);

    // Release the parent commit through a real async boundary.
    const released = await page.evaluate(() => (window as any).__sm201.releaseDeferred());
    expect(released).toBe('accept');

    // Converge to the newly committed value; single callback; same element identity.
    await waitReady(page, ['beta']);
    await settle(page);
    const settled = await probe(page);
    expect(settled.native).toEqual(['beta']);
    expect(settled.rendered).toEqual(['beta']);
    expect(settled.onChangeLog).toEqual(['beta']);
    expect(settled.sameElement).toBe(true);
    expect(hostBefore.sameElement).toBe(true);
  });

  test('single — deferred rejection keeps the committed value', async ({ page }) => {
    await boot(page);
    // Deterministic barrier in reject mode: the parent defers, then resolves WITHOUT
    // committing the proposal (re-asserts the previous controlled value).
    await page.evaluate(() => (window as any).__sm201.deferBarrier(false, 'alpha', 'reject'));
    await waitReady(page, ['alpha']);
    await openAndClick(page, 1); // beta proposal

    // Proposal observed once; commit still blocked, native stays alpha.
    expect((await probe(page)).onChangeLog).toEqual(['beta']);
    expect((await probe(page)).native).toEqual(['alpha']);

    // Release (resolves as reject: no commit).
    const released = await page.evaluate(() => (window as any).__sm201.releaseDeferred());
    expect(released).toBe('reject');
    await waitReady(page, ['alpha']);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.rendered).toEqual(['alpha']);
    // Exactly one proposal; no duplicate callback from the rejection/restoration.
    expect(p.onChangeLog).toEqual(['beta']);
    expect(p.sameElement).toBe(true);
  });

  test('single — external committed replacement does not fire onChange', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    await page.evaluate(() => (window as any).__sm201.setCommitted('gamma'));
    await waitReady(page, ['gamma']);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['gamma']);
    expect(p.onChangeLog).toEqual([]);
  });

  test('multi — rejected addition restores the committed set', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha']);
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual([['alpha', 'beta']]);
    expect(p.sameElement).toBe(true);
  });

  test('multi — accepted addition commits', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'accept', ['alpha']);
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect([...p.native].sort()).toEqual(['alpha', 'beta']);
    expect(p.onChangeLog).toHaveLength(1);
  });

  test('focus is preserved through restoration', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    // Focus must not be stolen away by restoration (should be the input).
    expect(p.activeTag).toBe('input');
  });

  test('keyboard selection respects controlled ownership on rejection', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    const input = page.locator('enhanced-select [part="input"]');
    await input.click();
    await page.evaluate(() => (window as any).__sm201.open());
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.rendered).toEqual(['alpha']);
  });

  test('multi — rejected removal of an existing chip restores the committed set', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha', 'beta']);
    // Remove the first chip; the parent rejects the resulting proposal.
    await page.evaluate(() => (window as any).__sm201.removeChip(0));
    await settle(page);
    const p = await probe(page);
    expect([...p.native].sort()).toEqual(['alpha', 'beta']);
    expect([...p.rendered].sort()).toEqual(['alpha', 'beta']);
    // Exactly one proposal, a removal proposal ([beta] or [alpha]).
    expect(p.onChangeLog).toHaveLength(1);
    expect(p.sameElement).toBe(true);
  });

  test('multi — deferred acceptance of an addition does not prematurely commit', async ({ page }) => {
    await boot(page);
    // Deterministic barrier (multiple selection).
    await page.evaluate(() => (window as any).__sm201.deferBarrier(true, ['alpha'], 'accept'));
    await waitReady(page, ['alpha']);

    await openAndClick(page, 1); // beta
    // Blocked: proposal observed once, native still the committed set.
    expect((await probe(page)).onChangeLog).toEqual([['alpha', 'beta']]);
    const blocked = await probe(page);
    expect([...blocked.native].sort()).toEqual(['alpha']);
    expect(await page.evaluate(() => (window as any).__sm201.pendingDeferred())).toBe(true);

    // Release and converge; exactly one callback; same element identity.
    const released = await page.evaluate(() => (window as any).__sm201.releaseDeferred());
    expect(released).toBe('accept');
    await waitReady(page, ['alpha', 'beta']);
    await settle(page);
    const settled = await probe(page);
    expect([...settled.native].sort()).toEqual(['alpha', 'beta']);
    expect(settled.onChangeLog).toHaveLength(1);
    expect(settled.sameElement).toBe(true);
  });

  test('controlled imperative clear() rejection restores and proposes empty once', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha']);
    await page.evaluate(() => (window as any).__sm201.clear());
    await settle(page);
    const p = await probe(page);
    // Rejected clear: committed selection restored, one empty proposal.
    expect([...p.native].sort()).toEqual(['alpha']);
    expect([...p.rendered].sort()).toEqual(['alpha']);
    expect(p.onChangeLog).toHaveLength(1);
    expect(p.onChangeLog[0]).toEqual([]);
    expect(p.sameElement).toBe(true);
  });

  test('controlled imperative clear() acceptance commits empty', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'accept', ['alpha']);
    await page.evaluate(() => (window as any).__sm201.clear());
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual([]);
    expect(p.onChangeLog).toHaveLength(1);
    expect(p.onChangeLog[0]).toEqual([]);
    expect(p.sameElement).toBe(true);
  });

  test('native identity — the enhanced-select host is never remounted', async ({ page }) => {
    await boot(page);
    const seen: boolean[] = [];
    const record = async () => seen.push((await probe(page)).hostIsEnhanced);
    await mountSingle(page, 'reject', 'alpha');
    await record();
    await openAndClick(page, 1);
    await settle(page);
    await record();
    await page.evaluate(() => (window as any).__sm201.setCommitted('gamma'));
    await waitReady(page, ['gamma']);
    await record();
    expect(seen).toEqual([true, true, true]);
    const p = await probe(page);
    expect(p.native).toEqual(['gamma']);
    expect(p.sameElement).toBe(true);
  });

  test('external sync — committed replacement does not duplicate callbacks', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha']);
    await page.evaluate(() => (window as any).__sm201.setCommitted(['beta', 'gamma']));
    await waitReady(page, ['beta', 'gamma']);
    await settle(page);
    const p = await probe(page);
    expect([...p.native].sort()).toEqual(['beta', 'gamma']);
    expect(p.onChangeLog).toHaveLength(0);
    expect(p.sameElement).toBe(true);
  });

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`rejected proposal restores under ${dir.toUpperCase()} direction`, async ({ page }) => {
      await boot(page);
      await mountSingle(page, 'reject', 'alpha');
      await page.evaluate((d) => (window as any).__sm201.setDir(d), dir);
      await waitReady(page, ['alpha']);
      await openAndClick(page, 1);
      await settle(page);
      const p = await probe(page);
      expect(p.dir).toBe(dir);
      expect(p.native).toEqual(['alpha']);
      expect(p.rendered).toEqual(['alpha']);
      expect(p.onChangeLog).toEqual(['beta']);
      expect(p.sameElement).toBe(true);
    });
  }

  test('pagination — acknowledged page append preserves accepted pages and selection', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => (window as any).__sm201.paginated(['p1-1']));
    await waitReady(page, ['p1-1']);
    const initialCount = await page.evaluate(() => (window as any).__sm201.loadedItemCount());
    expect(initialCount).toBe(2); // page 1 only

    // Append page 2 (acknowledged remote pagination).
    await page.evaluate(() => (window as any).__sm201.paginate());
    await page.waitForFunction(() => (window as any).__sm201.loadedItemCount() === 4);
    await settle(page);
    const finalCount = await page.evaluate(() => (window as any).__sm201.loadedItemCount());
    expect(finalCount).toBe(4); // page 1 preserved + page 2 appended
    const p = await probe(page);
    // Selection survives the append; no consumer callback during pagination.
    expect(p.native).toEqual(['p1-1']);
    expect(p.onChangeLog).toEqual([]);
    expect(p.sameElement).toBe(true);
  });

  test('hydration — server-side selection resolves without firing onChange', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const fetcher = async (values: string[]) =>
        values.map((value) => ({ value, label: value.toUpperCase() }));
      (window as any).__sm201.hydrated('reject', ['delta'], fetcher);
    });
    await waitReady(page, ['delta']);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['delta']);
    expect(p.onChangeLog).toHaveLength(0);
    expect(p.sameElement).toBe(true);
  });
});
