import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R11B navigation-execution benchmark (real Chromium).
 *
 * Environment-agnostic: loads a UMD path from W1R11B_PERF_UMD and writes JSON to
 * W1R11B_PERF_OUT. Run identically against the R11B parent (ce04d00) UMD and the
 * R11B HEAD UMD to prove that delegating keyboard-intent dispatch to
 * `NavigationExecutor` adds no measurable per-keystroke overhead.
 *
 * Workloads (end-to-end keydown dispatch on the combobox input):
 *  1. move-pair   — alternating ArrowDown/ArrowUp over a fixed open list with an
 *     active option (move dispatch path).
 *  2. boundary    — Home/End alternating (boundary dispatch path incl. target
 *     resolution + _setActive).
 *  3. mixed-nav   — a rotation of ArrowDown/ArrowUp/Home/End/PageDown/PageUp that
 *     exercises every executable intent in the executor switch.
 *
 * Reported value is the median of per-sample ms; each inner loop alternates keys
 * so per-call timings stay above performance.now() resolution.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R11B_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R11B_PERF_OUT || resolve(here, 'w1-r11b-perf-out.json');

const INNER = 400;
const REPS = 9;

test('navigation execution workloads', async ({ page }) => {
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

      const measure = (fn: () => void, opsPerSample: number): number[] => {
        const samples: number[] = [];
        for (let r = 0; r < REPS; r += 1) {
          const t0 = now();
          for (let i = 0; i < INNER; i += 1) fn();
          samples.push((now() - t0) / opsPerSample);
        }
        return samples;
      };

      // Workload 1: move pair (ArrowDown + ArrowUp => 2 ops/sample-iteration).
      const moveSamples = measure(() => { fire('ArrowDown'); fire('ArrowUp'); }, 2);

      // Workload 2: boundary (Home + End => 2 ops).
      const boundarySamples = measure(() => { fire('Home'); fire('End'); }, 2);

      // Workload 3: mixed 6-key rotation.
      const mixKeys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'];
      const mixSamples = measure(() => { for (const k of mixKeys) fire(k); }, mixKeys.length);

      return {
        movePerKeyMs: median(moveSamples),
        boundaryPerKeyMs: median(boundarySamples),
        mixedPerKeyMs: median(mixSamples),
      };
    },
    { INNER, REPS },
  );

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
});
