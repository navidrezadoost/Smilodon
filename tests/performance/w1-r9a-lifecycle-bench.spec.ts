import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R9A connection-lifecycle benchmark (real Chromium).
 * Env-agnostic via W1R9A_PERF_UMD (+ W1R9A_PERF_OUT). Compare parent
 * (W1-R8 ae4189b) vs W1-R9A UMD to confirm the ConnectionLifecycleCoordinator
 * extraction introduces no connect/disconnect/teardown regression.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R9A_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R9A_PERF_OUT || resolve(here, 'w1-r9a-perf-out.json');

test('connect/disconnect/reconnect round-trip', async ({ page }) => {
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
      // warmup
      for (let i = 0; i < 3; i += 1) fn();
      const samples: number[] = [];
      for (let i = 0; i < reps; i += 1) { const t0 = now(); fn(); samples.push(now() - t0); }
      return {
        p50: quantile(samples, 0.5),
        p95: quantile(samples, 0.95),
        mean: samples.reduce((a, b) => a + b, 0) / samples.length,
      };
    };

    const out: Record<string, any> = {};

    // connect+disconnect round-trip on a small list
    out.connect = measure(60, () => {
      const el = document.createElement('enhanced-select') as any;
      el.setItems(mkItems(20));
      document.body.appendChild(el);
      document.body.removeChild(el);
    });

    // reconnect round-trip (append, remove, append, remove) on the same instance
    out.reconnect = measure(60, () => {
      const el = document.createElement('enhanced-select') as any;
      el.setItems(mkItems(20));
      for (let r = 0; r < 3; r += 1) {
        document.body.appendChild(el);
        document.body.removeChild(el);
      }
    });

    // connect with a larger list (open) then disconnect
    out.connect_large = measure(20, () => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems(mkItems(1000));
      el.open();
      document.body.removeChild(el);
    });

    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R9A perf:', JSON.stringify(result));
});
