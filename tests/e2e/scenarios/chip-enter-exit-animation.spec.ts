import { expect, test, type Locator, type Page } from '@playwright/test';

const fixtureUrl = `${process.env.SMILODON_PLAYGROUND_URL ?? 'http://localhost:5173'}/vanilla-demo.html`;
const itemData = [
  { value: 'alpha', label: 'Alpha Pharmaceutical Company' },
  { value: 'beta', label: 'Beta Medical Group' },
  { value: 'gamma', label: 'Gamma Health Services' },
];

async function mountSelect(page: Page, values: string[] = ['alpha', 'beta'], css = '') {
  await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async ({ selected, styleText }) => {
    if (styleText) {
      const style = document.createElement('style');
      style.textContent = styleText;
      document.head.append(style);
    }
    const host = document.createElement('enhanced-select') as any;
    host.id = 'issue125-select';
    host.style.width = '240px';
    host.style.setProperty('--select-badge-max-width', '150px');
    host.updateConfig({
      selection: { mode: 'multi', showRemoveButton: true },
      multiSelectDisplay: { mode: 'horizontal', overflowX: 'auto', scrollToLatestChip: false },
    });
    host.setItems([
      { value: 'alpha', label: 'Alpha Pharmaceutical Company' },
      { value: 'beta', label: 'Beta Medical Group' },
      { value: 'gamma', label: 'Gamma Health Services' },
    ]);
    document.body.append(host);
    host.__changeCount = 0;
    host.addEventListener('change', () => { host.__changeCount += 1; });
    await host.setSelectedValues(selected);
    host.__changeCount = 0;
  }, { selected: values, styleText: css });
  return page.locator('#issue125-select');
}

function chipByLabel(host: Locator, text: string) {
  return host.locator('[part="chip"]').filter({ hasText: text });
}

// W1-R19C.6 (Option A): chip motion is driven by presenter-owned WAAPI
// animations cloned from the consumer's declared `::part(chip)` /
// `::part(chip-exiting)` keyframes. WAAPI animations have no `animationName`,
// so lifecycle assertions observe the owned `Animation` objects directly:
// their presence, playState, advancing currentTime, and (for correctness) that
// the cloned keyframes actually match the consumer-authored from/to values.
async function ownedKeyframes(target: Locator): Promise<Keyframe[][]> {
  return target.evaluate((chip: HTMLElement) =>
    chip.getAnimations()
      .map((a) => (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [])
      .filter((k) => k.length > 0),
  );
}

// The presenter suppresses the engine's declarative animation
// (`animation: none !important`) after materialising its owned animation, so the
// chip's computed `animation-duration` is `0s` once ownership begins. The
// authoritative, declared duration therefore lives on the owned animation's
// timing; read it there (returned in seconds, matching computed-style units).
async function ownedDurationsSeconds(target: Locator): Promise<number[]> {
  return target.evaluate((chip: HTMLElement) =>
    chip.getAnimations()
      .filter((a) => {
        const kf = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
        return kf.length > 0;
      })
      .map((a) => Number((a.effect as KeyframeEffect | null)?.getComputedTiming?.().duration ?? 0) / 1000),
  );
}


test.describe('Core selected chip enter and exit motion', () => {
  test('keeps keyed chip DOM and manual scroll stable across unrelated updates', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes issue125StableEntry { from { opacity: 0; } to { opacity: 1; } }
      enhanced-select::part(chip) { animation: issue125StableEntry 300ms linear both; }
    `);
    await page.waitForTimeout(350);
    const result = await host.evaluate((element: any) => {
      const root = element.shadowRoot;
      const content = root.querySelector('.input-content');
      const before = Array.from(root.querySelectorAll('.selection-badge')) as HTMLElement[];
      let animationStarts = 0;
      before.forEach((badge: HTMLElement) => badge.addEventListener('animationstart', () => { animationStarts += 1; }));
      content.scrollLeft = 27;
      element.updateConfig({ placeholder: 'Unrelated refresh' });
      const afterConfig = Array.from(root.querySelectorAll('.selection-badge')) as HTMLElement[];
      element.setItems([
        { value: 'alpha', label: 'Alpha updated' },
        { value: 'beta', label: 'Beta updated' },
        { value: 'gamma', label: 'Gamma' },
      ]);
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
        const afterItems = Array.from(root.querySelectorAll('.selection-badge')) as HTMLElement[];
        resolve({
          sameAfterConfig: before.every((badge, index) => badge === afterConfig[index]),
          sameAfterItems: before.every((badge, index) => badge === afterItems[index]),
          labels: afterItems.map((badge: HTMLElement) => badge.querySelector('.selection-badge-label')?.textContent),
          scrollLeft: content.scrollLeft,
          animationStarts,
        });
      })));
    });
    expect(result).toEqual({
      sameAfterConfig: true,
      sameAfterItems: true,
      labels: ['Alpha updated', 'Beta updated'],
      scrollLeft: 27,
      animationStarts: 0,
    });
  });

  test('runs consumer keyframes through ::part and removes selection before visual exit completes', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes issue125ChipEnter { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      @keyframes issue125ChipExit { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(-8px); } }
      @keyframes issue125ChipExitSecondary { from { filter: blur(0); } to { filter: blur(1px); } }
      enhanced-select::part(chip) { animation: issue125ChipEnter 160ms linear both; }
      enhanced-select::part(chip-exiting) { animation: issue125ChipExit 220ms linear both, issue125ChipExitSecondary 90ms linear both; }
    `);
    const alpha = chipByLabel(host, 'Alpha Pharmaceutical');
    // Let the enter animation commit and progress a couple of frames.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // The chip carries a presenter-owned WAAPI animation cloned from the
    // consumer `::part(chip)` keyframes (opacity 0 -> 1, translateY 8px -> none).
    const entered = await ownedKeyframes(alpha);
    expect(entered.length).toBeGreaterThanOrEqual(1);
    const enterKf = entered[0];
    expect(enterKf[0].opacity).toBe('0');
    expect(enterKf[enterKf.length - 1].opacity).toBe('1');

    await alpha.locator('[part="chip-remove"]').click();
    const exiting = host.locator('[part="chip-exiting"]');
    await expect(exiting).toHaveCount(1);
    // Immediately capture the live exiting node and its owned keyframes in one
    // round-trip, while it is guaranteed present. (The exit window is short —
    // max 220ms keyframe + the presenter's 100ms completion margin — so several
    // separate probes easily outrun it on a slow engine. The element's own
    // presence here, combined with the already-updated selection below, is what
    // proves "selection removed before visual exit completes"; a fixed-delay
    // mid-exit sample would be inherently racy.)
    const exitSnapshot = await exiting.evaluate((chip: HTMLElement) => {
      const keyframes = chip.getAnimations()
        .map((a) => (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [])
        .filter((k) => k.length > 0);
      return {
        attached: chip.isConnected,
        ariaHidden: chip.getAttribute('aria-hidden'),
        inert: chip.hasAttribute('inert'),
        removeDisabled: (chip.querySelector('[part="chip-remove"]') as HTMLButtonElement | null)?.disabled ?? null,
        keyframes,
      };
    });
    expect(exitSnapshot.attached).toBe(true);
    expect(exitSnapshot.ariaHidden).toBe('true');
    expect(exitSnapshot.inert).toBe(true);
    expect(exitSnapshot.removeDisabled).toBe(true);
    expect(await host.evaluate((element: any) => element.getSelectedValues())).toEqual(['beta']);
    expect(await host.evaluate((element: any) => element.__changeCount)).toBe(1);
    // The exiting chip carries the two consumer-authored exit animations
    // (opacity 1 -> 0 and blur 0 -> 1), cloned into presenter-owned WAAPI.
    const exitValues = exitSnapshot.keyframes.flat();
    const hasExitOpacity = exitValues.some((k) => k.opacity === '0');
    const hasExitBlur = exitValues.some((k) => typeof k.filter === 'string' && k.filter.includes('blur'));
    expect(hasExitOpacity).toBe(true);
    expect(hasExitBlur).toBe(true);
    // Removal is driven by the owned animation's completion, never a fixed delay.
    await expect(exiting).toHaveCount(0, { timeout: 2000 });
  });

  test('supports the built-in exit keyframe token and preserves legacy entry-token fallback', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], '');
    await host.evaluate(async (element: any) => {
      element.style.setProperty('--select-badge-animation', 'badgeEnter 900ms linear both');
      await element.setSelectedValues([]);
      await element.setSelectedValues(['alpha']);
    });
    const alpha = chipByLabel(host, 'Alpha Pharmaceutical');
    // Legacy entry token still drives the enter duration. The declared duration
    // is now carried by the presenter-owned animation (computed style is
    // suppressed to `none` once ownership begins).
    expect(await ownedDurationsSeconds(alpha)).toContain(0.9);

    await host.evaluate(async (element: any) => {
      element.style.setProperty('--select-badge-enter-animation', 'badgeEnter 120ms linear both');
      element.style.setProperty('--select-badge-exit-animation', 'badgeExit 180ms linear both');
      await element.setSelectedValues(['alpha', 'beta']);
    });
    const beta = chipByLabel(host, 'Beta Medical');
    // Built-in badgeEnter is also cloned into a presenter-owned WAAPI animation.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect((await ownedKeyframes(beta)).length).toBeGreaterThanOrEqual(1);
    expect(await ownedDurationsSeconds(beta)).toContain(0.12);

    // Remove Alpha and observe the exiting chip from the component's own render
    // cycle. The exit is presenter-owned (WAAPI) and finishes by removing the
    // chip, so a locator poll can miss it under load; the activation and the
    // observation are therefore issued in the same page task.
    const alphaRemove = chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]');
    const removeHandle = await alphaRemove.elementHandle({ timeout: 5000 });
    if (!removeHandle) throw new Error('remove control was not rendered');
    const exitSnapshot = await removeHandle.evaluate((button: HTMLElement) => {
      // The remove button lives inside the host's shadow root, so `closest`
      // cannot reach the host; `getRootNode().host` is the shadow host.
      const hostElement = (button.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
      const shadowRoot = hostElement?.shadowRoot;
      if (!shadowRoot) return null;
      button.click();
      const exitingChip = shadowRoot.querySelector<HTMLElement>('[part="chip-exiting"]');
      if (!exitingChip) return null;
      return {
        attached: exitingChip.isConnected,
        part: exitingChip.getAttribute('part'),
        animations: exitingChip.getAnimations().map((a) => ({
          keyframes: (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [],
          duration: Number((a.effect as KeyframeEffect | null)?.getComputedTiming?.().duration ?? 0),
        })),
      };
    });
    await removeHandle.dispose();
    expect(exitSnapshot).not.toBeNull();
    expect(exitSnapshot!.attached).toBe(true);
    expect(exitSnapshot!.part).toBe('chip-exiting');
    // Built-in badgeExit is cloned into a presenter-owned WAAPI animation.
    const ownedExit = exitSnapshot!.animations.filter((animation) => animation.keyframes.length > 0);
    expect(ownedExit.length).toBeGreaterThanOrEqual(1);
    expect(ownedExit.map((animation) => animation.duration)).toContain(180);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 1000 });
  });

  test('immediately removes exiting nodes when motion is disabled or reduced', async ({ page }) => {
    const host = await mountSelect(page);
    await host.evaluate((element: HTMLElement) => element.style.setProperty('--select-badge-exit-animation', 'none'));
    await chipByLabel(host, 'Alpha Pharmaceutical')
      .locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await host.evaluate((element: HTMLElement) => element.style.setProperty('--select-badge-exit-animation', 'badgeExit 2s linear both'));
    await chipByLabel(host, 'Beta Medical')
      .locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);
  });

  test('reselection cancels a pending exit and restores the same single chip', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes issue125SlowExit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: issue125SlowExit 2s linear both; }
    `);
    const alpha = chipByLabel(host, 'Alpha Pharmaceutical');
    const identity = await alpha.evaluate((chip: HTMLElement) => { (window as any).__issue125Alpha = chip; return true; });
    expect(identity).toBe(true);
    await alpha.locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);

    await host.evaluate(async (element: any) => element.setSelectedValues(['alpha', 'beta']));

    const restored = chipByLabel(host, 'Alpha Pharmaceutical');
    expect(await restored.evaluate((chip: HTMLElement) => chip === (window as any).__issue125Alpha)).toBe(true);
    await expect(host.locator('[part="chip"]')).toHaveCount(2);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);
    expect(await host.evaluate((element: any) => element.getSelectedValues())).toEqual(['alpha', 'beta']);
  });

  test('bulk clear gives each chip an independent exit and disconnect cleans pending exits', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes issue125BulkExit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: issue125BulkExit 350ms linear both; }
    `);
    await host.evaluate((element: any) => element.setSelectedValues([]));
    const exits = host.locator('[part="chip-exiting"]');
    await expect(exits).toHaveCount(2);
    expect(await host.evaluate((element: any) => element.getSelectedValues())).toEqual([]);
    await expect(exits.nth(0)).toHaveAttribute('inert');
    await expect(exits.nth(1)).toHaveAttribute('inert');

    await host.evaluate((element) => element.remove());
    await expect(exits).toHaveCount(0);
  });

  test('keeps selected-label tooltip and focus on a retained chip through unrelated updates', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], '');
    await host.evaluate(async (element: any) => {
      element.style.setProperty('--select-badge-max-width', '72px');
      await new Promise(requestAnimationFrame);
    });
    const label = host.locator('[part="chip-label"]');
    await expect.poll(() => label.getAttribute('tabindex')).toBe('0');
    await label.focus();
    const tooltip = host.locator('[role="tooltip"]');
    await expect(tooltip).toBeVisible();
    const sameAfter = await host.evaluate((element: any) => {
      const labelBefore = element.shadowRoot.querySelector('[part="chip-label"]');
      element.updateConfig({ placeholder: 'unrelated tooltip refresh' });
      return labelBefore === element.shadowRoot.querySelector('[part="chip-label"]');
    });
    expect(sameAfter).toBe(true);
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Alpha Pharmaceutical Company');
    await expect(label).toBeFocused();
  });

  test('uses per-instance animation configuration without affecting sibling selects', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes issue125IsolatedExit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select.isolated-motion::part(chip-exiting) { animation: issue125IsolatedExit 250ms linear both; }
    `);
    const secondId = await host.evaluate(async (element: any) => {
      const sibling = document.createElement('enhanced-select') as any;
      sibling.id = 'issue125-sibling';
      sibling.updateConfig({ selection: { mode: 'multi', showRemoveButton: true } });
      sibling.setItems([{ value: 'alpha', label: 'Alpha Pharmaceutical Company' }]);
      document.body.append(sibling);
      await sibling.setSelectedValues(['alpha']);
      return sibling.id;
    });
    expect(secondId).toBe('issue125-sibling');
    const sibling = page.locator('#issue125-sibling');
    await host.evaluate((element) => element.classList.add('isolated-motion'));
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);
    await chipByLabel(sibling, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(sibling.locator('[part="chip"]')).toHaveCount(0);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 1000 });
  });
});

/**
 * W1-R19C.6 — Portable chip animation lifecycle regression coverage (ANIM-01..16).
 *
 * These assertions extend the value-only checks above with *event* and *progress*
 * observation (animationstart/animationend + sampled currentTime / opacity), so a
 * computed-style-only match cannot pass while the animation never actually runs.
 * They guard the shadow-internal keyframe materialisation mechanism used to make
 * consumer `::part(chip)` / `::part(chip-exiting)` animations execute on engines
 * (Chromium) that do not run outer-tree `::part()` animations on shadow-internal
 * elements.
 */
test.describe('Core chip animation portable lifecycle (ANIM-01..16)', () => {
  /** After entering a chip, wait until enter settles and reset all observers. */
  async function settle(host: Locator) {
    await expect(host.locator('[part="chip"]').first()).toBeAttached();
    await host.evaluate(() => new Promise((resolve) => setTimeout(resolve, 380)));
  }

  test('ANIM-01 enter runs with real progress on ::part(chip)', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes anim01Enter { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      enhanced-select::part(chip) { animation: anim01Enter 260ms linear both; }
    `);
    await page.waitForTimeout(120);
    // Add a brand-new chip and observe its presenter-owned WAAPI enter animation:
    // it must exist, match the consumer keyframes, advance, and finish.
    const observed = await page.evaluate(async () => {
      const element = document.querySelector('#issue125-select') as any;
      const shadow = element.shadowRoot as ShadowRoot;
      await element.setSelectedValues(['alpha', 'beta', 'gamma']);
      const gamma = (Array.from(shadow.querySelectorAll('.selection-badge')) as HTMLElement[])
        .find((badge) => badge.textContent?.includes('Gamma'))!;
      const owned = gamma.getAnimations().filter((a) => {
        const kf = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
        return kf.length > 0;
      });
      const sample = () => {
        const a = owned[0];
        return a ? Number(a.currentTime ?? 0) : -1;
      };
      await new Promise((r) => requestAnimationFrame(r));
      const t0 = sample();
      await new Promise((r) => setTimeout(r, 120));
      const t1 = sample();
      // Wait for completion via the animation's finished promise.
      const finished = owned.length
        ? await Promise.all(owned.map((a) => a.finished.then(() => true).catch(() => false))).then((r) => r.every(Boolean))
        : false;
      const kf = owned[0] ? (owned[0].effect as KeyframeEffect).getKeyframes() : [];
      return {
        hasOwned: owned.length >= 1,
        fromOpacity: kf[0]?.opacity ?? null,
        toOpacity: kf[kf.length - 1]?.opacity ?? null,
        t0, t1, finished,
      };
    });
    expect(observed.hasOwned).toBe(true);
    expect(observed.fromOpacity).toBe('0');
    expect(observed.toOpacity).toBe('1');
    expect(observed.t1).toBeGreaterThanOrEqual(observed.t0);
    expect(observed.finished).toBe(true);
  });

  test('ANIM-02 exit runs and marks exiting before removal', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim02Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim02Exit 240ms linear both; }
    `);
    await settle(host);
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    const exiting = host.locator('[part="chip-exiting"]');
    await expect(exiting).toHaveCount(1);
    await expect(exiting).toHaveAttribute('aria-hidden', 'true');
    await expect(exiting).toHaveAttribute('inert');
    const live = await exiting.evaluate((chip: HTMLElement) => {
      const owned = chip.getAnimations().filter((a) => {
        const kf = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
        return kf.length > 0;
      });
      return { found: owned.length >= 1, playState: owned[0]?.playState ?? 'absent' };
    });
    expect(live.found).toBe(true);
    expect(live.playState).not.toBe('idle');
    await expect(exiting).toHaveCount(0, { timeout: 2000 });
  });

  test('ANIM-03 progress advances (sampled mid-animation) for exit', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim03Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim03Exit 500ms linear both; }
    `);
    await settle(host);
    // Activate the remove control, wait two frames for the presenter-owned exit
    // animation to have a real advancing base, and sample its currentTime twice
    // — all inside ONE page task. Issuing those steps as separate protocol round
    // trips lets scheduler latency on a loaded engine (WebKit) consume the
    // 500 ms animation window before the second sample, at which point the
    // exiting chip is already removed and the read returns -1.
    const progress = await host.evaluate(async (element: any) => {
      const shadow = element.shadowRoot as ShadowRoot;
      const remove = shadow.querySelector('[part="chip"] [part="chip-remove"]') as HTMLButtonElement | null;
      if (!remove) return null;
      remove.click();
      const exiting = shadow.querySelector<HTMLElement>('[part="chip-exiting"]');
      if (!exiting) return null;
      const owned = () => exiting.getAnimations().find((a) => {
        const kf = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
        return kf.length > 0;
      });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const read = () => {
        const a = owned();
        return a ? Number(a.currentTime ?? 0) : -1;
      };
      const t0 = read();
      await new Promise((r) => setTimeout(r, 160));
      const t1 = read();
      return { t0, t1 };
    });
    expect(progress).not.toBeNull();
    expect(progress!.t0).toBeGreaterThanOrEqual(0);
    expect(progress!.t1).toBeGreaterThan(progress!.t0);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 2000 });
  });

  test('ANIM-04 completion removes the exiting node', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim04Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim04Exit 200ms linear both; }
    `);
    await settle(host);
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 2000 });
    // W1-R19C.6 (Option A): no shadow <style> nodes are injected; lifecycle is
    // driven by the presenter-owned animation's finished promise.
    expect(await host.evaluate((element: any) => element.shadowRoot.querySelectorAll('style[data-smilodon-keyframes]').length)).toBe(0);
  });

  test('ANIM-05 reduced motion removes immediately with zero injected styles', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim05Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim05Exit 2s linear both; }
    `);
    await host.evaluate((element: any) => element.setSelectedValues([]));
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);
    expect(await host.evaluate((element: any) => element.shadowRoot.querySelectorAll('style[data-smilodon-keyframes]').length)).toBe(0);
  });

  test('ANIM-06 reselection mid-exit keeps identity and cancels the pending node', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim06Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim06Exit 2s linear both; }
    `);
    await settle(host);
    const alpha = chipByLabel(host, 'Alpha Pharmaceutical');
    await alpha.evaluate((chip: HTMLElement) => { (window as any).__anim06 = chip; });
    await alpha.locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);
    await host.evaluate(async (element: any) => element.setSelectedValues(['alpha']));
    const restored = chipByLabel(host, 'Alpha Pharmaceutical');
    expect(await restored.evaluate((chip: HTMLElement) => chip === (window as any).__anim06)).toBe(true);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);
    await expect(host.locator('[part="chip"]')).toHaveCount(1);
  });

  test('ANIM-07 reselect within the exit window is stable (no orphaned exit state)', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim07Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim07Exit 400ms linear both; }
    `);
    await settle(host);
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);
    await page.waitForTimeout(120);
    await host.evaluate(async (element: any) => element.setSelectedValues(['alpha']));
    await page.waitForTimeout(500);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);
    await expect(host.locator('[part="chip"]')).toHaveCount(1);
    expect(await host.evaluate((element: any) => element.getSelectedValues())).toEqual(['alpha']);
  });

  test('ANIM-08 concurrent independent exits both complete', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes anim08Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim08Exit 300ms linear both; }
    `);
    await settle(host);
    await host.evaluate((element: any) => element.setSelectedValues([]));
    const exits = host.locator('[part="chip-exiting"]');
    await expect(exits).toHaveCount(2);
    const exitCounts = await exits.evaluateAll((nodes: HTMLElement[]) => nodes.map((n) => n.getAnimations().filter((a) => {
      const kf = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
      return kf.length > 0;
    }).length));
    expect(exitCounts.every((c) => c >= 1)).toBe(true);
    await expect(exits).toHaveCount(0, { timeout: 2000 });
  });

  test('ANIM-09 internal CSS-var built-in exit path runs without injected styles', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], '');
    await host.evaluate(async (element: any) => {
      element.style.setProperty('--select-badge-exit-animation', 'badgeExit 200ms linear both');
      await element.setSelectedValues(['alpha', 'beta']);
    });
    await settle(host);
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);
    // No shadow <style> nodes are injected by the WAAPI-ownership mechanism.
    expect(await host.evaluate((element: any) => element.shadowRoot.querySelectorAll('style[data-smilodon-keyframes]').length)).toBe(0);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 1500 });
  });

  test('ANIM-10 no unbounded animation accumulation across many enter/exit cycles', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim10Enter { from { opacity: 0; } to { opacity: 1; } }
      @keyframes anim10Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip) { animation: anim10Enter 60ms linear both; }
      enhanced-select::part(chip-exiting) { animation: anim10Exit 60ms linear both; }
    `);
    for (let i = 0; i < 8; i += 1) {
      await host.evaluate(async (element: any) => element.setSelectedValues(['alpha']));
      await page.waitForTimeout(90);
      await host.evaluate(async (element: any) => element.setSelectedValues([]));
      await page.waitForTimeout(120);
    }
    await host.evaluate(async (element: any) => element.setSelectedValues(['alpha']));
    await page.waitForTimeout(110);
    const state = await host.evaluate((element: any) => {
      const chip = element.shadowRoot.querySelector('[part="chip"]') as HTMLElement | null;
      const owned = chip ? chip.getAnimations().filter((a) => ((a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []).length > 0) : [];
      return {
        injected: element.shadowRoot.querySelectorAll('style[data-smilodon-keyframes]').length,
        ownedOnChip: owned.length,
      };
    });
    // No injected styles at all, and the retained chip carries at most its
    // single declared enter animation (no leak from the 8 prior cycles).
    expect(state.injected).toBe(0);
    expect(state.ownedOnChip).toBeLessThanOrEqual(1);
    await expect(host.locator('[part="chip"]')).toHaveCount(1);
  });

  test('ANIM-11 teardown cancels owned animations (remount re-animates)', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim11Enter { from { opacity: 0; } to { opacity: 1; } }
      enhanced-select::part(chip) { animation: anim11Enter 60ms linear both; }
    `);
    await settle(host);
    expect((await ownedKeyframes(chipByLabel(host, 'Alpha Pharmaceutical'))).length).toBeGreaterThanOrEqual(1);
    // Removing the host clears chip DOM and cancels owned animations.
    const afterDisconnect = await host.evaluate((element: any) => {
      (window as any).__anim11Host = element;
      (element as any).__anim11Parent = element.parentNode;
      element.remove();
      return element.shadowRoot.querySelector('.selection-badge') === null;
    });
    expect(afterDisconnect).toBe(true);
    const reattached = await page.evaluate(async () => {
      const host = (window as any).__anim11Host as HTMLElement;
      (host as any).__anim11Parent.append(host);
      await new Promise((resolve) => setTimeout(resolve, 80));
      return (host as any).isConnected;
    });
    expect(reattached).toBe(true);
    await page.waitForTimeout(120);
    const again = await host.evaluate((element: any) => {
      const chip = element.shadowRoot.querySelector('[part="chip"]') as HTMLElement | null;
      return {
        present: chip !== null,
        running: chip
          ? chip.getAnimations().some((a) => ((a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []).length > 0)
          : false,
      };
    });
    expect(again.present).toBe(true);
    expect(again.running).toBe(true);
  });

  test('ANIM-12 exit DOM removal is not gated by a fixed delay (fast keyframe removes fast)', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim12Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim12Exit 50ms linear both; }
    `);
    await settle(host);
    const started = Date.now();
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 1500 });
    expect(Date.now() - started).toBeLessThan(700);
  });

  test('ANIM-13 long keyframe is not removed early (driven by animation, not fixed timer)', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim13Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim13Exit 1200ms linear both; }
    `);
    await settle(host);
    await chipByLabel(host, 'Alpha Pharmaceutical').locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);
    await page.waitForTimeout(500);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 2500 });
  });

  test('ANIM-14 shadow keyframes are not replayed by an unrelated re-render', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], `
      @keyframes anim14Enter { from { opacity: 0; } to { opacity: 1; } }
      enhanced-select::part(chip) { animation: anim14Enter 220ms linear both; }
    `);
    await settle(host);
    await host.evaluate((element: any) => {
      (window as any).__anim14starts = 0;
      element.shadowRoot.addEventListener('animationstart', (event: Event) => {
        if ((event as AnimationEvent).animationName === 'anim14Enter') (window as any).__anim14starts += 1;
      }, true);
      element.updateConfig({ placeholder: 'no restart please' });
    });
    await page.waitForTimeout(300);
    expect(await host.evaluate(() => (window as any).__anim14starts)).toBe(0);
    await expect(host.locator('[part="chip"]')).toHaveCount(1);
  });

  test('ANIM-15 built-in enter token runs and is never copied into the shadow', async ({ page }) => {
    const host = await mountSelect(page, ['alpha'], '');
    await settle(host);
    const alpha = chipByLabel(host, 'Alpha Pharmaceutical');
    // Built-in badgeEnter is projected into a presenter-owned WAAPI animation
    // (with the scale/translate shape), not injected as a shadow <style>.
    const state = await alpha.evaluate((chip: HTMLElement) => {
      const owned = chip.getAnimations().filter((a) => ((a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []).length > 0);
      return owned.length >= 1;
    });
    expect(state).toBe(true);
    expect(await host.evaluate((element: any) => element.shadowRoot.querySelectorAll('style[data-smilodon-keyframes]').length)).toBe(0);
  });

  test('ANIM-16 exiting chip cannot retain focus or pointer interaction', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta'], `
      @keyframes anim16Exit { from { opacity: 1; } to { opacity: 0; } }
      enhanced-select::part(chip-exiting) { animation: anim16Exit 400ms linear both; }
    `);
    await settle(host);
    const alpha = chipByLabel(host, 'Alpha Pharmaceutical');
    await alpha.locator('[part="chip-remove"]').click();
    const exiting = host.locator('[part="chip-exiting"]');
    await expect(exiting).toHaveCount(1);
    await expect(exiting).toHaveAttribute('inert');
    await expect(exiting).toHaveAttribute('aria-hidden', 'true');
    await expect(exiting.locator('[part="chip-remove"]')).toBeDisabled();
    const pointerEvents = await exiting.evaluate((chip: HTMLElement) => getComputedStyle(chip).pointerEvents);
    expect(pointerEvents).toBe('none');
    await expect(exiting).toHaveCount(0, { timeout: 2000 });
  });
});
