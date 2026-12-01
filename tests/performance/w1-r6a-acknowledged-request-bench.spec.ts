import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R6A acknowledged request/projection benchmark (real Chromium).
 * Env-agnostic via W1R6A_PERF_UMD (+ W1R6A_PERF_OUT). Run against the W1-R5C
 * parent UMD and the W1-R6A UMD to confirm no material regression introduced by
 * moving request orchestration into AcknowledgedRequestController.
 *
 * Measures the acknowledged protocol round-trip: type a query -> coordinator
 * dispatches a search request -> host completes it -> projection re-renders.
 * Acknowledged is an opt-in protocol; this does NOT claim public certification.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R6A_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R6A_PERF_OUT || resolve(here, 'w1-r6a-perf-out.json');

test('acknowledged request/projection round-trip', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body style="height:800px"></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const now = () => performance.now();
    const quantile = (xs: number[], q: number) => {
      const s = [...xs].sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
    };
    const mkItems = (n: number) => Array.from({ length: n }, (_, i) => ({ value: 'v' + i, label: 'Item ' + i }));
    const nodeCount = (el: any) => el.shadowRoot.querySelectorAll('*').length;
    const waitFor = async (pred: () => boolean, deadlineMs = 20000) => {
      const deadline = now() + deadlineMs;
      while (!pred() && now() < deadline) await new Promise((r) => setTimeout(r, 1));
      return pred();
    };

    const sizes = [100, 1000, 10000];
    const out: Record<string, any> = {};
    for (const n of sizes) {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      const searches: any[] = [];
      el.addEventListener('search', (e: any) => searches.push(e.detail));
      el.updateConfig({
        searchable: true,
        selection: { mode: 'multi', closeOnSelect: false },
        loadMore: { enabled: true, itemsPerLoad: 50 },
        infiniteScroll: { enabled: false, pageSize: 50 },
      });
      el.setItems(mkItems(n));
      (el as any)._enableAcknowledgedDataLoadingForTest({
        dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 50 },
        infiniteScroll: { pageSize: 50 },
      });
      await (el as any)._setAcknowledgedDataLoadingReadyForTest();
      // settle the initial browse projection
      const initial = searches[searches.length - 1]?.request;
      if (initial) {
        await (el as any)._completeDataRequestForTest({
          requestId: initial.requestId,
          queryGeneration: initial.queryGeneration,
          status: 'succeeded',
          items: mkItems(n),
          hasMore: false,
        });
      }

      const input = el.shadowRoot.querySelector('[part="input"]');
      const samples: number[] = [];
      const REPS = 20;
      const queries = ['I', 'It', 'Ite', 'Item', 'Item ', 'Item 1', 'Item 12', 'Item 123', ''];
      for (let s = 0; s < REPS; s += 1) {
        const q = queries[s % queries.length];
        const before = searches.length;
        input.value = q;
        const t0 = now();
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        await waitFor(() => searches.length > before);
        const req = searches[searches.length - 1]?.request;
        if (req) {
          await (el as any)._completeDataRequestForTest({
            requestId: req.requestId,
            queryGeneration: req.queryGeneration,
            status: 'succeeded',
            items: mkItems(Math.min(n, 50)),
            hasMore: false,
          });
        }
        samples.push(now() - t0);
      }
      out[n] = {
        p50: quantile(samples, 0.5),
        p95: quantile(samples, 0.95),
        mean: samples.reduce((a, b) => a + b, 0) / samples.length,
        nodes: nodeCount(el),
        requests: searches.length,
      };
      el.remove();
    }
    return out;
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  // eslint-disable-next-line no-console
  console.log('W1-R6A perf:', JSON.stringify(result));
});
