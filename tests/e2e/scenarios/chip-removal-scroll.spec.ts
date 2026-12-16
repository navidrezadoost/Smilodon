import { expect, test } from '@playwright/test';

// Issue #142 — Smooth horizontal scroll correction on chip removal.
//
// Removing a chip from the inline end of a horizontal multi-select reduces the
// scroll range. Before the fix the browser clamped `scrollLeft` in a single
// frame (an abrupt jump). The fix reserves the removed chips' width while the
// correction animates toward the new maximum and only releases it once the
// offset is valid, so movement is gradual and the final offset is correct.
//
// Smoothness is asserted from the sequence of `scrollLeft` writes the
// correction actually performs on the scroll host, recorded by wrapping the
// host's native `scrollLeft` accessor and collecting each written value. This
// is deterministic, unlike the two signals it replaces:
//   * `scroll` events are asynchronous notifications the browser coalesces, so
//     a busy runner can deliver only the first and last offset of a correct
//     12-step tween and fail the smoothness count spuriously;
//   * sampling `scrollLeft` in a polled rAF loop coalesces headless frames.
// The spec also drives the component's wall-clock tween with Playwright's fake
// clock (`page.clock`): the tween computes its step from elapsed wall time, so
// an unpredicted stall on a loaded machine collapses a correct tween to one
// jump. With time controlled from the test, every intermediate step is
// observed in order on every engine and every machine.

type Dir = 'ltr' | 'rtl';

interface ProbeConfig {
  dir?: Dir;
  behavior?: 'auto' | 'smooth';
  reducedMotion?: boolean;
  exitAnimationMs?: number;
  widths?: number[];
  width?: number;
  scrollToLatestChip?: boolean;
  mode?: 'horizontal' | 'wrap';
  overflowX?: 'auto' | 'hidden';
}

const DEFAULT_IDS = ['0', '1', '2', '3', '4', '5', '6', '7'];
/** Fake epoch the clock starts at; any fixed instant works. */
const CLOCK_EPOCH = new Date('2026-01-01T00:00:00.000Z');
/** Long enough for the ~192ms wall-clock tween plus exit animations. */
const SETTLE_MS = 800;

async function mount(page: any, opts: ProbeConfig = {}) {
  // Freeze and control time for the whole test so the tween's wall-clock steps
  // are reproducible. Installed before navigation so every page script sees it.
  await page.clock.install({ time: CLOCK_EPOCH });
  if (opts.reducedMotion) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }
  if (opts.exitAnimationMs) {
    await page.addStyleTag({
      content: `
        @keyframes issue142Exit {
          from { opacity: 1; transform: scale(1); }
          to   { opacity: 0; transform: scale(0.8); }
        }
        enhanced-select::part(chip-exiting) {
          animation: issue142Exit ${opts.exitAnimationMs}ms linear both;
        }
      `,
    });
  }
  await page.goto('http://localhost:5173/vanilla-demo.html');
  await page.evaluate(async ({ cfg, ids }: { cfg: ProbeConfig; ids: string[] }) => {
    await customElements.whenDefined('enhanced-select');
    const select = document.createElement('enhanced-select') as any;
    select.id = 'issue-142-select';
    select.style.width = `${cfg.width ?? 220}px`;
    select.updateConfig({
      direction: cfg.dir ?? 'ltr',
      selection: { mode: 'multi' },
      multiSelectDisplay: {
        mode: cfg.mode ?? 'horizontal',
        overflowX: cfg.overflowX ?? 'auto',
        overflowY: 'hidden',
        scrollToLatestChip: cfg.scrollToLatestChip ?? true,
        scrollOnChipRemovalBehavior: cfg.behavior ?? 'smooth',
      },
    });
    document.body.appendChild(select);
    const widths = cfg.widths;
    select.setItems(Array.from({ length: 12 }, (_, i) => ({
      value: String(i),
      label: widths ? `Option ${i}` : `Selected option number ${i}`,
      ...(widths ? { style: { width: `${widths[i] ?? 120}px` } } : {}),
    })));
    await select.setSelectedValues(ids);
  }, { cfg: opts, ids: DEFAULT_IDS });
}

type RemovalProbe = { page: any };

/** Install the page-side `scrollLeft` write recorder on the select's scroll
 *  host and optionally scroll to the inline end. The recorder starts from the
 *  host's current offset, so a write that merely re-asserts that offset (the
 *  component preserves the offset while the chip DOM updates) is not counted,
 *  and every recorded entry is a genuine offset change. */
async function armRecorder(probe: RemovalProbe, scrollToEnd: boolean) {
  await probe.page.locator('#issue-142-select').evaluate(async (select: any, toEnd: boolean) => {
    const host = select._inputContent as HTMLElement;
    const rtl = getComputedStyle(host).direction === 'rtl';
    if (toEnd) host.scrollLeft = (rtl ? -1 : 1) * host.scrollWidth;
    let desc: PropertyDescriptor | undefined;
    for (let proto: object | null = host; proto && !desc; proto = Object.getPrototypeOf(proto) as object | null) {
      desc = Object.getOwnPropertyDescriptor(proto, 'scrollLeft');
    }
    if (!desc || !desc.get || !desc.set) throw new Error('expected a native scrollLeft accessor');
    const get = desc.get;
    const set = desc.set;
    const writes: number[] = [];
    let last = Math.round(get.call(host));
    Object.defineProperty(host, 'scrollLeft', {
      configurable: true,
      get() { return get.call(this); },
      set(value: number) {
        const v = Math.round(Number(value));
        if (v !== last) { writes.push(v); last = v; }
        set.call(this, value);
      },
    });
    (window as any).__issue142 = { writes, getScrollLeft: () => host.scrollLeft };
  }, scrollToEnd);
  // Two frame ticks so the host's own scroll write and layout have settled
  // before any measurement (the fake clock drives rAF deterministically).
  await probe.page.clock.runFor(50);
}

/** Read the recorded writes and current geometry after a removal. */
async function readProbe(probe: RemovalProbe) {
  return await probe.page.locator('#issue-142-select').evaluate((select: any) => {
    const host = select._inputContent as HTMLElement;
    const state = (window as any).__issue142 as { writes: number[]; getScrollLeft: () => number };
    const range = host.scrollWidth - host.clientWidth;
    return {
      rtl: getComputedStyle(host).direction === 'rtl',
      sign: getComputedStyle(host).direction === 'rtl' ? -1 : 1,
      steps: state.writes,
      end: host.scrollLeft,
      range,
      hasState: select._chipRemovalScroll !== null,
      reservations: host.querySelectorAll('[data-chip-removal-reservation]').length,
    };
  });
}

/** Scroll fully to the inline end, remove chips, advance the fake clock past
 *  the exit animation + correction tween, and return the observed writes. */
async function recordRemoval(
  page: any,
  removeKeys: (currentKeys: string[]) => string[],
) {
  await armRecorder({ page }, true);
  const start = await page.locator('#issue-142-select').evaluate((select: any) =>
    (window as any).__issue142.getScrollLeft());
  await page.locator('#issue-142-select').evaluate(async (select: any, removeFn: string) => {
    // eslint-disable-next-line no-new-func
    const remove = new Function('keys', `return (${removeFn})(keys);`) as (k: string[]) => string[];
    const all = select._getSelectedEntries().map((e: any) => e.key);
    (window as any).__issue142.removal = select.setSelectedValues(remove(all));
  }, removeKeys.toString());
  await page.clock.runFor(SETTLE_MS);
  await page.locator('#issue-142-select').evaluate(async () => {
    if ((window as any).__issue142?.removal) await (window as any).__issue142.removal;
  });
  const r = await readProbe({ page });
  let maxJump = 0;
  for (let i = 1; i < r.steps.length; i += 1) {
    maxJump = Math.max(maxJump, Math.abs(r.steps[i] - r.steps[i - 1]));
  }
  return {
    ...r,
    start,
    maxJump,
    totalMove: Math.abs(r.end - start),
    // Final offset must be a valid offset within [0, range].
    endValid: Math.abs(r.end) <= r.range + 1 && Math.abs(r.end) >= -1,
  };
}

test.describe('issue #142 — smooth horizontal scroll correction on chip removal', () => {
  for (const dir of ['ltr', 'rtl'] as Dir[]) {
    test(`smoothes the correction at the inline end (${dir.toUpperCase()}, smooth default)`, async ({ page }) => {
      await mount(page, { dir });
      const r = await recordRemoval(page, (keys) => keys.slice(0, -1));
      expect(r.totalMove, 'removal at the end reduces the range').toBeGreaterThan(20);
      expect(r.endValid, 'final offset is a valid offset').toBe(true);
      // Gradual: many intermediate offsets, none of them an abrupt full jump.
      expect(r.steps.length, 'multiple intermediate offsets observed').toBeGreaterThan(3);
      expect(r.maxJump, 'no single-frame jump comparable to the total move')
        .toBeLessThan(r.totalMove);
    });
  }

  test('native clamp delivered before the flush is not user intent (guard)', async ({ page }) => {
    // Regression: removing the last two chips as a batch shrinks the scroll
    // range below the origin, so the browser clamps the offset to the
    // post-removal maximum while `expectedOffset` is still the origin. Firefox
    // delivers that clamp's `scroll` event
    // synchronously, before the next frame's correction flush runs and adopts
    // the clamped offset. The scroll-intent listener must not mistake the clamp
    // for a manual scroll gesture: that cancels the correction and the offset
    // jumps to the final maximum with no tween (a flaky "multiple intermediate
    // offsets" failure). Reproduce the clamp + its synchronous scroll
    // notification deterministically and assert the smooth tween still runs.
    await mount(page, { dir: 'ltr' });
    await armRecorder({ page }, true);
    const clamped = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const host = select._inputContent as HTMLElement;
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -2));
      const state = select._chipRemovalScroll;
      const range = host.scrollWidth - host.clientWidth;
      const clamp = {
        hasState: state !== null,
        sl: Math.round(host.scrollLeft),
        range,
        exp: Math.round(state?.expectedOffset ?? NaN),
      };
      // The native clamp's scroll notification, delivered before the flush
      // (the browser has already clamped `scrollLeft` to `range`).
      host.dispatchEvent(new Event('scroll'));
      return { ...clamp, cancelled: select._chipRemovalScroll === null };
    });
    // The scenario is meaningful on this engine: the clamp landed on the
    // post-removal maximum, below the origin the component expects.
    expect(clamped.hasState, 'batch removal has a pending correction').toBe(true);
    expect(clamped.sl, 'clamp lands on the post-removal maximum').toBe(clamped.range);
    expect(clamped.sl, 'clamp is below the expected origin').toBeLessThan(clamped.exp);
    expect(clamped.cancelled, 'the clamp is not treated as user intent').toBe(false);
    await page.clock.runFor(SETTLE_MS);
    const r = await readProbe({ page });
    expect(r.steps.length, 'the correction tween still runs').toBeGreaterThan(3);
    expect(Math.abs(r.end), 'final offset is a valid offset').toBeLessThanOrEqual(r.range + 1);
    expect(Math.abs(r.end - r.sign * r.range)).toBeLessThanOrEqual(1);
  });

  test('preserves a still-valid offset (no correction) when nothing to correct', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    // Start at a small offset so removing an end chip leaves the offset valid.
    // Position the host before arming: the recorder treats writes as the
    // component's corrections, so the test's own positioning must precede it.
    await page.locator('#issue-142-select').evaluate((select: any) => {
      (select._inputContent as HTMLElement).scrollLeft = 0;
    });
    await armRecorder({ page }, false);
    const r = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -1));
      return true;
    });
    await page.clock.runFor(400);
    const p = await readProbe({ page });
    expect(r).toBe(true);
    expect(p.end).toBe(0);
    expect(p.steps.length).toBe(0);
  });

  test("explicit 'auto' behavior clamps in a single step (no tween)", async ({ page }) => {
    await mount(page, { dir: 'ltr', behavior: 'auto' });
    const r = await recordRemoval(page, (keys) => keys.slice(0, -1));
    expect(r.endValid).toBe(true);
    // No gradual tween: at most the single clamp step.
    expect(r.steps.length).toBeLessThanOrEqual(1);
    expect(Math.abs(r.end - r.sign * r.range)).toBeLessThanOrEqual(1);
  });

  test('reduced motion overrides smooth and clamps immediately', async ({ page }) => {
    await mount(page, { dir: 'ltr', reducedMotion: true });
    const r = await recordRemoval(page, (keys) => keys.slice(0, -1));
    expect(r.endValid).toBe(true);
    expect(r.steps.length).toBeLessThanOrEqual(1);
  });

  test('keeps smooth correction through a custom exit animation', async ({ page }) => {
    await mount(page, { dir: 'ltr', exitAnimationMs: 300 });
    const r = await recordRemoval(page, (keys) => keys.slice(0, -1));
    expect(r.endValid).toBe(true);
    expect(r.steps.length, 'still gradual with an exit animation').toBeGreaterThan(3);
    expect(r.maxJump).toBeLessThan(r.totalMove);
  });

  test('handles a batch removal of the last two chips smoothly', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    const r = await recordRemoval(page, (keys) => keys.slice(0, -2));
    expect(r.endValid).toBe(true);
    expect(r.steps.length).toBeGreaterThan(3);
    expect(r.maxJump).toBeLessThan(r.totalMove);
  });

  test('smooths with variable chip widths', async ({ page }) => {
    const widths = [80, 160, 60, 120, 90, 200, 70, 140, 110, 130, 95, 150];
    await mount(page, { dir: 'ltr', widths });
    const r = await recordRemoval(page, (keys) => keys.slice(0, -1));
    expect(r.endValid).toBe(true);
    expect(r.steps.length).toBeGreaterThan(3);
    expect(r.maxJump).toBeLessThan(r.totalMove);
  });

  test('never uses an animated chip transform as authoritative width', async ({ page }) => {
    // The exiting chip scales to 0.8 during exit; the reserved width must be the
    // layout width, so the final offset stays valid (not over/under corrected).
    await mount(page, { dir: 'ltr', exitAnimationMs: 250 });
    const r = await recordRemoval(page, (keys) => keys.slice(0, -1));
    expect(r.endValid).toBe(true);
    const range = r.range;
    expect(Math.abs(Math.abs(r.end) - range)).toBeLessThanOrEqual(1);
  });

  test('manual scroll during correction wins over the tween', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    await armRecorder({ page }, true);
    await page.locator('#issue-142-select').evaluate((select: any) => {
      const all = select._getSelectedEntries().map((e: any) => e.key);
      (window as any).__issue142.removal = select.setSelectedValues(all.slice(0, -1));
    });
    // Advance into the middle of the tween, then interrupt with a wheel scroll.
    await page.clock.runFor(60);
    await page.locator('#issue-142-select').evaluate((select: any) => {
      const host = select._inputContent as HTMLElement;
      host.scrollLeft = 100;
      host.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, bubbles: true }));
    });
    await page.clock.runFor(500);
    const r = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      await (window as any).__issue142.removal;
      return { final: Math.round(select._inputContent.scrollLeft), hasState: select._chipRemovalScroll !== null };
    });
    // User intent is respected: the tween stops (no active correction remains)
    // and the viewport stays near where the user scrolled, not at the tween
    // target it would have reached on its own.
    expect(r.hasState).toBe(false);
    expect(r.final).toBeLessThan(300);
  });

  test('removal and immediate reselection leaves a valid offset', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    await armRecorder({ page }, true);
    await page.locator('#issue-142-select').evaluate(async (select: any, ids: string[]) => {
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -1));
      if (ids.length === 0) return;
      await select.setSelectedValues(ids);
    }, DEFAULT_IDS);
    await page.clock.runFor(600);
    const r = await readProbe({ page });
    expect(r.hasState).toBe(false);
    expect(r.reservations, 'no reservation nodes leak').toBe(0);
    expect(Math.abs(r.end)).toBeLessThanOrEqual(r.range + 1);
  });

  test('disconnect mid-correction leaks no state or temporary nodes', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    await armRecorder({ page }, true);
    await page.locator('#issue-142-select').evaluate((select: any) => {
      const all = select._getSelectedEntries().map((e: any) => e.key);
      (window as any).__issue142.removal = select.setSelectedValues(all.slice(0, -1));
    });
    // Advance into the correction, then detach while it is still in flight.
    await page.clock.runFor(40);
    const during = await page.locator('#issue-142-select').evaluate((select: any) => {
      const host = select._inputContent as HTMLElement;
      const reservationsDuring = host.querySelectorAll('[data-chip-removal-reservation]').length;
      // Keep a detached reference so post-disconnect state stays observable.
      (window as any).__issue142.detached = { select, host };
      select.remove();
      return reservationsDuring;
    });
    await page.clock.runFor(300);
    const after = await page.evaluate(async () => {
      const { select, host } = (window as any).__issue142.detached as { select: any; host: HTMLElement };
      await (window as any).__issue142.removal;
      return {
        hasState: select._chipRemovalScroll !== null,
        reservations: host.querySelectorAll('[data-chip-removal-reservation]').length,
      };
    });
    // The reservation existed mid-correction (so the test is meaningful) and is
    // fully released on disconnect.
    expect(during).toBeGreaterThan(0);
    expect(after.hasState).toBe(false);
    expect(after.reservations).toBe(0);
  });

  test('non-horizontal mode is unaffected (wrap)', async ({ page }) => {
    await mount(page, { dir: 'ltr', mode: 'wrap' });
    await armRecorder({ page }, false);
    await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -1));
    });
    await page.clock.runFor(300);
    const r = await readProbe({ page });
    expect(r.hasState).toBe(false);
    expect(r.reservations).toBe(0);
  });
});
