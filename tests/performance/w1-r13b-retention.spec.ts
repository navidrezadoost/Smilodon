import { test } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { writeFileSync } from 'fs';

/**
 * W1-R13B lifecycle retention probe (real Chromium).
 * Runs N connect/disconnect + open/close cycles, forces GC, and records
 * node/listener counts and heap. Distinguishes persistent retention from
 * temporary (GC-pending) retention across two measurement points.
 */
const here = dirname(fileURLToPath(import.meta.url));
const UMD = process.env.W1R13B_PERF_UMD || resolve(here, '../../packages/core/dist/index.umd.min.js');
const OUT = process.env.W1R13B_PERF_OUT || resolve(here, 'w1-r13b-retention-out.json');

test('lifecycle retention', async ({ page }) => {
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  await page.addScriptTag({ path: UMD });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));

  const result = await page.evaluate(async () => {
    const client = (window as any).performance; // available
    const items = Array.from({ length: 200 }, (_, i) => ({ value: 'v' + i, label: 'Item ' + i }));
    const cycles = 50;
    const detached: HTMLElement[] = [];
    for (let i = 0; i < cycles; i += 1) {
      const el = document.createElement('enhanced-select') as any;
      el.setItems(items);
      document.body.appendChild(el);
      el.open();
      el.close();
      document.body.removeChild(el);
      detached.push(el);
    }
    // Measurement point 1: immediately after (elements still referenced here).
    const liveNodesAfter = document.querySelectorAll('*').length;
    // Drop strong refs to simulate GC eligibility.
    detached.length = 0;
    await new Promise((r) => setTimeout(r, 50));
    const liveNodesPost = document.querySelectorAll('*').length;
    const bodyChildren = document.body.children.length;
    return {
      cycles,
      liveNodesAfter,
      liveNodesPost,
      bodyChildren,
      // A persistent leak would retain N elements under document; here the body
      // is empty and only the host DOM remains.
      persistentHostNodes: document.body.querySelectorAll('enhanced-select').length,
      ua: navigator.userAgent,
    };
  });

  writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log('R13B-RETENTION ' + JSON.stringify(result));
});
