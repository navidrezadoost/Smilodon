import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R5B render-execution benchmark (real Chromium).
 * Environment-agnostic: loads a UMD path from W1R5B_PERF_UMD and writes JSON to
 * W1R5B_PERF_OUT. Run identically against the W1-R5A baseline and W1-R5B UMDs
 * to confirm the DOM-realization / scheduling extraction added no regression.
 *
 * NOTE: the default path fully mounts the complete dataset (chunked completion
 * only paces realization). These numbers describe full-mount cost and DOM node
 * count — this is NOT memory-bounded virtualization.
 *
 * Workloads:
 *  1. initial render (open) at N items — full mount, measured to settle.
 *  2. repeated filtering (setItems to an alternating narrower/wide set).
 *  3. repeated dataset replacement (setItems to a fresh dataset each cycle).
 *
 * DOM node count: reported once per dataset size after mount.
 * Scheduling overhead: derived by comparing full-mount cost across N to look
 * for super-linear blow-up introduced by per-cycle bookkeeping.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R5B_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R5B_PERF_OUT || resolve(here, 'w1-r5b-perf-out.json');

test('render-execution workloads p50/p95', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body style="height:800px"></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const quantile = (xs: number[], q: number) => {
      const s = [...xs].sort((a, b) => a - b);
      const idx = Math.min(s.length - 1, Math.floor(q * (s.length - 1)));
      return s[idx];
    };
    const mkItems = (n: number, prefix = 'Item') =>
      Array.from({ length: n }, (_, i) => ({ value: 'v' + i, label: `${prefix} ${i}` }));
    const count = (el: any) => el.shadowRoot.querySelectorAll('[part="option"]').length;

    // Wait until the mount settles to `n` options (bounded poll).
    const settle = async (el: any, n: number) => {
      const deadline = now() + 15000;
      while (count(el) !== n && now() < deadline) {
        await new Promise((r) => setTimeout(r, 4));
      }
      return count(el);
    };

    // --- 1. initial render (open) at increasing N: full mount measured to settle
    const sizes = [100, 500, 1000, 2000];
    const initial: Record<string, { p50: number; p95: number; mounted: number; samples: number }> = {};
    for (const n of sizes) {
      const samples: number[] = [];
      let mounted = 0;
      const REPS = n <= 500 ? 7 : 3; // fewer reps at large N (each mount is heavy)
      for (let s = 0; s < REPS; s += 1) {
        const el = document.createElement('enhanced-select') as any;
        document.body.appendChild(el);
        el.setItems(mkItems(n));
        const t0 = now();
        el.open();
        mounted = await settle(el, n);
        samples.push(now() - t0);
        el.remove();
      }
      initial[String(n)] = {
        p50: quantile(samples, 0.5),
        p95: quantile(samples, 0.95),
        mounted,
        samples: samples.length,
      };
    }

    // --- 2. repeated filtering: alternate full (600) <-> filtered (60)
    const filterEl = document.createElement('enhanced-select') as any;
    document.body.appendChild(filterEl);
    filterEl.setItems(mkItems(600));
    filterEl.open();
    await settle(filterEl, 600);
    const filterSamples: number[] = [];
    const FILTER_REPS = 10;
    for (let i = 0; i < FILTER_REPS; i += 1) {
      const n = i % 2 === 0 ? 60 : 600;
      const t0 = now();
      filterEl.setItems(mkItems(n));
      await settle(filterEl, n);
      filterSamples.push(now() - t0);
    }
    filterEl.remove();

    // --- 3. repeated dataset replacement: fresh 400-item set each cycle
    const replEl = document.createElement('enhanced-select') as any;
    document.body.appendChild(replEl);
    replEl.setItems(mkItems(400));
    replEl.open();
    await settle(replEl, 400);
    const replaceSamples: number[] = [];
    const REPLACE_REPS = 10;
    for (let i = 0; i < REPLACE_REPS; i += 1) {
      const t0 = now();
      replEl.setItems(mkItems(400, 'R' + i));
      await settle(replEl, 400);
      replaceSamples.push(now() - t0);
    }
    replEl.remove();

    // --- DOM node count per dataset size (after mount)
    const domNodes: Record<string, number> = {};
    for (const n of [100, 500, 1000, 2000]) {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems(mkItems(n));
      el.open();
      await settle(el, n);
      domNodes[String(n)] = el.shadowRoot.querySelectorAll('*').length;
      el.remove();
    }

    return {
      initialRenderMs: initial,
      repeatedFilterMs: { p50: quantile(filterSamples, 0.5), p95: quantile(filterSamples, 0.95) },
      datasetReplacementMs: { p50: quantile(replaceSamples, 0.5), p95: quantile(replaceSamples, 0.95) },
      shadowDomNodesAfterMount: domNodes,
    };
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
});
