import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R3A selection-synchronization benchmark (real Chromium).
 * Environment-agnostic: loads a UMD path from W1R3A_UMD and writes JSON to W1R3A_PERF_OUT.
 * Run identically against baseline (32185ad) and W1-R3A bundles.
 *
 * Isolates the SELECTION-COMPATIBILITY projection cost (the extracted concern)
 * from option rendering, so 10k-record cases stay measurable:
 *  - projection: engine.selectedKeys -> legacy selectedIndices/selectedItems  (_syncLegacySelectionFromEngine)
 *  - entry resolution: engine.selectedKeys + registry/cache -> entries       (_getSelectedEntries)
 *  - end-to-end setSelectedValues at 100/1k (includes render)
 *
 * Engine authority is `_engine.state.selectedKeys` (a getter; the state object
 * is not writable). Selection is therefore installed through the real public
 * API `setSelectedValues`, after which the projection path is exercised.
 * To keep per-call timings above `performance.now()` resolution, each timed
 * sample runs the target operation INNER times; reported value is median of
 * per-call ms (sample / INNER).
 *
 * Sizes: 100 / 1,000 / 10,000 records; small (2) and large (50%) selected sets.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R3A_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R3A_PERF_OUT || resolve(here, 'w1-r3a-perf-out.json');

const INNER = 200; // inner repetitions per timed sample
const REPS = 9; // timed samples

test('selection synchronization workloads', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(
    async ({ INNER, REPS }) => {
      const now = () => performance.now();
      const sizes = [100, 1000, 10000];
      const out: any = {};

      const makeItems = (n: number) => {
        const arr = [];
        for (let i = 0; i < n; i += 1) arr.push({ value: 'v' + i, label: 'Item ' + i });
        return arr;
      };
      const median = (a: number[]) => {
        const s = [...a].sort((x, y) => x - y);
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
      };
      // Returns median PER-CALL ms, with INNER inner reps per sample to escape timer resolution.
      const timePerCall = (fn: () => void) => {
        const samples: number[] = [];
        // Warmup
        for (let w = 0; w < INNER; w += 1) fn();
        for (let r = 0; r < REPS; r += 1) {
          const t = now();
          for (let k = 0; k < INNER; k += 1) fn();
          samples.push((now() - t) / INNER);
        }
        return median(samples);
      };

      for (const n of sizes) {
        const el = document.createElement('enhanced-select') as any;
        el.updateConfig({ selection: { mode: 'multi' } });
        document.body.appendChild(el);
        const items = makeItems(n);
        el.setItems(items); // builds registry

        const runFor = async (selectedCount: number) => {
          const values = items.slice(0, selectedCount).map((it: any) => it.value);
          await el.setSelectedValues(values);
          // Verify engine authority actually installed the keys.
          const engineKeys = el._engine.state.selectedKeys.size;
          // The extracted projection: selectedKeys -> legacy indices/items.
          const projectionMs = timePerCall(() => el._syncLegacySelectionFromEngine());
          // Entry resolution: selectedKeys + registry/cache -> entries.
          const entriesMs = timePerCall(() => el._getSelectedEntries());
          // Consistency: legacy projection count must match engine keys.
          el._syncLegacySelectionFromEngine();
          const legacyCount = el._state.selectedIndices.size;
          const entryCount = el._getSelectedEntries().length;
          return {
            projectionMs,
            entriesMs,
            selected: selectedCount,
            engineKeys,
            legacyCount,
            entryCount,
          };
        };

        const small = await runFor(2);
        const large = await runFor(Math.floor(n / 2));

        out['n' + n] = { small, large };
        el.remove();
      }

      // end-to-end setSelectedValues (includes render) at 100 and 1k only
      const e2e: any = {};
      for (const n of [100, 1000]) {
        const el = document.createElement('enhanced-select') as any;
        el.updateConfig({ selection: { mode: 'multi' } });
        document.body.appendChild(el);
        const items = makeItems(n);
        el.setItems(items);
        const values = items.slice(0, Math.floor(n / 2)).map((it: any) => it.value);
        const samples: number[] = [];
        for (let r = 0; r < 5; r += 1) {
          el.clear();
          const t = now();
          await el.setSelectedValues(values);
          samples.push(now() - t);
        }
        e2e['n' + n] = { p50: median(samples), selected: values.length };
        el.remove();
      }
      out.endToEndSetSelectedValues = e2e;

      return out;
    },
    { INNER, REPS },
  );

  writeFileSync(OUT, JSON.stringify(result, null, 2));
});
