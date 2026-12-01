import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R9C configuration/attribute reconciliation benchmark (real Chromium).
 * Env-agnostic via W1R9C_PERF_UMD (+ W1R9C_PERF_OUT). Compare parent
 * (W1-R9B 504ec09) vs W1-R9C UMD to confirm the ConfigurationLifecycleCoordinator
 * extraction introduces no updateConfig or attribute-change regression.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R9C_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R9C_PERF_OUT || resolve(here, 'w1-r9c-perf-out.json');

test('updateConfig / attribute reconciliation round-trip', async ({ page }) => {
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
    const measure = (reps: number, fn: () => void) => {
      for (let i = 0; i < 3; i += 1) fn();
      const samples: number[] = [];
      for (let i = 0; i < reps; i += 1) { const t0 = now(); fn(); samples.push(now() - t0); }
      return { p50: quantile(samples, 0.5), p95: quantile(samples, 0.95), mean: samples.reduce((a, b) => a + b, 0) / samples.length };
    };

    const out: Record<string, any> = {};

    // updateConfig round-trip on a connected element (full connected reconciliation)
    const live = document.createElement('enhanced-select') as any;
    live.setItems(mkItems(50));
    document.body.appendChild(live);
    let n = 0;
    out.updateConfig = measure(120, () => {
      live.updateConfig({ placeholder: 'Pick ' + (n++ % 2) });
    });
    document.body.removeChild(live);

    // attribute-change reconciliation (aria-label toggling)
    const attrEl = document.createElement('enhanced-select') as any;
    attrEl.setItems(mkItems(20));
    document.body.appendChild(attrEl);
    let m = 0;
    out.attribute = measure(200, () => {
      attrEl.setAttribute('aria-label', 'Label ' + (m++ % 2));
    });
    document.body.removeChild(attrEl);

    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R9C perf:', JSON.stringify(result));
});
