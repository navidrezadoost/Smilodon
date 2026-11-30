import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R7 custom-option realization benchmark (real Chromium).
 * Env-agnostic via W1R7_PERF_UMD (+ W1R7_PERF_OUT). Run against the W1-R6C
 * parent UMD and the W1-R7 UMD to confirm no regression introduced by moving
 * custom-option DOM normalization into CustomOptionRealizer.
 *
 * Measures the render round-trip of N custom options produced by an
 * `optionRenderer`, including re-render of cached elements that re-normalizes
 * them through the realizer.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R7_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R7_PERF_OUT || resolve(here, 'w1-r7-perf-out.json');

test('custom-option realization round-trip', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body style="height:800px"></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const quantile = (xs: number[], q: number) => {
      const s = [...xs].sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
    };
    const mkItems = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'i' + i, value: 'v' + i, label: 'Item ' + i }));

    const sizes = [100, 1000, 3000];
    const out: Record<string, any> = {};
    for (const n of sizes) {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      const cache = new Map<string, HTMLElement>();
      el.optionRenderer = (item: any) => {
        let node = cache.get(item.id);
        if (!node) {
          node = document.createElement('div');
          node.textContent = item.label;
          cache.set(item.id, node);
        }
        return node;
      };
      el.updateConfig({ searchable: false, selection: { mode: 'multi', closeOnSelect: false } });

      const REPS = 30;
      const samples: number[] = [];
      for (let s = 0; s < REPS; s += 1) {
        const t0 = now();
        el.setItems(mkItems(n));
        samples.push(now() - t0);
      }
      out[n] = {
        p50: quantile(samples, 0.5),
        p95: quantile(samples, 0.95),
        mean: samples.reduce((a, b) => a + b, 0) / samples.length,
        nodes: el.shadowRoot.querySelectorAll('[part="option"]').length,
      };
      el.remove();
    }
    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R7 perf:', JSON.stringify(result));
});
