import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R5C guarded-virtualization benchmark (real Chromium).
 * Environment-agnostic: W1R5C_PERF_UMD (+ W1R5C_PERF_OUT). Run against the
 * W1-R5B parent UMD and the W1-R5C UMD to confirm no material regression.
 *
 * Separates DEFAULT full-mount from GUARDED bounded-window behavior, and
 * measures planning, window updates, geometry (spacers), mounting, DOM nodes,
 * and rough heap. Guarded is a PRIVATE seam (only activatable via the internal
 * `_updateGuardedVirtualWindow`); this harness drives it explicitly and does
 * NOT claim public/production certification.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R5C_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R5C_PERF_OUT || resolve(here, 'w1-r5c-perf-out.json');

test('guarded vs default render workloads', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body style="height:800px"></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const quantile = (xs: number[], q: number) => {
      const s = [...xs].sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
    };
    const mkItems = (n: number) => Array.from({ length: n }, (_, i) => ({ value: 'v' + i, label: 'Item ' + i }));
    const count = (el: any) => el.shadowRoot.querySelectorAll('[part="option"]').length;
    const nodeCount = (el: any) => el.shadowRoot.querySelectorAll('*').length;
    const settle = async (el: any, n: number, deadlineMs = 20000) => {
      const deadline = now() + deadlineMs;
      while (count(el) !== n && now() < deadline) await new Promise((r) => setTimeout(r, 4));
      return count(el);
    };
    const heap = () => (performance as any).memory?.usedJSHeapSize ?? null;

    const sizes = [100, 1000, 10000, 100000];

    // ---- DEFAULT full mount ----
    const def: Record<string, any> = {};
    for (const n of sizes) {
      const samples: number[] = [];
      let mounted = 0, nodes = 0, heapDelta: number | null = null;
      const REPS = n <= 1000 ? 3 : 1;
      for (let s = 0; s < REPS; s += 1) {
        const h0 = heap();
        const el = document.createElement('enhanced-select') as any;
        document.body.appendChild(el);
        el.setItems(mkItems(n));
        const t0 = now();
        el.open();
        mounted = await settle(el, n, 30000);
        samples.push(now() - t0);
        nodes = nodeCount(el);
        const h1 = heap();
        if (h0 !== null && h1 !== null) heapDelta = h1 - h0;
        el.remove();
      }
      def[String(n)] = { p50: quantile(samples, 0.5), mounted, nodes, heapDelta };
    }

    // ---- GUARDED bounded window ----
    // Drive guarded through the same private seam the integration tests use:
    // set items (default path may pre-mount), then re-render into a bounded
    // window by repeatedly applying the guarded window and letting the render
    // pipeline settle. Measures the real bounded DOM the component produces.
    const settleFrames = async () => { for (let i = 0; i < 3; i += 1) await new Promise((r) => requestAnimationFrame(() => r(null))); };
    const grd: Record<string, any> = {};
    for (const n of sizes) {
      const el = document.createElement('enhanced-select') as any;
      el.updateConfig({ estimatedItemHeight: 20 });
      document.body.appendChild(el);
      el.setItems(mkItems(n));
      el.open();
      await new Promise((r) => setTimeout(r, 0));
      const tPlan0 = now();
      el._updateGuardedVirtualWindow(0, 200); // viewport ~10 rows @ 20px
      const planningMs = now() - tPlan0;
      await settleFrames();
      const mounted = count(el);
      const nodes = nodeCount(el);
      const spacers = Array.from(el.shadowRoot.querySelectorAll('[data-virtual-spacer]')).length;
      const upd: number[] = [];
      for (let k = 1; k <= 10; k += 1) {
        const t0 = now();
        el._updateGuardedVirtualWindow(k * 200, 200);
        upd.push(now() - t0);
      }
      await settleFrames();
      const mountedAfterSweep = count(el);
      grd[String(n)] = {
        planningMs,
        mountedRows: mounted,
        mountedAfterSweep,
        mountedBounded: mountedAfterSweep < Math.min(n, 200),
        nodes,
        spacers,
        windowUpdateMs: { p50: quantile(upd, 0.5), p95: quantile(upd, 0.95) },
      };
      el.remove();
    }
    return { defaultFullMount: def, guardedWindow: grd };
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
});
