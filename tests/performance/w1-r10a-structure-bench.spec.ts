import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R10A component-structure benchmark (real Chromium).
 * Env-agnostic via W1R10A_PERF_UMD (+ W1R10A_PERF_OUT). Compare parent (W1-R9
 * 2c164f2) vs W1-R10A UMD to confirm the static-structure ownership extraction
 * introduces no construction / first-connect / reconnect regression and adds no
 * duplicate DOM nodes.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R10A_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R10A_PERF_OUT || resolve(here, 'w1-r10a-perf-out.json');

test('construction / first-connect / reconnect', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body style="height:800px"></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const quantile = (xs: number[], q: number) => {
      const s = [...xs].sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
    };
    const measure = (reps: number, fn: () => void) => {
      for (let i = 0; i < 5; i += 1) fn();
      const samples: number[] = [];
      for (let i = 0; i < reps; i += 1) { const t0 = now(); fn(); samples.push(now() - t0); }
      return { p50: quantile(samples, 0.5), p95: quantile(samples, 0.95), mean: samples.reduce((a, b) => a + b, 0) / samples.length };
    };
    const mkItems = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'i' + i, value: 'v' + i, label: 'Item ' + i }));

    const out: Record<string, any> = {};

    // Construction: create + (shadow built in constructor) then discard.
    out.construction = measure(300, () => { const e = document.createElement('enhanced-select'); (e as any).setItems(mkItems(10)); });

    // First connect.
    out.firstConnect = measure(300, () => {
      const e = document.createElement('enhanced-select') as any; e.setItems(mkItems(20));
      document.body.appendChild(e); document.body.removeChild(e);
    });

    // Reconnect (already-constructed element re-attached).
    const persist = document.createElement('enhanced-select') as any; persist.setItems(mkItems(20));
    document.body.appendChild(persist); document.body.removeChild(persist);
    out.reconnect = measure(300, () => { document.body.appendChild(persist); document.body.removeChild(persist); });

    // DOM node counts of one connected instance (single-element authority check).
    const probe = document.createElement('enhanced-select') as any; probe.setItems(mkItems(30));
    document.body.appendChild(probe);
    const shadow: ShadowRoot = probe.shadowRoot;
    out.domNodes = { total: shadow.querySelectorAll('*').length,
      containers: shadow.querySelectorAll('.select-container').length,
      dropdowns: shadow.querySelectorAll('.select-dropdown').length,
      optionsContainers: shadow.querySelectorAll('.options-container').length };
    document.body.removeChild(probe);

    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R10A perf:', JSON.stringify(result));
});
