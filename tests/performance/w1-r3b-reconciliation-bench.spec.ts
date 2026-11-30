import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R3B selection-reconciliation benchmark (real Chromium).
 * Loads UMD from W1R3B_UMD, writes JSON to W1R3B_PERF_OUT. Run identically
 * against the W1-R3A baseline bundle and the W1-R3B bundle.
 *
 * Workloads (the reconciliation surface W1-R3B touched):
 *  - setItems (registry replacement) with small and large selected sets
 *  - setItems reorder (same keys, new order)
 * Sizes 100 / 1,000 / 10,000. Per-call ms via per-workload INNER reps/sample;
 * median + p95 across samples, then median across independent runs.
 *
 * The heavy detach+reappear (setItems([]) + setItems(n)) is measured at
 * N=100/1k only, with INNER=1, to keep total time bounded.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R3B_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R3B_PERF_OUT || resolve(here, 'w1-r3b-perf-out.json');

test('selection reconciliation workloads', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const sizes = [100, 1000, 10000];
    const out: any = {};
    const makeItems = (n: number) => {
      const a = [];
      for (let i = 0; i < n; i += 1) a.push({ value: 'v' + i, label: 'Item ' + i });
      return a;
    };
    const median = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      const m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    const p95 = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)];
    };
    const perCall = (fn: () => void, inner: number, reps: number) => {
      const samples: number[] = [];
      for (let w = 0; w < Math.min(5, reps); w += 1) fn();
      for (let r = 0; r < reps; r += 1) {
        const t = now();
        for (let k = 0; k < inner; k += 1) fn();
        samples.push((now() - t) / inner);
      }
      return { median: median(samples), p95: p95(samples) };
    };

    for (const n of sizes) {
      const el = document.createElement('enhanced-select') as any;
      el.updateConfig({ selection: { mode: 'multi' } });
      document.body.appendChild(el);
      const items = makeItems(n);
      el.setItems(items);
      const rec: any = {};
      // Smaller inner budgets for larger N to keep runtime bounded.
      const inner = n >= 10000 ? 3 : n >= 1000 ? 10 : 30;
      const reps = 7;

      for (const frac of [2, Math.floor(n / 2)]) {
        const label = frac === 2 ? 'small' : 'large';
        const values = items.slice(0, frac).map((it: any) => it.value);
        await el.setSelectedValues(values);
        rec[`setItems_${label}`] = perCall(() => el.setItems(items.slice()), inner, reps);
        const reversed = items.slice().reverse();
        rec[`reorder_${label}`] = perCall(() => el.setItems(reversed.slice()), inner, reps);
        el.setItems(items.slice());
      }

      if (n <= 1000) {
        const half = items.slice(0, Math.floor(n / 2)).map((it: any) => it.value);
        await el.setSelectedValues(half);
        rec.detachReappear = perCall(() => { el.setItems([]); el.setItems(items.slice()); }, 1, 7);
      }

      out['n' + n] = rec;
      el.remove();
    }
    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
});
