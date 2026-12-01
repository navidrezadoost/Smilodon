import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R4A keyboard-intent benchmark (real Chromium).
 * Environment-agnostic: loads a UMD path from W1R4A_PERF_UMD and writes JSON to
 * W1R4A_PERF_OUT. Run identically against the W1-R3B baseline and W1-R4A UMDs.
 *
 * Two workloads:
 *  1. intent-resolution — pure cost of deciding one keystroke through the public
 *     keydown handler's decision path, measured as end-to-end keydown dispatch on
 *     the combobox input over a fixed open list with an active option (exercises
 *     the interpreter + move dispatch). This isolates per-key overhead.
 *  2. nav-sequence — end-to-end navigation latency: 200x ArrowDown over a 100-item
 *     list; reports total and per-key ms.
 *
 * To keep per-call timings above performance.now() resolution, each timed sample
 * runs the target INNER times; reported value is median of per-sample ms.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R4A_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R4A_PERF_OUT || resolve(here, 'w1-r4a-perf-out.json');

const INNER = 500;
const REPS = 9;

test('keyboard intent + navigation workloads', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(
    async ({ INNER, REPS }) => {
      const now = () => performance.now();
      const median = (xs: number[]) => {
        const s = [...xs].sort((a, b) => a - b);
        return s[Math.floor(s.length / 2)];
      };

      const items = Array.from({ length: 100 }, (_, i) => ({ value: 'v' + i, label: 'Item ' + i }));
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems(items);
      const input = el.shadowRoot.querySelector('[part="input"]');
      const fire = (key: string) => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      };
      el.open();
      fire('ArrowDown'); fire('ArrowDown'); // establish active

      // Workload 1: intent-resolution (ArrowUp while open => move, cheap).
      const intentSamples: number[] = [];
      for (let r = 0; r < REPS; r += 1) {
        const t0 = now();
        for (let i = 0; i < INNER; i += 1) {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
        }
        intentSamples.push((now() - t0) / (INNER * 2));
      }

      // Workload 2: nav-sequence — 200 ArrowDown from top.
      const navSamples: number[] = [];
      for (let r = 0; r < REPS; r += 1) {
        fire('Home');
        const t0 = now();
        for (let i = 0; i < 200; i += 1) fire('ArrowDown');
        navSamples.push(now() - t0);
      }

      return {
        intentPerKeyMs: median(intentSamples),
        nav200TotalMs: median(navSamples),
        navPerKeyMs: median(navSamples) / 200,
      };
    },
    { INNER, REPS },
  );

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
});
