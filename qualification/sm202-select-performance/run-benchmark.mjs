/**
 * SM-202 performance benchmark runner.
 *
 * End-to-end driver that, for a given TARGET (published | upstream), builds an
 * isolated consumer installing that exact package set, bundles the harness with
 * Vite against it, then drives Playwright across browsers to collect timing,
 * long-task, event-timing, DOM-growth and (Chromium) CPU-profile evidence.
 *
 * Usage:
 *   node run-benchmark.mjs --target published --browsers chromium [--secondary]
 *   node run-benchmark.mjs --target upstream  --browsers chromium,firefox,webkit
 *
 * Target resolution:
 *   - published: installs @smilodon/core@<pinned> + @smilodon/react@<pinned>.
 *   - upstream:  `npm pack`s the workspace packages and installs the tarballs.
 *
 * Isolation: a fresh temp consumer dir with its OWN node_modules. The harness
 * imports bare specifiers, so the SAME harness source runs against both targets
 * with no workspace aliasing (only the installed package differs).
 *
 * All numbers are real measurements; unsupported metrics are reported null.
 * Output: results/<target>-<timestamp>.json + results/<target>-latest.json.
 */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import { SCENARIOS, SAMPLING } from './scenarios/matrix.mjs';
import { computeStats } from './fixtures/stats.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const HARNESS = join(HERE, 'harness');
const RESULTS = join(HERE, 'results');

const PINNED = { core: '1.25.2', react: '1.16.0' };

// ---- arg parsing ----------------------------------------------------------
function parseArgs(argv) {
  const args = { target: 'published', browsers: 'chromium', secondary: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--target') args.target = argv[++i];
    else if (a === '--browsers') args.browsers = argv[++i];
    else if (a === '--secondary') args.secondary = true;
  }
  return args;
}

// ---- static server --------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.css': 'text/css',
};
async function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      let p = join(root, decodeURIComponent(req.url.split('?')[0]));
      if (p.endsWith('/')) p += 'index.html';
      const buf = await readFile(p);
      res.setHeader('Content-Type', MIME[extname(p)] || 'application/octet-stream');
      res.end(buf);
    } catch {
      res.statusCode = 404;
      res.end('not found');
    }
  });
  // Bind explicitly to IPv4 loopback. `listen(0)` on some hosts binds to `::`
  // and Firefox may resolve `localhost` to ::1 then reject the response
  // (NS_ERROR_NET_ERROR_RESPONSE); pinning 127.0.0.1 for both bind and URL
  // keeps every browser consistent.
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}

// ---- isolated consumer ----------------------------------------------------
async function makeConsumer(target) {
  const dir = join(REPO, '.sm202-consumer', target);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    name: `sm202-consumer-${target}`, private: true, type: 'module',
    dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
  }, null, 2));

  if (target === 'published') {
    run('npm', ['install', '--no-audit', '--no-fund', '--silent',
      `@smilodon/core@${PINNED.core}`, `@smilodon/react@${PINNED.react}`], dir);
  } else if (target === 'upstream') {
    // Pack the workspace packages. Build first so dist/ matches the source.
    run('npm', ['run', 'build', '--workspace', '@smilodon/core', '--workspace', '@smilodon/react'], REPO);
    const coreTgz = packWorkspace('@smilodon/core');
    const reactTgz = packWorkspace('@smilodon/react');
    run('npm', ['install', '--no-audit', '--no-fund', '--silent', coreTgz, reactTgz], dir);
  } else {
    throw new Error(`unknown target ${target}`);
  }
  return dir;
}

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, stdio: 'pipe', encoding: 'utf8' });
}

function packWorkspace(name) {
  // npm pack outputs the tarball filename on stdout.
  const out = run('npm', ['pack', '--workspace', name, '--silent'], REPO).trim().split('\n').pop();
  const rel = out.startsWith('/') ? out : join(REPO, out);
  return rel;
}

// ---- Vite build of the harness against the consumer -----------------------
function buildHarness(consumerDir, entry, outSub) {
  const viteCandidates = [join(REPO, 'node_modules', '.bin', 'vite')];
  const vite = viteCandidates.find((p) => existsSync(p));
  if (!vite) throw new Error('vite not found in repo node_modules');
  const outDir = join(consumerDir, outSub);
  execFileSync(vite, ['build', '--config', join(HARNESS, 'vite.config.mjs')], {
    cwd: consumerDir,
    stdio: 'pipe',
    env: {
      ...process.env,
      SM202_HARNESS_DIR: HARNESS,
      SM202_OUT_DIR: outDir,
      SM202_ENTRY: entry,
    },
  });
  return outDir;
}

// ---- Playwright loader from the repo --------------------------------------
async function loadPlaywright() {
  const req = createRequire(join(REPO, 'package.json'));
  const pw = req('playwright');
  return pw;
}

// ---- proxy-free browser launch --------------------------------------------
// CI/dev hosts may export http_proxy/https_proxy (e.g. 127.0.0.1:8080). Firefox
// and WebKit honor it even for loopback and fail to reach our local server
// (NS_ERROR_NET_ERROR_RESPONSE). We launch every browser with proxy env vars
// stripped and no_proxy=* so all three connect to 127.0.0.1 directly. This is
// restored after launch so nothing else in the process is affected.
const PROXY_VARS = ['http_proxy', 'https_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'no_proxy', 'NO_PROXY'];
function scrubProxyEnv() {
  const saved = {};
  for (const k of PROXY_VARS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.no_proxy = '*';
  process.env.NO_PROXY = '*';
  return () => {
    delete process.env.no_proxy;
    delete process.env.NO_PROXY;
    for (const k of PROXY_VARS) { if (saved[k] !== undefined) process.env[k] = saved[k]; else delete process.env[k]; }
  };
}
async function launchClean(launcher) {
  const restore = scrubProxyEnv();
  try {
    return await launcher.launch();
  } finally {
    restore();
  }
}

// Extract the numeric primary metric for a workload result.
function primaryMetric(workload, r) {
  switch (workload) {
    case 'mount': return r.setItemsMs ?? r.mountMs ?? r.renderMs;
    case 'coldOpen': return r.settledMs;
    case 'warmReopen': return r.settledMs;
    case 'select': return r.selectMs;
    case 'keyboard': return r.keyboardMs;
    case 'remove': return r.removeMs;
    case 'domGrowth': return r.rows;
    default: return null;
  }
}

/** Whether a workload needs the dropdown open before it runs. */
function needsOpen(workload) {
  return workload === 'warmReopen' || workload === 'select' || workload === 'keyboard' || workload === 'remove';
}

/** One measurement of a workload against the current page state. */
async function runWorkload(page, workload) {
  switch (workload) {
    case 'mount':
      return page.evaluate(() => ({ renderMs: 0 })); // mount measured by its own harness call
    case 'coldOpen':
      return page.evaluate(() => window.__sm202.open({ cold: true }));
    case 'warmReopen':
      return page.evaluate(async () => {
        await window.__sm202.close();
        return window.__sm202.open({ cold: false });
      });
    case 'select':
      return page.evaluate(() => window.__sm202.selectByPointer({ index: 3 }));
    case 'keyboard':
      return page.evaluate(() => window.__sm202.selectByKeyboard({ presses: 3 }));
    case 'remove':
      return page.evaluate(() => window.__sm202.removeChip());
    case 'domGrowth':
      return page.evaluate(() => window.__sm202.domCounts());
    default:
      throw new Error(`unknown workload ${workload}`);
  }
}

/**
 * Interaction workloads (select/keyboard/remove) mutate selection, so each
 * iteration must reset to a clean opened state. We remount+open before every
 * sample for those (cheap relative to the interaction boundary, and necessary
 * for correctness), while warmReopen reuses the mounted list.
 */
async function resetInteraction(page, scenario, workload) {
  await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
  if (workload === 'remove') {
    // Chips (part="chip-remove") live on realized options inside the open
    // options container; open the dropdown so they exist before removing.
    await page.evaluate(async () => {
      await window.__sm202.preselectMultiple(window.__dataset?.length ?? 0);
      await window.__sm202.open({ cold: true });
    });
  } else if (needsOpen(workload)) {
    await page.evaluate(() => window.__sm202.open({ cold: true }));
  }
}

async function runScenario(browser, page_url, scenario) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(page_url);
  await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });

  const results = { id: scenario.id, target: scenario.target, mount: scenario.mount, workloads: {} };

  for (const workload of scenario.workloads) {
    // domGrowth is a lifecycle snapshot (captured below), not a timed workload.
    if (workload === 'domGrowth') continue;
    const sampling = scaleSampling(SAMPLING[workload] || { warmup: 3, iterations: 10 }, scenario.mount.size);
    const samples = [];
    const raw = [];

    if (workload === 'mount') {
      // mount is its own harness call; each sample is one fresh mount.
      for (let i = 0; i < sampling.warmup + sampling.iterations; i += 1) {
        const warm = i < sampling.warmup;
        const r = await page.evaluate((m) => window.__sm202.mount(m), scenario.mount).catch((e) => ({ error: String(e.message || e) }));
        if (!warm) { samples.push(primaryMetric(workload, r)); raw.push(r); }
      }
    } else if (workload === 'warmReopen') {
      // Mount+open once, then loop warm close/open — no remount per sample.
      await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
      await page.evaluate(() => window.__sm202.open({ cold: true }));
      for (let i = 0; i < sampling.warmup + sampling.iterations; i += 1) {
        const warm = i < sampling.warmup;
        const r = await runWorkload(page, workload).catch((e) => ({ error: String(e.message || e) }));
        if (!warm) { samples.push(primaryMetric(workload, r)); raw.push(r); }
      }
    } else if (workload === 'coldOpen') {
      // Genuinely cold: fresh mount per iteration.
      for (let i = 0; i < sampling.warmup + sampling.iterations; i += 1) {
        const warm = i < sampling.warmup;
        await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
        const r = await runWorkload(page, workload).catch((e) => ({ error: String(e.message || e) }));
        if (!warm) { samples.push(primaryMetric(workload, r)); raw.push(r); }
      }
    } else {
      // select / keyboard / remove: reset to a clean opened state per iteration.
      for (let i = 0; i < sampling.warmup + sampling.iterations; i += 1) {
        const warm = i < sampling.warmup;
        await resetInteraction(page, scenario, workload);
        const r = await runWorkload(page, workload).catch((e) => ({ error: String(e.message || e) }));
        if (!warm) { samples.push(primaryMetric(workload, r)); raw.push(r); }
      }
    }

    results.workloads[workload] = {
      metric: primaryMetricName(workload),
      stats: computeStats(samples),
      extra: extraFields(workload, raw),
    };
  }
  // DOM-growth lifecycle snapshot (§10): rows before open, at first usable,
  // after settle, after close, and after reopen. Captured once per scenario.
  if (scenario.workloads.includes('domGrowth')) {
    results.domLifecycle = await page.evaluate(async (m) => {
      const S = window.__sm202;
      await S.mount(m);
      const beforeOpen = S.domCounts();
      const op = await S.open({ cold: true });
      const afterOpen = S.domCounts();
      const cl = await S.close();
      const afterClose = { rows: cl.rowsAfterClose };
      await S.open({ cold: false });
      const afterReopen = S.domCounts();
      return {
        beforeOpen, afterOpen, afterClose, afterReopen,
        rowsAtFirstPresentation: op.rowsAtFirstPresentation,
        rowsAfterSettle: op.rowsAfterSettle,
      };
    }, scenario.mount).catch((e) => ({ error: String(e.message || e) }));
  }
  results.errors = errors;
  await page.close();
  return results;
}

/**
 * Scale iteration counts by dataset size. The principal 1,000-item scenario
 * keeps the full budget (§3 sampling discipline: 100 open/select). Larger
 * datasets (10,000) render 10x the DOM per iteration; we cap iterations to
 * avoid renderer OOM while still yielding n>=10 for stable medians. Small
 * datasets keep the full budget.
 */
function scaleSampling(base, size) {
  if (!size || size <= 1000) return base;
  const factor = size >= 10000 ? 0.1 : 0.5;
  return {
    warmup: Math.max(2, Math.round(base.warmup * factor)),
    iterations: Math.max(10, Math.round(base.iterations * factor)),
  };
}

function primaryMetricName(w) {
  return { mount: 'setItemsMs', coldOpen: 'settledMs', warmReopen: 'settledMs', select: 'selectMs', keyboard: 'keyboardMs', remove: 'removeMs', domGrowth: 'rows' }[w] || 'value';
}

function extraFields(workload, raw) {
  const ok = raw.filter((r) => r && !r.error);
  if (ok.length === 0) return { failures: raw.filter((r) => r?.error).map((r) => r.error) };
  const first = ok[0];
  const out = {};
  if ('rowsAfterSettle' in first) out.rowsAfterSettle = first.rowsAfterSettle;
  if ('mountedOptionsBeforeOpen' in first) out.mountedOptionsBeforeOpen = first.mountedOptionsBeforeOpen;
  if ('longTasks' in first) out.longTasksObserved = ok.reduce((n, r) => n + (r.longTasks?.length ?? 0), 0);
  if ('changeCount' in first) out.changeCountObserved = [...new Set(ok.map((r) => r.changeCount))];
  if ('converged' in first) out.allConverged = ok.every((r) => r.converged !== false);
  if ('selectedValues' in first) out.sampleSelected = first.selectedValues;
  if ('renderMs' in first && 'mountMs' in first) { out.renderMsSample = first.renderMs; out.mountMsSample = first.mountMs; }
  if ('ingested' in first) out.ingested = ok.every((r) => r.ingested !== false);
  if ('selectedAfter' in first) out.selectedAfterSample = first.selectedAfter;
  return out;
}

// ---- Chromium CPU profile --------------------------------------------------
async function captureCpuProfile(browser, page_url, scenario) {
  const page = await browser.newPage();
  const client = await page.context().newCDPSession(page);
  await client.send('Profiler.enable');
  await client.send('Profiler.setSamplingInterval', { interval: 100 });
  await page.goto(page_url);
  await page.waitForFunction(() => window.__sm202ready === true);
  await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
  await client.send('Profiler.start');
  await page.evaluate((m) => window.__sm202.mount(m), scenario.mount);
  await page.evaluate(() => window.__sm202.open({ cold: true }));
  const { profile } = await client.send('Profiler.stop');
  await page.close();
  // Aggregate self-time by function name (top 30).
  const agg = aggregateProfile(profile);
  return { scenario: scenario.id, top: agg };
}

function aggregateProfile(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas || [];
  profile.samples?.forEach((id, i) => {
    const node = byId.get(id);
    if (!node) return;
    const cf = node.callFrame;
    const key = `${cf.functionName || '(anonymous)'} @ ${(cf.url || '').split('/').pop()}:${cf.lineNumber}`;
    self.set(key, (self.get(key) || 0) + (dt[i] || 0));
  });
  const total = [...self.values()].reduce((a, b) => a + b, 0) || 1;
  return [...self.entries()]
    .map(([k, v]) => ({ fn: k, selfMs: +(v / 1000).toFixed(1), pct: +((v / total) * 100).toFixed(1) }))
    .sort((a, b) => b.selfMs - a.selfMs)
    .slice(0, 30);
}

// ---- provenance -----------------------------------------------------------
function provenance(target, consumerDir) {
  let gitSha = 'unknown';
  try { gitSha = run('git', ['rev-parse', 'HEAD'], REPO).trim(); } catch { /* ignore */ }
  const installed = {};
  try {
    installed.core = JSON.parse(
      readFileSync(join(consumerDir, 'node_modules', '@smilodon', 'core', 'package.json'), 'utf8'),
    ).version;
    installed.react = JSON.parse(
      readFileSync(join(consumerDir, 'node_modules', '@smilodon', 'react', 'package.json'), 'utf8'),
    ).version;
  } catch { /* ignore */ }
  let coreMarker = false;
  try {
    const distPath = join(consumerDir, 'node_modules', '@smilodon', 'core', 'dist', 'index.js');
    // The SM-201 R1 upstream carries an operation-identity marker; the published
    // 1.25.2 build predates it. Presence distinguishes upstream from published.
    coreMarker = readFileSync(distPath, 'utf8').includes('operationId');
  } catch { /* ignore */ }
  return {
    target,
    gitSha,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    installed,
    coreHasOperationIdMarker: coreMarker,
    timestamp: new Date().toISOString(),
  };
}

// ---- main -----------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const browsers = args.browsers.split(',').map((s) => s.trim());
  await mkdir(RESULTS, { recursive: true });

  console.log(`[sm202] target=${args.target} browsers=${browsers.join(',')} secondary=${args.secondary}`);

  const consumerDir = await makeConsumer(args.target);
  const nativeOut = buildHarness(consumerDir, 'index.html', 'dist-native');
  const reactOut = buildHarness(consumerDir, 'react-index.html', 'dist-react');

  const pw = await loadPlaywright();
  const nativeSrv = await serve(nativeOut);
  const reactSrv = await serve(reactOut);

  const report = {
    provenance: provenance(args.target, consumerDir),
    capabilities: {},
    scenarios: [],
    cpuProfiles: [],
  };

  let scenarios = SCENARIOS.filter((s) => args.secondary || !s.secondary);
  // Optional smoke filter for validating infrastructure quickly (comma-separated
  // scenario-id substring matches). Not used for the real report.
  if (process.env.SM202_ONLY) {
    const only = process.env.SM202_ONLY.split(',').map((s) => s.trim());
    scenarios = scenarios.filter((s) => only.some((o) => s.id.includes(o)));
  }

  // Incremental persistence: write the report after every scenario so a late
  // timeout/crash never loses completed measurements.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = join(RESULTS, `${args.target}-${stamp}.json`);
  const latestFile = join(RESULTS, `${args.target}-latest.json`);
  const persist = async () => {
    const json = JSON.stringify(report, null, 2);
    await writeFile(outFile, json);
    await writeFile(latestFile, json);
  };
  await persist();

  // Capability probe: record which Performance APIs each engine exposes so the
  // report can state (honestly) when longTask/eventTiming/layoutShift were
  // unavailable rather than silently reporting empty arrays. A browser that
  // cannot even launch (e.g. WebKit missing host libs) records its error here.
  for (const browserName of browsers) {
    let browser;
    try {
      browser = await launchClean(pw[browserName]);
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${nativeSrv.port}/index.html`);
      await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
      report.capabilities[browserName] = await page.evaluate(() => window.__sm202.capabilities);
    } catch (e) {
      report.capabilities[browserName] = { launchError: String(e.message || e).split('\n')[0] };
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }
  await persist();

  for (const browserName of browsers) {
    const launcher = pw[browserName];
    for (const scenario of scenarios) {
      const srv = scenario.target === 'react' ? reactSrv : nativeSrv;
      const url = `http://127.0.0.1:${srv.port}/${scenario.target === 'react' ? 'react-index.html' : 'index.html'}`;
      const t0 = Date.now();
      console.log(`[sm202] ${browserName} :: ${scenario.id}`);
      // Fresh browser per scenario isolates a crash/leak in one size from the
      // next (large-DOM scenarios can OOM a reused context).
      let browser;
      try {
        browser = await launchClean(launcher);
        const res = await runScenario(browser, url, scenario);
        res.browser = browserName;
        res.elapsedMs = Date.now() - t0;
        report.scenarios.push(res);
      } catch (e) {
        report.scenarios.push({ id: scenario.id, browser: browserName, error: String(e.message || e) });
      } finally {
        if (browser) await browser.close().catch(() => {});
      }
      await persist();
      console.log(`[sm202]   done (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
    // CPU profile: principal native-single-1000 (its own browser). Always
    // captured for Chromium regardless of any SM202_ONLY smoke filter, so the
    // attribution evidence is never missing from the primary run.
    if (browserName === 'chromium') {
      let browser;
      try {
        browser = await launchClean(launcher);
        const profScenario = SCENARIOS.find((s) => s.id === 'native-single-1000');
        const prof = await captureCpuProfile(browser, `http://127.0.0.1:${nativeSrv.port}/index.html`, profScenario);
        report.cpuProfiles.push(prof);
      } catch (e) {
        report.cpuProfiles.push({ error: String(e.message || e) });
      } finally {
        if (browser) await browser.close().catch(() => {});
      }
    }
  }

  nativeSrv.server.close();
  reactSrv.server.close();

  await persist();
  console.log(`[sm202] wrote ${outFile}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
