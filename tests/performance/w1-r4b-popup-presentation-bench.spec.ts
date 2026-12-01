import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R4B popup-presentation benchmark (real Chromium).
 * Environment-agnostic: loads a UMD path from W1R4B_PERF_UMD and writes JSON to
 * W1R4B_PERF_OUT. Run identically against the W1-R4A baseline and W1-R4B UMDs.
 *
 * Workloads:
 *  1. open/close cycle — logical open then close (inert/aria applied at close,
 *     visual exit armed). Measured end-to-end per cycle.
 *  2. reopen-during-exit — open, close, immediately open (cancels exit).
 *  3. mount/unmount — create host, setItems, connect, disconnect, repeat.
 *
 * To keep timings above performance.now() resolution, each sample runs the
 * workload REPS_INNER times within one REPS_SAMPLES sample; we report p50/p95 of
 * per-operation ms across samples.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R4B_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R4B_PERF_OUT || resolve(here, 'w1-r4b-perf-out.json');

const INNER = 100;
const REPS = 15;

test('popup presentation workloads p50/p95', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(
    async ({ INNER, REPS }) => {
      const now = () => performance.now();
      const quantile = (xs: number[], q: number) => {
        const s = [...xs].sort((a, b) => a - b);
        const idx = Math.min(s.length - 1, Math.floor(q * (s.length - 1)));
        return s[idx];
      };
      const items = Array.from({ length: 50 }, (_, i) => ({ value: 'v' + i, label: 'Item ' + i }));

      const make = () => {
        const el = document.createElement('enhanced-select') as any;
        document.body.appendChild(el);
        el.setItems(items);
        return el;
      };

      const el = make();

      const cycles: number[] = [];
      const reopens: number[] = [];
      for (let s = 0; s < REPS; s += 1) {
        let t0 = now();
        for (let i = 0; i < INNER; i += 1) { el.open(); el.close(); }
        cycles.push((now() - t0) / INNER);

        t0 = now();
        for (let i = 0; i < INNER; i += 1) { el.open(); el.close(); el.open(); }
        reopens.push((now() - t0) / INNER);
        el.close();
      }

      el.remove();

      const mounts: number[] = [];
      for (let s = 0; s < REPS; s += 1) {
        const t0 = now();
        for (let i = 0; i < INNER; i += 1) {
          const h = make();
          h.open(); h.close();
          h.remove();
        }
        mounts.push((now() - t0) / INNER);
      }

      return {
        openClosePerOpMs: { p50: quantile(cycles, 0.5), p95: quantile(cycles, 0.95) },
        reopenDuringExitPerOpMs: { p50: quantile(reopens, 0.5), p95: quantile(reopens, 0.95) },
        mountUnmountPerOpMs: { p50: quantile(mounts, 0.5), p95: quantile(mounts, 0.95) },
      };
    },
    { INNER, REPS },
  );

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
});
