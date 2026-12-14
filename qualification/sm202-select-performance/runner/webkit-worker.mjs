/**
 * SM-202 A-R1 — in-container WebKit worker (§11).
 *
 * Runs INSIDE the Playwright Docker image (`node webkit-worker.mjs`) and speaks
 * NDJSON with the host runner over stdin/stdout. It performs the REAL work of
 * the benchmark for WebKit — not a probe:
 *
 *   type: "probe"     -> launch WebKit, load the harness, report version+caps.
 *   type: "scenario"  -> run one scenario's workloads (via runner/drive.mjs)
 *                        and its DOM lifecycle, return raw observations.
 *   type: "phase"     -> run one profiling phase (long-task/max-interaction
 *                        observation; there is no CDP CPU profile in WebKit).
 *   type: "shutdown"  -> close WebKit and exit.
 *
 * The harness server runs on the HOST bound to 0.0.0.0; this worker reaches it
 * at the docker0 gateway IP passed as SM202_GATEWAY (default 172.17.0.1), so
 * the same host page is exercised by WebKit that Chromium/Firefox exercised on
 * the host. Proxy vars are already stripped by the launcher.
 *
 * All statistics are computed on the HOST from the returned raw observations,
 * so WebKit results flow through the identical summarization/stats path as the
 * host browsers (single source of truth; §6 reconstructability).
 */
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS } from '../scenarios/matrix.mjs';
import { runWorkloads } from './drive.mjs';
import { captureDomLifecycle } from './dom-lifecycle.mjs';

const require = createRequire(import.meta.url);
const playwright = require('playwright');

const GATEWAY = process.env.SM202_GATEWAY || '172.17.0.1';

let browserPromise = null;
function getBrowser() {
  if (!browserPromise) browserPromise = playwright.webkit.launch();
  return browserPromise;
}

async function withPage(url, fn) {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(url, { timeout: 30000 });
    await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
    const result = await fn(page);
    return { result, pageErrors: errors };
  } finally {
    await page.close().catch(() => {});
  }
}

async function handle(msg) {
  switch (msg.type) {
    case 'probe': {
      const browser = await getBrowser();
      const version = browser.version();
      const { result: capabilities } = await withPage(msg.url, (page) => page.evaluate(() => window.__sm202.capabilities));
      return { version, capabilities };
    }
    case 'scenario': {
      const { result, pageErrors } = await withPage(msg.url, async (page) => {
        const workloads = await runWorkloads(page, msg.scenario, { SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS, trusted: msg.trusted, log: (m) => process.stderr.write(`[wk] ${msg.scenario.id}${m}\n`) });
        let domLifecycle;
        if (msg.scenario.workloads.includes('domGrowth')) {
          const life = await captureDomLifecycle(page, msg.scenario).catch((e) => ({ growth: { error: String(e.message || e) }, observation: null }));
          if (life.observation) workloads.domGrowth = [life.observation];
          domLifecycle = life.growth;
        }
        return { workloads, domLifecycle };
      });
      return { ...result, pageErrors };
    }
    case 'phase': {
      // WebKit has no CDP CPU profiler; we still attribute long tasks / max
      // interaction task to the phase window using the page helpers.
      const { result } = await withPage(msg.url, async (page) => {
        const scenario = msg.scenario;
        const spec = msg.phase;
        await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
        if (spec !== 'mountIngest' && spec !== 'coldOpen') {
          await page.evaluate(() => window.__sm202.open({ cold: true }));
        }
        await page.evaluate(() => window.__sm202ArmPerf?.());
        let complete = null;
        if (spec === 'mountIngest') {
          complete = true; // mount already happened in prepare
        } else if (spec === 'coldOpen') {
          complete = (await page.evaluate(() => window.__sm202.open({ cold: true })))?.complete ?? null;
        } else if (spec === 'warmReopen') {
          await page.evaluate(() => window.__sm202.close());
          complete = (await page.evaluate(() => window.__sm202.open({ cold: false })))?.complete ?? null;
        } else if (spec === 'keyboardSelect') {
          await page.evaluate(() => window.__sm202.armKeyboard());
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Enter');
          complete = true;
        } else if (spec === 'pointerSelect') {
          const rows = await page.evaluate(() => window.__sm202.listOptionRows());
          const t = rows.find((r) => !r.disabled && r.rect && r.rect.height > 0);
          if (!t) { complete = false; } else {
            await page.mouse.move(t.rect.x + t.rect.width / 2, t.rect.y + t.rect.height / 2);
            await page.mouse.down(); await page.mouse.up();
            complete = true;
          }
        }
        const perf = await page.evaluate(() => window.__sm202TakePerf?.() ?? null).catch(() => null);
        return { complete, longTasks: perf?.longTaskCount ?? null, longTaskTotalMs: perf?.longTaskTotalMs ?? null, maxInteractionTaskMs: perf?.maxInteractionTaskMs ?? null };
      });
      return result;
    }
    case 'shutdown':
      return { __shutdown: true };
    default:
      throw new Error(`unknown request type ${msg.type}`);
  }
}

async function main() {
  const rl = createInterface({ input: process.stdin });
  const queue = [];
  let busy = false;
  const drain = async () => {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const msg = queue.shift();
      try {
        const result = await handle(msg);
        if (result.__shutdown) {
          if (browserPromise) { const b = await browserPromise.catch(() => null); if (b) await b.close().catch(() => {}); }
          process.stdout.write(`${JSON.stringify({ id: msg.id, ok: true, result: { shutdown: true } })}\n`);
          process.exit(0);
        }
        process.stdout.write(`${JSON.stringify({ id: msg.id, ok: true, result })}\n`);
      } catch (e) {
        process.stdout.write(`${JSON.stringify({ id: msg.id, ok: false, error: String(e.message || e).split('\n')[0] })}\n`);
      }
    }
    busy = false;
  };
  rl.on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.type === 'shutdown') queue.push(msg); else queue.push(msg);
    void drain();
  });
  // Ready handshake: line with the gateway so the host can log which net it uses.
  process.stdout.write(`${JSON.stringify({ ready: true, gateway: GATEWAY })}\n`);
}

main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
