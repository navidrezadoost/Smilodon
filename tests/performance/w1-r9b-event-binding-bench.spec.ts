import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R9B interactive-event-binding benchmark (real Chromium).
 * Env-agnostic via W1R9B_PERF_UMD (+ W1R9B_PERF_OUT). Compare parent
 * (W1-R9A 3888abf) vs W1-R9B UMD to confirm the InteractiveEventBinding
 * extraction introduces no connect or interaction regression.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R9B_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R9B_PERF_OUT || resolve(here, 'w1-r9b-perf-out.json');

test('connect / rebind / interaction round-trip', async ({ page }) => {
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

    // connect (now includes interactive bind) + disconnect round-trip
    out.connect = measure(60, () => {
      const el = document.createElement('enhanced-select') as any;
      el.setItems(mkItems(20));
      document.body.appendChild(el);
      document.body.removeChild(el);
    });

    // reconnect cycle (rebind + unbind each time)
    out.reconnect = measure(60, () => {
      const el = document.createElement('enhanced-select') as any;
      el.setItems(mkItems(20));
      for (let r = 0; r < 3; r += 1) { document.body.appendChild(el); document.body.removeChild(el); }
    });

    // keyboard interaction latency (keydown handler path) on a connected element
    const live = document.createElement('enhanced-select') as any;
    live.setItems(mkItems(50));
    document.body.appendChild(live);
    live.open();
    const input = live.shadowRoot.querySelector('input') as HTMLInputElement;
    out.keydown = measure(200, () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    document.body.removeChild(live);

    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R9B perf:', JSON.stringify(result));
});
