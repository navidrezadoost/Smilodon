import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R13B recovery-performance characterization (real Chromium).
 *
 * Environment-agnostic: loads a UMD from W1R13B_PERF_UMD, writes JSON to
 * W1R13B_PERF_OUT. Datasets: 100 / 1000 / 10000 logical records.
 *
 * Measures per-workload p50/p95 over REPS samples (INNER ops/sample):
 *  - open            : open popup over N items (render-plan construction + mount of filtered set)
 *  - close           : close the popup
 *  - selectedReconcile: setSelectedValues over N items with a fixed selection
 *  - keyboard        : ArrowDown/ArrowUp pair over an open list
 *  - connect/disconnect: append + remove the element (lifecycle)
 *
 * Default incremental rendering mounts the FULL filtered set (no virtualization
 * by default); guarded viewport virtualization is private and default-off.
 * Reported values exclude first-call warmup.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R13B_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R13B_PERF_OUT || resolve(here, 'w1-r13b-perf-out.json');

const REPS = 9;
const SIZES = [100, 1000, 10000];

test('recovery performance workloads', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async ({ REPS, SIZES }) => {
    const now = () => performance.now();
    const pct = (xs: number[], p: number) => {
      const s = [...xs].sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
    };

    const out: Record<string, unknown> = {};
    for (const N of SIZES) {
      const items = Array.from({ length: N }, (_, i) => ({ value: 'v' + i, label: 'Item ' + i }));
      const samples: Record<string, number[]> = { open: [], close: [], selected: [], keyboard: [] };

      for (let r = 0; r < REPS; r += 1) {
        // open + close (fresh element each sample to bound DOM growth)
        const el = document.createElement('enhanced-select') as any;
        el.setItems(items);
        document.body.appendChild(el);
        let t0 = now(); el.open(); samples.open.push(now() - t0);
        t0 = now(); el.close(); samples.close.push(now() - t0);
        document.body.removeChild(el);

        // selected reconciliation
        const el2 = document.createElement('enhanced-select') as any;
        el2.setItems(items);
        document.body.appendChild(el2);
        const pick = [items[0].value, items[N - 1].value];
        t0 = now();
        await el2.setSelectedValues(pick);
        samples.selected.push(now() - t0);

        // keyboard pair over open list
        el2.open();
        const input = el2.shadowRoot.querySelector('[part="input"]');
        const fire = (k: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        fire('ArrowDown');
        t0 = now();
        for (let i = 0; i < 20; i += 1) { fire('ArrowDown'); fire('ArrowUp'); }
        samples.keyboard.push((now() - t0) / 20);
        document.body.removeChild(el2);
      }

      out[String(N)] = {
        nodesMountedPerOpen: N,
        open: { p50: pct(samples.open, 50), p95: pct(samples.open, 95) },
        close: { p50: pct(samples.close, 50), p95: pct(samples.close, 95) },
        selectedReconcile: { p50: pct(samples.selected, 50), p95: pct(samples.selected, 95) },
        keyboardPerStep: { p50: pct(samples.keyboard, 50), p95: pct(samples.keyboard, 95) },
      };
    }

    // connect/disconnect lifecycle (N=100)
    const lifecycle: number[] = [];
    for (let r = 0; r < REPS; r += 1) {
      const el = document.createElement('enhanced-select') as any;
      el.setItems(Array.from({ length: 100 }, (_, i) => ({ value: 'v' + i, label: 'I' + i })));
      const t0 = now();
      document.body.appendChild(el);
      document.body.removeChild(el);
      lifecycle.push(now() - t0);
    }
    out.connectDisconnect = { p50: pct(lifecycle, 50), p95: pct(lifecycle, 95) };
    out.meta = { reps: REPS, ranAt: new Date().toISOString(), userAgent: navigator.userAgent };
    return out;
  }, { REPS, SIZES });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log('R13B-PERF ' + JSON.stringify(result));
});
