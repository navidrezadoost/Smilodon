import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R6C selected-value resolution benchmark (real Chromium).
 * Env-agnostic via W1R6C_PERF_UMD (+ W1R6C_PERF_OUT). Run against the W1-R6B
 * parent UMD and the W1-R6C UMD to confirm no material regression introduced by
 * moving the async selected-value resolution lifecycle into SelectedValueResolver.
 *
 * Measures the server-side `setSelectedValues` round-trip: reset selection ->
 * call setSelectedValues -> fetchSelectedItems resolves -> registry replace +
 * retention + render/input/emit settle. Uses a synchronous-resolving fetcher so
 * the sample reflects host-side sequencing cost, not network latency.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R6C_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R6C_PERF_OUT || resolve(here, 'w1-r6c-perf-out.json');

test('selected-value resolution round-trip', async ({ page }) => {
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
    const nodeCount = (el: any) => el.shadowRoot.querySelectorAll('*').length;

    const sizes = [100, 1000, 10000];
    const out: Record<string, any> = {};
    for (const n of sizes) {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      // A synchronous-resolving server-side fetcher: return the requested values
      // as items so the resolution completes within a single microtask turn.
      el.updateConfig({
        searchable: true,
        selection: { mode: 'multi', closeOnSelect: false },
        loadMore: { enabled: true, itemsPerLoad: 50 },
        infiniteScroll: { enabled: false, pageSize: 50 },
        serverSide: {
          enabled: true,
          fetchSelectedItems: (values: unknown[]) =>
            Promise.resolve((values as string[]).map((v) => ({ value: v, label: 'Item ' + v }))),
        },
      });
      el.setItems(mkItems(n));

      const REPS = 40;
      const batch = Array.from({ length: 20 }, (_, i) => 'v' + ((i * 37) % n));
      const samples: number[] = [];
      for (let s = 0; s < REPS; s += 1) {
        // Reset selection each round so replacement always has work to do.
        el.setSelectedValues([]);
        const t0 = now();
        await el.setSelectedValues(batch.slice());
        samples.push(now() - t0);
      }
      out[n] = {
        p50: quantile(samples, 0.5),
        p95: quantile(samples, 0.95),
        mean: samples.reduce((a, b) => a + b, 0) / samples.length,
        nodes: nodeCount(el),
        selected: el.getSelectedValues().length,
      };
      el.remove();
    }
    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R6C perf:', JSON.stringify(result));
});
