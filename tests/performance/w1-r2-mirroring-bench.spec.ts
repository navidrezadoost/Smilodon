import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R2 mirroring workload benchmark (real Chromium). Environment-agnostic:
 * loads a UMD path from W1R2_UMD env var and writes JSON to W1R2_PERF_OUT.
 * Run identically against baseline (c3509b7) and W1-R2 bundles.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R2_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R2_PERF_OUT || resolve(here, 'w1-r2-perf-out.json');

test('mirroring workloads', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  // deterministic fetch for link stylesheets
  await page.addScriptTag({
    content: `
      window.__fetchCount = 0;
      window.fetch = async function(url){
        window.__fetchCount++;
        return { ok: true, text: async () => '.bench-x { color: rgb(1,1,1); }' };
      };
    `,
  });
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const renderer = (item: any) => {
      const d = document.createElement('div');
      d.className = 'bench-opt';
      d.textContent = item?.label ?? '';
      return d;
    };
    const samples = (n: number, fn: () => void) => {
      const arr: number[] = [];
      for (let i = 0; i < n; i += 1) {
        const t = now();
        fn();
        arr.push(now() - t);
      }
      arr.sort((a, b) => a - b);
      return {
        p50: arr[Math.floor(arr.length * 0.5)],
        p95: arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))],
        n,
      };
    };

    // A. custom-renderer connection latency (activate mirroring + connect)
    const connect = [];
    for (let i = 0; i < 15; i += 1) {
      const el = document.createElement('enhanced-select') as any;
      el.optionRenderer = renderer;
      const t = now();
      document.body.appendChild(el);
      await sleep(0);
      connect.push(now() - t);
      el.remove();
    }
    connect.sort((a, b) => a - b);

    // B. multiple simultaneous instances
    const multi = now();
    const instances: any[] = [];
    for (let i = 0; i < 20; i += 1) {
      const el = document.createElement('enhanced-select') as any;
      el.optionRenderer = renderer;
      document.body.appendChild(el);
      instances.push(el);
    }
    await sleep(30);
    const multiMs = now() - multi;
    instances.forEach((el) => el.remove());

    // C. global stylesheet mutation sync
    const el = document.createElement('enhanced-select') as any;
    el.optionRenderer = renderer;
    document.body.appendChild(el);
    await sleep(10);
    const mutation = samples(20, () => {
      const s = document.createElement('style');
      s.textContent = '.bench-mut' + Math.random() + '{color:red}';
      document.head.appendChild(s);
    });
    await sleep(30);

    // D. theme switching (host class toggle)
    const theme = samples(30, () => {
      el.classList.toggle('dark');
    });
    await sleep(20);

    // E. enable/disable cycles (mirroring setup/teardown)
    const enable = samples(20, () => {
      el.optionRenderer = renderer;
      el.optionRenderer = undefined;
    });

    // F. disconnect/reconnect cycles
    const cycle = samples(20, () => {
      el.remove();
      document.body.appendChild(el);
    });
    await sleep(10);

    // G. retained DOM: mirrored containers after disposal
    const disposable: any[] = [];
    for (let i = 0; i < 10; i += 1) {
      const d = document.createElement('enhanced-select') as any;
      d.optionRenderer = renderer;
      document.body.appendChild(d);
      disposable.push(d);
    }
    await sleep(30);
    disposable.forEach((d) => d.remove());
    const retainedPerInstance = disposable.map((d) =>
      d.shadowRoot.querySelectorAll('div[data-smilodon-global-styles]').length);

    el.remove();
    return {
      connectP50: connect[Math.floor(connect.length * 0.5)],
      connectP95: connect[Math.min(connect.length - 1, Math.floor(connect.length * 0.95))],
      multi20Ms: multiMs,
      mutation,
      theme,
      enable,
      cycle,
      retainedPerInstance,
      fetchCount: (window as any).__fetchCount,
    };
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
});
