/**
 * SM-202 A-R1 — browser acquisition, capability probing, and the WebKit
 * container bridge (§11).
 *
 * Chromium and Firefox launch from the host Playwright install. WebKit cannot
 * launch on this host (the bundled libs need a newer ICU than the host ships).
 * We therefore run WebKit — not just a probe, the ACTUAL workloads — inside the
 * matching Playwright container (`mcr.microsoft.com/playwright:v<version>-noble`)
 * so all three mandatory engines are exercised on the SAME package pair.
 *
 * Networking (verified empirically on this host):
 *   - A container on the DEFAULT BRIDGE network reaches a host server bound to
 *     0.0.0.0 via the docker0 gateway IP (typically 172.17.0.1).
 *   - A container on `--network host` does NOT reach the host's 127.0.0.1 the
 *     way a co-running host process would; we avoid that mode entirely.
 *   - The host exports an HTTP proxy (127.0.0.1:8080); every container process
 *     is launched with proxy vars STRIPPED and `no_proxy=*` so it connects
 *     directly to the gateway IP.
 *
 * This module reports, per browser, whether it launched, its version, its
 * capability set, and (if it could not launch) the exact blocker. It never
 * fabricates a version or capability.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const PROXY_VARS = ['http_proxy', 'https_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'no_proxy', 'NO_PROXY'];

/**
 * Launch a Playwright browser with host proxy env stripped so loopback is
 * reached directly (the host may export an HTTP proxy at 127.0.0.1:8080 that
 * would otherwise intercept `http://127.0.0.1:<port>` requests).
 */
export async function launchCleanFrom(playwright, browserName, opts = {}) {
  const saved = {};
  for (const k of PROXY_VARS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.no_proxy = '*';
  process.env.NO_PROXY = '*';
  try {
    return await playwright[browserName].launch(opts);
  } finally {
    delete process.env.no_proxy;
    delete process.env.NO_PROXY;
    for (const k of PROXY_VARS) {
      if (saved[k] !== undefined) process.env[k] = saved[k]; else delete process.env[k];
    }
  }
}

/** Probe one host browser: does it launch, and what does it expose? */
export async function probeHostBrowser(playwright, browserName, probeUrl) {
  let browser;
  try {
    browser = await launchCleanFrom(playwright, browserName);
    const version = browser.version();
    let capabilities = null;
    if (probeUrl) {
      const page = await browser.newPage();
      await page.goto(probeUrl);
      await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
      capabilities = await page.evaluate(() => window.__sm202.capabilities);
    }
    return { launched: true, version, capabilities };
  } catch (e) {
    return { launched: false, launchError: String(e.message || e).split('\n')[0] };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

/** The Playwright container image tag for a Playwright version. */
export function webkitContainerImage(playwrightVersion) {
  return `mcr.microsoft.com/playwright:v${playwrightVersion}-noble`;
}

/** Whether the container image is already present locally. */
export function dockerImagePresent(image) {
  try {
    const out = execFileSync('docker', ['images', '--format', '{{.Repository}}:{{.Tag}}'], { encoding: 'utf8' });
    return out.split('\n').map((s) => s.trim()).includes(image);
  } catch {
    return false;
  }
}

/** The docker0 gateway IP containers use to reach a host 0.0.0.0 server. */
export function dockerGatewayIp() {
  try {
    const out = execFileSync('docker', ['network', 'inspect', 'bridge', '-f', '{{range .IPAM.Config}}{{.Gateway}}{{end}}'], { encoding: 'utf8' }).trim();
    return out || '172.17.0.1';
  } catch {
    return '172.17.0.1';
  }
}

/**
 * Build the `docker run` argument vector used for every container process.
 * Proxy vars are stripped; `no_proxy=*` is set; the repo is bind-mounted at
 * /work so the container reuses the host's Playwright install (verified to be
 * the same version). The default bridge network is used (NOT --network host).
 */
export function containerRunArgs({ image, repo, extraEnv = {}, extraArgs = [], network, interactive = false }) {
  const env = {
    http_proxy: '', https_proxy: '', all_proxy: '', no_proxy: '*',
    HTTP_PROXY: '', HTTPS_PROXY: '', ALL_PROXY: '', NO_PROXY: '*',
    ...extraEnv,
  };
  const envArgs = [];
  for (const [k, v] of Object.entries(env)) envArgs.push('-e', `${k}=${v}`);
  return [
    'run', '--rm',
    // `-i` keeps stdin attached to the container process; without it the worker
    // (which speaks NDJSON over stdin/stdout) sees immediate EOF and exits.
    ...(interactive ? ['-i'] : []),
    ...(network ? ['--network', network] : []),
    ...envArgs,
    '-v', `${repo}:/work`,
    '-w', '/work',
    ...extraArgs,
    image,
    ...extraArgs.length ? [] : [],
  ];
}

/**
 * Launch WebKit inside the Playwright Docker image and probe the harness.
 * Runs a self-contained node script in the container that launches WebKit,
 * drives the probe page at the gateway URL, and prints a JSON capability line.
 *
 * IMPORTANT: this runs the container ASYNCHRONOUSLY (spawn, not execFileSync).
 * The harness HTTP server usually lives in the SAME runner process; a blocking
 * spawn would freeze the event loop so the container's page.goto could never be
 * served (producing a misleading timeout). This returns a Promise.
 */
export async function probeWebKitInContainer({ image, repo, probeUrl }) {
  const probeLiteral = probeUrl ? `'${probeUrl}'` : 'null';
  const script = `
const pw = require('/work/node_modules/playwright');
(async () => {
  try {
    const b = await pw.webkit.launch();
    const version = b.version();
    let capabilities = null;
    if (${probeLiteral}) {
      const p = await b.newPage();
      await p.goto(${probeLiteral}, { timeout: 30000 });
      await p.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
      capabilities = await p.evaluate(() => window.__sm202.capabilities);
    }
    await b.close();
    console.log('SM202_PROBE ' + JSON.stringify({ launched: true, version, capabilities }));
  } catch (e) {
    console.log('SM202_PROBE ' + JSON.stringify({ launched: false, launchError: String(e.message || e).split('\\n')[0] }));
  }
})();
`;
  const args = containerRunArgs({ image, repo, extraArgs: [] });
  return new Promise((resolve) => {
    const child = spawn('docker', [...args, 'node', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve({ launched: false, launchError: 'container: probe timed out' });
    }, 180000);
    child.stdout.on('data', (b) => { out += b.toString(); });
    child.stderr.on('data', (b) => { err += b.toString(); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ launched: false, launchError: `container: ${e.message}` }); });
    child.on('exit', () => {
      clearTimeout(timer);
      const line = out.split('\n').find((l) => l.startsWith('SM202_PROBE '));
      if (line) { try { resolve(JSON.parse(line.slice('SM202_PROBE '.length))); return; } catch { /* fall through */ } }
      resolve({ launched: false, launchError: `container: ${(err.split('\n').filter(Boolean).pop() || out.trim() || 'no output').slice(0, 300)}` });
    });
  });
}

/**
 * Start the long-lived container worker. It is a node process inside the
 * Playwright image running `runner/webkit-worker.mjs`. The parent talks to it
 * over NDJSON on stdin/stdout: each request is `{id, type, scenario, url, trusted}`
 * and each reply is `{id, ok, result | error}`. Driving every WebKit scenario
 * through ONE container keeps startup cost amortized and keeps a single WebKit
 * kernel identity.
 *
 * Returns a handle with `request(msg) => Promise<result>` and `close()`.
 */
export function startWebkitContainerWorker({ image, repo, gateway }) {
  const args = containerRunArgs({ image, repo, extraEnv: { SM202_GATEWAY: gateway }, interactive: true });
  const child = spawn('docker', [...args, 'node', 'qualification/sm202-select-performance/runner/webkit-worker.mjs'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let seq = 0;
  let closedError = null;

  const rl = createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error));
  });
  child.on('exit', (code) => {
    closedError = new Error(`webkit container worker exited (code ${code})`);
    for (const p of pending.values()) p.reject(closedError);
    pending.clear();
  });
  // Worker progress lines are prefixed with `[wk]`; forward those so the
  // operator can see per-workload progress for WebKit too (parity with host).
  child.stderr.on('data', (b) => {
    for (const line of b.toString().split('\n')) {
      if (line.startsWith('[wk]')) process.stderr.write(`[sm202] ${line.slice(5)}\n`);
    }
  });

  function request(type, payload = {}, timeoutMs = 600000) {
    if (closedError) return Promise.reject(closedError);
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`webkit worker ${type} timed out`)); }, timeoutMs);
      pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      child.stdin.write(`${JSON.stringify({ id, type, ...payload })}\n`);
    });
  }

  return {
    request,
    async close() {
      try { child.stdin.write(`${JSON.stringify({ type: 'shutdown' })}\n`); } catch { /* ignore */ }
      await new Promise((r) => { const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } r(); }, 5000); child.on('exit', () => { clearTimeout(t); r(); }); });
    },
  };
}
