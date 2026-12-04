import { expect, test } from '@playwright/test';

// Issue #142 — Smooth horizontal scroll correction on chip removal.
//
// Removing a chip from the inline end of a horizontal multi-select reduces the
// scroll range. Before the fix the browser clamped `scrollLeft` in a single
// frame (an abrupt jump). The fix reserves the removed chips' width while the
// correction animates toward the new maximum and only releases it once the
// offset is valid, so movement is gradual and the final offset is correct.
//
// Smoothness is asserted from the sequence of `scroll` events: every
// programmatic `scrollLeft` write drives a discrete scroll event, so a gradual
// correction yields many intermediate offsets, while an abrupt clamp yields a
// single large step. This signal is reliable in headed and headless engines
// alike (unlike sampling scrollLeft in a polled rAF loop, which headless
// coalesces).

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

async function mount(page: any, opts: ProbeConfig = {}) {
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

/** Scroll fully to the inline end and return a reader that records every
 *  distinct scroll offset that occurs from a removal. */
async function recordRemoval(
  page: any,
  removeKeys: (currentKeys: string[]) => string[],
) {
  return await page.locator('#issue-142-select').evaluate(async (select: any, removeFn: string) => {
    const host = select._inputContent as HTMLElement;
    const rtl = getComputedStyle(host).direction === 'rtl';
    const sign = rtl ? -1 : 1;
    host.scrollLeft = sign * host.scrollWidth;
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    const start = host.scrollLeft;
    const steps: number[] = [];
    const onScroll = () => {
      const v = Math.round(host.scrollLeft);
      if (steps.length === 0 || steps[steps.length - 1] !== v) steps.push(v);
    };
    host.addEventListener('scroll', onScroll);

    // eslint-disable-next-line no-new-func
    const remove = new Function('keys', `return (${removeFn})(keys);`) as (k: string[]) => string[];
    const all = select._getSelectedEntries().map((e: any) => e.key);
    const next = remove(all);
    await select.setSelectedValues(next);
    // Allow exit animations + the correction tween to finish.
    await new Promise<void>((r) => setTimeout(r, 700));
    host.removeEventListener('scroll', onScroll);

    const end = host.scrollLeft;
    const range = host.scrollWidth - host.clientWidth;
    let maxJump = 0;
    for (let i = 1; i < steps.length; i += 1) {
      maxJump = Math.max(maxJump, Math.abs(steps[i] - steps[i - 1]));
    }
    return {
      rtl,
      sign,
      start,
      end,
      range,
      steps,
      maxJump,
      totalMove: Math.abs(end - start),
      // Final offset must be a valid offset within [0, range].
      endValid: Math.abs(end) <= range + 1 && Math.abs(end) >= -1,
    };
  }, removeKeys.toString());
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

  test('preserves a still-valid offset (no correction) when nothing to correct', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    // Start at a small offset so removing an end chip leaves the offset valid.
    const r = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const host = select._inputContent as HTMLElement;
      host.scrollLeft = 0;
      await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
      const start = host.scrollLeft;
      const steps: number[] = [];
      host.addEventListener('scroll', () => {
        const v = Math.round(host.scrollLeft);
        if (steps.length === 0 || steps[steps.length - 1] !== v) steps.push(v);
      });
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -1));
      await new Promise<void>((res) => setTimeout(res, 400));
      return { start, end: host.scrollLeft, steps };
    });
    expect(r.start).toBe(0);
    // A valid offset (start of row) is never moved.
    expect(r.end).toBe(0);
    expect(r.steps.length).toBe(0);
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
    const r = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const host = select._inputContent as HTMLElement;
      host.scrollLeft = host.scrollWidth;
      await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
      const all = select._getSelectedEntries().map((e: any) => e.key);
      const p = select.setSelectedValues(all.slice(0, -1));
      // Interrupt mid-tween with a wheel scroll toward the start.
      await new Promise<void>((res) => setTimeout(res, 60));
      host.scrollLeft = 100;
      host.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, bubbles: true }));
      await p;
      await new Promise<void>((res) => setTimeout(res, 500));
      return { final: Math.round(host.scrollLeft), hasState: select._chipRemovalScroll !== null };
    });
    // User intent is respected: the tween stops (no active correction remains)
    // and the viewport stays near where the user scrolled, not at the tween
    // target (~1422) it would have reached on its own.
    expect(r.hasState).toBe(false);
    expect(r.final).toBeLessThan(300);
  });

  test('removal and immediate reselection leaves a valid offset', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    const r = await page.locator('#issue-142-select').evaluate(async (select: any, ids: string[]) => {
      const host = select._inputContent as HTMLElement;
      host.scrollLeft = host.scrollWidth;
      await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -1));
      await select.setSelectedValues(ids);
      await new Promise<void>((res) => setTimeout(res, 600));
      return {
        final: Math.round(host.scrollLeft),
        range: host.scrollWidth - host.clientWidth,
        hasState: select._chipRemovalScroll !== null,
        reservations: host.querySelectorAll('[data-chip-removal-reservation]').length,
      };
    }, DEFAULT_IDS);
    expect(r.hasState).toBe(false);
    expect(r.reservations, 'no reservation nodes leak').toBe(0);
    expect(Math.abs(r.final)).toBeLessThanOrEqual(r.range + 1);
  });

  test('disconnect mid-correction leaks no state or temporary nodes', async ({ page }) => {
    await mount(page, { dir: 'ltr' });
    const res = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const host = select._inputContent as HTMLElement;
      host.scrollLeft = host.scrollWidth;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const all = select._getSelectedEntries().map((e: any) => e.key);
      const p = select.setSelectedValues(all.slice(0, -1));
      // Detach while the correction is still in flight.
      await new Promise<void>((r) => setTimeout(r, 40));
      const reservationsDuring = host.querySelectorAll('[data-chip-removal-reservation]').length;
      select.remove();
      await p;
      await new Promise<void>((r) => setTimeout(r, 300));
      return {
        reservationsDuring,
        hasState: select._chipRemovalScroll !== null,
        reservations: host.querySelectorAll('[data-chip-removal-reservation]').length,
      };
    });
    // The reservation existed mid-correction (so the test is meaningful) and is
    // fully released on disconnect.
    expect(res.reservationsDuring).toBeGreaterThan(0);
    expect(res.hasState).toBe(false);
    expect(res.reservations).toBe(0);
  });

  test('non-horizontal mode is unaffected (wrap)', async ({ page }) => {
    await mount(page, { dir: 'ltr', mode: 'wrap' });
    const r = await page.locator('#issue-142-select').evaluate(async (select: any) => {
      const host = select._inputContent as HTMLElement;
      const all = select._getSelectedEntries().map((e: any) => e.key);
      await select.setSelectedValues(all.slice(0, -1));
      await new Promise<void>((res) => setTimeout(res, 300));
      return {
        hasState: select._chipRemovalScroll !== null,
        reservations: host.querySelectorAll('[data-chip-removal-reservation]').length,
      };
    });
    expect(r.hasState).toBe(false);
    expect(r.reservations).toBe(0);
  });
});
