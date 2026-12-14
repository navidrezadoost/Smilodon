/**
 * SM-202 performance benchmark runner (A-R1).
 *
 * End-to-end driver that, for a given TARGET (published | upstream | both),
 * builds an isolated consumer installing that exact package set, bundles the
 * harness with Vite against it, then drives Playwright across browsers to
 * collect CORRECTED boundary latency, trusted-input latency, long-task,
 * event-timing, DOM-lifecycle and (Chromium) source-mapped CPU-profile evidence.
 *
 * A-R1 correctness guarantees (§2–§11):
 *   - Trusted input (real pointer/keyboard) is measured SEPARATELY from the
 *     programmatic diagnostic dispatch path; both are recorded.
 *   - Every observation runs the §4 functional gate; timeouts/failures are
 *     `valid:false`, never success.
 *   - Raw observations are RETAINED verbatim in an external JSONL artifact with
 *     a SHA-256; the report references it and stats are reconstructable from it.
 *   - Provenance (source commit/tree, resolved versions, installed-bundle hash,
 *     tarball hash, build status, environment) and NO-workspace-alias proof are
 *     recorded.
 *   - Chromium, Firefox, and WebKit (via the Playwright container) are required;
 *     each records barrier-relevant launch/kernel identification explicitly.
 *
 * Output: results/<target>-<stamp>.json (validator schema) + external raw
 * artifact under SM202_RAW_DIR (default `.sm202-consumer/raw`).
 *
 * Usage (A-R1-EXEC-002 bounded execution):
 *   node run-benchmark.mjs --target upstream --browsers chromium \
 *     --scenario-ids native-single-1000 --workload-ids coldOpen,select \
 *     --batch-id b1 --run-budget-ms 600000 --max-scenarios 1 --resume
 *
 * Exact selection (§6): `--scenario-ids` / `--workload-ids` are EXACT ids
 * (never substrings). A bounded subset produces INCOMPLETE, never a full PASS.
 *
 * Budget (§7): `--run-budget-ms` (relative deadline) and `--max-scenarios` bound
 * the execution; on a trip the process stops gracefully, preserves completed
 * observations and returns a non-success (INCOMPLETE) verdict.
 *
 * Checkpoint/resume (§8): after each scenario the artifact is persisted with a
 * batch identity + provenance; `--resume` reuses previously COMPLETED
 * (QUALIFIED, same-provenance) cells and runs the rest.
 */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm, appendFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

import { SCENARIOS, SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS, MANDATORY_SCENARIO_IDS } from './scenarios/matrix.mjs';
import { computeStats } from './fixtures/stats.mjs';
import { validateReport, verdictString, MANDATORY_BROWSERS } from './validate-evidence.mjs';
import {
  REPO, sourceIdentity, hostEnvironment, installedIdentity, packageManager, sha256File, artifactSha256,
} from './runner/provenance.mjs';
import {
  launchCleanFrom, probeHostBrowser, probeWebKitInContainer, webkitContainerImage, dockerImagePresent,
  dockerGatewayIp, startWebkitContainerWorker,
} from './runner/browsers.mjs';
import { runWorkloads } from './runner/drive.mjs';
import { captureDomLifecycle } from './runner/dom-lifecycle.mjs';
import { profilePhase } from './runner/profile.mjs';
import { analyze } from './runner/analysis.mjs';
import {
  selectScenarios, selectWorkloads, classifyRunScope, makeBudget,
  computeTerminalVerdict, batchId as computeBatchId, planResume,
} from './runner/execution-controls.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HARNESS = join(HERE, 'harness');
const RESULTS = join(HERE, 'results');
const RAW_DIR = process.env.SM202_RAW_DIR ? resolve(process.env.SM202_RAW_DIR) : join(REPO, '.sm202-consumer', 'raw');

const PINNED = { core: '1.25.2', react: '1.16.0' };
const VIEWPORT = { width: 1280, height: 800 };
const DEVICE_SCALE_FACTOR = 1;

// ---- arg parsing ----------------------------------------------------------
function parseArgs(argv) {
  const args = {
    target: 'upstream', browsers: 'chromium,firefox,webkit', secondary: false, trusted: true,
    scenarioIds: null, workloadIds: null, batchId: null, runBudgetMs: null, maxScenarios: null,
    resume: false, noProfiles: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--target') args.target = argv[++i];
    else if (a === '--browsers') args.browsers = argv[++i];
    else if (a === '--secondary') args.secondary = true;
    else if (a === '--trusted') args.trusted = true;
    else if (a === '--programmatic') args.trusted = false;
    else if (a === '--scenario-ids') args.scenarioIds = argv[++i];
    else if (a === '--workload-ids') args.workloadIds = argv[++i];
    else if (a === '--batch-id') args.batchId = argv[++i];
    else if (a === '--run-budget-ms') args.runBudgetMs = Number(argv[++i]);
    else if (a === '--max-scenarios') args.maxScenarios = Number(argv[++i]);
    else if (a === '--resume') args.resume = true;
    else if (a === '--no-profiles') args.noProfiles = true;
  }
  return args;
}

// ---- static server --------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.css': 'text/css',
};
async function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      let p = join(root, decodeURIComponent(req.url.split('?')[0]));
      if (p.endsWith('/')) p += 'index.html';
      const buf = await readFile(p);
      res.setHeader('Content-Type', MIME[extname(p)] || 'application/octet-stream');
      res.end(buf);
    } catch { res.statusCode = 404; res.end('not found'); }
  });
  // Bind 0.0.0.0 so the WebKit container can reach it via the docker0 gateway.
  await new Promise((r) => server.listen(0, '0.0.0.0', r));
  return { server, port: server.address().port };
}

// ---- isolated consumer ----------------------------------------------------
function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, stdio: 'pipe', encoding: 'utf8' });
}
function packWorkspace(name) {
  const out = run('npm', ['pack', '--workspace', name, '--silent'], REPO).trim().split('\n').pop();
  return out.startsWith('/') ? out : join(REPO, out);
}
function buildWorkspace(name) {
  run('npm', ['run', 'build', '--workspace', name], REPO);
}

async function makeConsumer(target) {
  const dir = join(REPO, '.sm202-consumer', target);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    name: `sm202-consumer-${target}`, private: true, type: 'module',
    dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
  }, null, 2));

  let tarball = null;
  let buildStatus = 'success';
  let buildCommand = null;
  let requested = { core: PINNED.core, react: PINNED.react };
  try {
    if (target === 'published') {
      buildCommand = `npm install @smilodon/core@${PINNED.core} @smilodon/react@${PINNED.react}`;
      run('npm', ['install', '--no-audit', '--no-fund', '--silent', `@smilodon/core@${PINNED.core}`, `@smilodon/react@${PINNED.react}`], dir);
    } else {
      buildCommand = 'npm run build --workspace @smilodon/core, @smilodon/react; npm pack both; npm install tarballs';
      buildWorkspace('@smilodon/core');
      buildWorkspace('@smilodon/react');
      const coreTgz = packWorkspace('@smilodon/core');
      const reactTgz = packWorkspace('@smilodon/react');
      tarball = { core: coreTgz, react: reactTgz, coreSha256: artifactSha256(coreTgz), reactSha256: artifactSha256(reactTgz) };
      run('npm', ['install', '--no-audit', '--no-fund', '--silent', coreTgz, reactTgz], dir);
      // Requested = the workspace versions we packed.
      const corePkg = JSON.parse(readFileSync(join(REPO, 'packages', 'core', 'package.json'), 'utf8'));
      const reactPkg = JSON.parse(readFileSync(join(REPO, 'packages', 'react', 'package.json'), 'utf8'));
      requested = { core: corePkg.version, react: reactPkg.version };
    }
  } catch (e) {
    buildStatus = 'failed';
    throw Object.assign(e, { buildStatus, buildCommand });
  }
  return { dir, tarball, buildStatus, buildCommand, requested };
}

// ---- Vite build of the harness against the consumer -----------------------
function buildHarness(consumerDir, entry, outSub) {
  const vite = join(REPO, 'node_modules', '.bin', 'vite');
  if (!existsSync(vite)) throw new Error('vite not found in repo node_modules');
  const outDir = join(consumerDir, outSub);
  execFileSync(vite, ['build', '--config', join(HARNESS, 'vite.config.mjs')], {
    cwd: consumerDir, stdio: 'pipe',
    env: { ...process.env, SM202_HARNESS_DIR: HARNESS, SM202_OUT_DIR: outDir, SM202_ENTRY: entry },
  });
  return outDir;
}

async function loadPlaywright() {
  const req = createRequire(join(REPO, 'package.json'));
  return req('playwright');
}

/**
 * Load previously persisted checkpoint results for resume (§8).
 *
 * Reads the target's saved run reports in `resultsDir` (excluding the
 * non-authoritative `*-latest.json`), and returns a Map keyed by
 * `browser::scenarioId` to the last recorded cell: its `classification`
 * (worst workload state — only an all-QUALIFIED scenario is QUALIFIED),
 * the run's provenance, and the original scenario result for reuse.
 * Cells recorded with a different provenance are still returned; `planResume`
 * filters them out via `requireSameProvenance`.
 */
async function loadCheckpoint(resultsDir, target, { sourceCommitSha, harnessTreeSha } = {}) {
  const completed = new Map();
  let entries = [];
  try {
    entries = await readdir(resultsDir);
  } catch {
    return { completed, sourceCommitSha, harnessTreeSha };
  }
  const files = entries
    .filter((f) => f.startsWith(`${target}-`) && f.endsWith('.json') && !f.endsWith('-latest.json'))
    .sort();
  for (const file of files) {
    let report;
    try {
      report = JSON.parse(await readFile(join(resultsDir, file), 'utf8'));
    } catch {
      continue;
    }
    const prov = report.provenance || {};
    const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
    for (const sc of scenarios) {
      if (!sc || !sc.browser || !sc.id) continue;
      const states = Object.values(sc.workloads || {}).map((w) => w && w.state);
      let classification;
      if (sc.error || states.length === 0) classification = 'INVALID';
      else if (states.some((s) => s === 'NOT_QUALIFIED' || s === 'BLOCKED')) classification = 'INVALID';
      else if (states.some((s) => s === 'INCOMPLETE' || s === 'UNSUPPORTED')) classification = 'PARTIAL';
      else classification = 'QUALIFIED';
      completed.set(`${sc.browser}::${sc.id}`, {
        classification,
        sourceCommitSha: prov.sourceCommitSha ?? null,
        harnessTreeSha: prov.sourceTreeSha ?? null,
        scenario: sc,
      });
    }
  }
  return { completed, sourceCommitSha, harnessTreeSha };
}

/** Build the per-workload report entry from an observations array. */
function summarizeWorkload(observations) {
  const stats = computeStats(observations);
  const validCount = observations.filter((o) => o && o.warmup !== true && o.valid !== false && !o.error && o.timedOut !== true).length;
  // Determine an overall state from validity + any recorded failure.
  const failed = observations.filter((o) => o.valid === false || o.error);
  let state;
  let unsupportedReason;
  if (observations.length === 0) { state = 'BLOCKED'; unsupportedReason = 'workload produced no observations'; }
  else if (failed.length > 0) state = 'NOT_QUALIFIED';
  else if (validCount === 0) state = 'NOT_QUALIFIED';
  else state = 'QUALIFIED';
  // Preserve a few attributable detail fields without affecting stats.
  const firstOk = observations.find((o) => o.valid !== false && !o.error) || {};
  return {
    state,
    unsupportedReason,
    raw: observations,
    validCount,
    stats,
    detail: {
      sampleTrusted: firstOk.trusted ?? null,
      sampleProgrammatic: firstOk.programmatic ?? null,
      sampleEventTiming: firstOk.eventTiming ?? null,
      sampleBoundaries: firstOk.boundaries ?? null,
    },
  };
}

/** Drive one scenario in one browser page; returns validator-schema scenario result. */
/**
 * Assemble a validator-schema scenario result from raw workload observations.
 * Shared by the host driver (Chromium/Firefox) and the WebKit container worker
 * so every engine's raw evidence is summarized by the IDENTICAL host code path.
 */
function summarizeScenario(scenario, obs, { domLifecycle } = {}) {
  const result = {
    id: scenario.id, browser: null, target: scenario.target, mount: scenario.mount,
    secondary: Boolean(scenario.secondary), workloads: {},
  };
  for (const [name, observations] of Object.entries(obs)) {
    result.workloads[name] = summarizeWorkload(observations);
  }
  if (domLifecycle) result.domLifecycle = domLifecycle;
  return result;
}

async function runScenario(page, pageUrl, scenario, { trusted }) {
  await page.goto(pageUrl);
  await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
  const obs = await runWorkloads(page, scenario, { SAMPLING, PRINCIPAL_SIZE, PRINCIPAL_WORKLOADS, trusted, log: (m) => console.log(`[sm202] ${scenario.id}${m}`) });
  let domLifecycle;
  // DOM lifecycle (§14) as a domGrowth observation when the scenario declares it.
  if (scenario.workloads.includes('domGrowth')) {
    const life = await captureDomLifecycle(page, scenario).catch((e) => ({ growth: { error: String(e.message || e) }, observation: null }));
    if (life.observation) obs.domGrowth = [life.observation];
    domLifecycle = life.growth;
  }
  return summarizeScenario(scenario, obs, { domLifecycle });
}

// ---- CPU profiling (§12) --------------------------------------------------
async function captureProfiles(browser, nativeUrl, reactUrl) {
  const phases = [];
  const scenario = SCENARIOS.find((s) => s.id === 'native-single-1000');
  const url = primitiveUrl(scenario.target, nativeUrl, reactUrl);

  const phaseSpecs = [
    ['mountIngest', { prepare: async () => {}, run: async (page) => page.evaluate((m) => window.__sm202.mount(m), scenario.mount) }],
    ['coldOpen', { prepare: async (page) => page.evaluate((m) => window.__sm202.mount(m), scenario.mount), run: async (page) => page.evaluate(() => window.__sm202.open({ cold: true })) }],
    ['warmReopen', { prepare: async (page) => { await page.evaluate((m) => window.__sm202.mount(m), scenario.mount); await page.evaluate(() => window.__sm202.open({ cold: true })); }, run: async (page) => page.evaluate(async () => { await window.__sm202.close(); return window.__sm202.open({ cold: false }); }) }],
    ['pointerSelect', { prepare: async (page) => { await page.evaluate((m) => window.__sm202.mount(m), scenario.mount); await page.evaluate(() => window.__sm202.open({ cold: true })); }, run: async (page) => { const rows = await page.evaluate(() => window.__sm202.listOptionRows()); const t = rows.find((r) => !r.disabled && r.rect && r.rect.height > 0); if (!t) return { complete: false }; await page.mouse.move(t.rect.x + t.rect.width / 2, t.rect.y + t.rect.height / 2); await page.mouse.down(); await page.mouse.up(); return page.evaluate(() => window.__sm202.snapshotWait()); } }],
    ['keyboardSelect', { prepare: async (page) => { await page.evaluate((m) => window.__sm202.mount(m), scenario.mount); await page.evaluate(() => window.__sm202.open({ cold: true })); await page.evaluate(() => window.__sm202.armKeyboard()); }, run: async (page) => { await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); return page.evaluate(() => window.__sm202.snapshotWait()); } }],
    ['chipRemove', { prepare: async (page) => { await page.evaluate((m) => window.__sm202.mount({ ...m, multiple: true }), scenario.mount); await page.evaluate(() => window.__sm202.preselectMultiple(window.__sm202plan?.size ?? 0)); await page.evaluate(() => window.__sm202.open({ cold: true })); }, run: async (page) => { const rect = await page.evaluate(() => { const el = document.getElementById('bench-select'); const b = el?.shadowRoot?.querySelector('[part="chip-remove"], .remove-button, button[aria-label^="Remove" i]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }); if (!rect || !(rect.width > 0)) return { complete: false }; await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2); await page.mouse.down(); await page.mouse.up(); return page.evaluate(() => window.__sm202.snapshotWait()); } }],
  ];

  for (const [phase, action] of phaseSpecs) {
    const r = await profilePhase(browser, url, scenario, { phase, action }).catch((e) => ({ phase, error: String(e.message || e) }));
    phases.push(r);
  }
  return { scenario: scenario.id, phases };
}

function primitiveUrl(target, nativeUrl, reactUrl) {
  return target === 'react' ? reactUrl : nativeUrl;
}

// ---- main -----------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const browsersRequested = args.browsers.split(',').map((s) => s.trim()).filter(Boolean);
  await mkdir(RESULTS, { recursive: true });
  await mkdir(RAW_DIR, { recursive: true });

  console.log(`[sm202] target=${args.target} browsers=${browsersRequested.join(',')} secondary=${args.secondary} trusted=${args.trusted}`);

  const consumer = await makeConsumer(args.target);
  const install = installedIdentity(consumer.dir);
  const nativeOut = buildHarness(consumer.dir, 'index.html', 'dist-native');
  const reactOut = buildHarness(consumer.dir, 'react-index.html', 'dist-react');

  const pw = await loadPlaywright();
  const pwVersion = JSON.parse(readFileSync(join(REPO, 'node_modules', 'playwright', 'package.json'), 'utf8')).version;
  const nativeSrv = await serve(nativeOut);
  const reactSrv = await serve(reactOut);
  const nativeUrl = `http://127.0.0.1:${nativeSrv.port}/index.html`;
  const reactUrl = `http://127.0.0.1:${reactSrv.port}/react-index.html`;
  // Host browsers (Chromium/Firefox) use 127.0.0.1; the WebKit container uses
  // the docker0 gateway IP for the SAME servers (bound to 0.0.0.0).
  const gateway = dockerGatewayIp();
  const nativeUrlC = `http://${gateway}:${nativeSrv.port}/index.html`;
  const reactUrlC = `http://${gateway}:${reactSrv.port}/react-index.html`;

  // ---- browser coverage (§11) ----
  const browsers = {};
  const containerImage = webkitContainerImage(pwVersion);
  const containerAvailable = dockerImagePresent(containerImage);
  for (const name of browsersRequested) {
    let probe;
    if (name === 'webkit') {
      // Try host WebKit first; fall back to the Playwright container.
      probe = await probeHostBrowser(pw, 'webkit', nativeUrl);
      if (!probe.launched) {
        if (containerAvailable) {
          const c = await probeWebKitInContainer({ image: containerImage, repo: REPO, probeUrl: nativeUrlC });
          probe = c.launched
            ? { launched: true, version: c.version, capabilities: c.capabilities, via: `container:${containerImage}` }
            : { launched: false, launchError: `${probe.launchError}; ${c.launchError}`, blocker: 'WebKit requires the Playwright container (host libs missing) and the container launch failed.' };
        } else {
          probe = { launched: false, launchError: probe.launchError, blocker: `Host WebKit cannot launch (missing system libs) and the ${containerImage} image is not available locally.` };
        }
      }
    } else {
      probe = await probeHostBrowser(pw, name, nativeUrl);
      if (probe.launched) probe.via = 'host';
    }
    browsers[name] = probe.launched
      ? { version: probe.version, qualified: true, capabilities: probe.capabilities, via: probe.via, containerImage: probe.via?.startsWith('container') ? containerImage : undefined }
      : { launchError: probe.launchError, qualified: false, blocker: probe.blocker };
  }

  // ---- provenance (§10) ----
  const browserVersions = {};
  for (const name of MANDATORY_BROWSERS) browserVersions[name] = browsers[name]?.version ?? null;
  const prov = {
    ...sourceIdentity(),
    requestedCore: consumer.requested.core,
    resolvedCore: install.resolvedCore,
    requestedReact: consumer.requested.react,
    resolvedReact: install.resolvedReact,
    packageManager: packageManager(),
    buildCommand: consumer.buildCommand,
    buildStatus: consumer.buildStatus,
    installedCoreBundle: install.installedCoreBundle,
    installedCoreBundleSha256: install.installedCoreBundleSha256,
    reactEntry: install.reactEntry,
    tarball: consumer.tarball,
    workspaceAliased: install.workspaceAliased,
    environment: hostEnvironment({ playwrightVersion: pwVersion, browserVersions, viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR }),
    target: args.target,
    trustedInputPath: args.trusted,
    webkitContainerImage: containerAvailable ? containerImage : null,
    timestamp: new Date().toISOString(),
  };

  // ---- raw artifact (external JSONL) ----
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const rawPath = join(RAW_DIR, `${args.target}-${stamp}.raw.jsonl`);
  await writeFile(rawPath, '');
  const retainRaw = async (scenarioKey, workloadName, observations) => {
    for (const o of observations) {
      await appendFile(rawPath, `${JSON.stringify({ scenario: scenarioKey, workload: workloadName, ...o })}\n`);
    }
  };

  // ---- exact scenario / workload selection (§6) ----
  // `--scenario-ids` and `--workload-ids` are EXACT ids (never substrings).
  // SM202_ONLY is retained ONLY as an exact-id alias (no substring matching).
  const requestedIds = args.scenarioIds ?? process.env.SM202_ONLY ?? null;
  const sel = selectScenarios(SCENARIOS, { ids: requestedIds ?? [], secondary: args.secondary });
  if (sel.error) {
    console.error(`[sm202] ${sel.error}`);
    process.exit(2);
  }
  let scenarios = sel.scenarios;
  if (args.workloadIds) {
    const wl = selectWorkloads(scenarios, { workloadIds: args.workloadIds });
    if (wl.error) { console.error(`[sm202] ${wl.error}`); process.exit(2); }
    scenarios = wl.scenarios;
  }
  const fullPoolCount = SCENARIOS.filter((s) => args.secondary || !s.secondary).length;
  const scope = classifyRunScope({
    exactIds: requestedIds || [], workloadIds: args.workloadIds || [],
    browsers: browsersRequested, mandatoryBrowsers: MANDATORY_BROWSERS,
    selectedCount: scenarios.length, fullPoolCount, secondary: args.secondary,
    maxScenarios: Number.isFinite(args.maxScenarios) ? args.maxScenarios : null,
    batch: args.batchId || null,
  });

  const budget = makeBudget({
    maxWallMs: Number.isFinite(args.runBudgetMs) ? args.runBudgetMs : null,
    maxScenarios: Number.isFinite(args.maxScenarios) ? args.maxScenarios : null,
  });

  const runBatchId = args.batchId
    || computeBatchId({
      target: args.target, browsers: browsersRequested,
      scenarioIds: scenarios.map((s) => s.id), workloadIds: args.workloadIds || [],
      sourceCommitSha: prov.sourceCommitSha, harnessTreeSha: prov.sourceTreeSha,
      startedAt: prov.timestamp,
    });

  const report = {
    provenance: prov, browsers, scenarios: [], cpuProfiles: [], rawArtifact: null,
    generatedAt: prov.timestamp,
    batch: {
      id: runBatchId, target: args.target, browsers: browsersRequested,
      scenarioIds: scenarios.map((s) => s.id), workloadIds: args.workloadIds || null,
      scope, budgetMs: Number.isFinite(args.runBudgetMs) ? args.runBudgetMs : null,
      maxScenarios: Number.isFinite(args.maxScenarios) ? args.maxScenarios : null,
      harnessTreeSha: prov.sourceTreeSha, sourceCommitSha: prov.sourceCommitSha,
    },
  };

  // ---- checkpoint / resume (§8) ----
  // With `--resume`, previously COMPLETED cells (QUALIFIED + same provenance)
  // are copied into this run's report and skipped; everything else runs.
  let resumedKeys = new Set();
  if (args.resume) {
    const { completed } = await loadCheckpoint(RESULTS, args.target, {
      sourceCommitSha: prov.sourceCommitSha, harnessTreeSha: prov.sourceTreeSha,
    });
    const cells = [];
    for (const b of browsersRequested) for (const s of scenarios) cells.push({ browser: b, id: s.id });
    const plan = planResume({
      cells,
      completed,
      requireSameProvenance: true,
      currentProvenance: { sourceCommitSha: prov.sourceCommitSha, harnessTreeSha: prov.sourceTreeSha },
    });
    resumedKeys = new Set(plan.resumed);
    // Copy the completed scenario results from the checkpoint into this report.
    for (const key of resumedKeys) {
      const rec = completed.get(key);
      if (rec && rec.scenario) report.scenarios.push(rec.scenario);
    }
    console.log(`[sm202] resume: ${resumedKeys.size} cell(s) reused, ${plan.remaining.length} to run`);
  }

  const outFile = join(RESULTS, `${args.target}-${stamp}.json`);
  const persist = async () => { await writeFile(outFile, JSON.stringify(report, null, 2)); };
  await persist();

  const newPageFor = async (browser) => {
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page._sm202Errors = errors;
    return page;
  };

  // Long-lived WebKit container worker (started lazily on first WebKit scenario
  // so we don't pay docker-startup when WebKit is not requested).
  let webkitWorker = null;
  const getWebkitWorker = async () => {
    if (webkitWorker) return webkitWorker;
    console.log(`[sm202] starting WebKit container worker (gateway ${gateway}, image ${containerImage})`);
    webkitWorker = startWebkitContainerWorker({ image: containerImage, repo: REPO, gateway });
    return webkitWorker;
  };

  let budgetStopped = false;
  for (const name of browsersRequested) {
    const b = browsers[name];
    if (!b.qualified) {
      console.log(`[sm202] ${name}: NOT LAUNCHED (${b.blocker || b.launchError})`);
      continue;
    }
    const viaContainer = name === 'webkit' && String(b.via || '').startsWith('container');
    // Each scenario runs in its own browser (isolation from OOM/leak) — except
    // WebKit-in-container, which reuses ONE warm container worker for all runs.
    for (const scenario of scenarios) {
      if (resumedKeys.has(`${name}::${scenario.id}`)) {
        console.log(`[sm202] ${name} :: ${scenario.id} — resumed from checkpoint (skip)`);
        continue;
      }
      if (!budget.canStartMore()) {
        console.log(`[sm202] budget tripped (${budget.stopReason}) before ${name} :: ${scenario.id}; stopping gracefully`);
        budgetStopped = true;
        break;
      }
      budget.scenarioCount += 1;
      const t0 = Date.now();
      console.log(`[sm202] ${name} :: ${scenario.id}`);
      let browser;
      try {
        if (viaContainer) {
          const worker = await getWebkitWorker();
          const url = scenario.target === 'react' ? reactUrlC : nativeUrlC;
          const raw = await worker.request('scenario', { scenario, url, trusted: args.trusted });
          const res = summarizeScenario(scenario, raw.workloads || {}, { domLifecycle: raw.domLifecycle });
          res.browser = name;
          res.elapsedMs = Date.now() - t0;
          res.pageErrors = raw.pageErrors || [];
          for (const [wName, w] of Object.entries(res.workloads)) await retainRaw(`${name}::${scenario.id}`, wName, w.raw || []);
          report.scenarios.push(res);
        } else {
          const url = scenario.target === 'react' ? reactUrl : nativeUrl;
          browser = await launchCleanFrom(pw, name);
          const page = await newPageFor(browser);
          const res = await runScenario(page, url, scenario, { trusted: args.trusted });
          res.browser = name;
          res.elapsedMs = Date.now() - t0;
          res.pageErrors = page._sm202Errors;
          for (const [wName, w] of Object.entries(res.workloads)) await retainRaw(`${name}::${scenario.id}`, wName, w.raw || []);
          report.scenarios.push(res);
        }
      } catch (e) {
        report.scenarios.push({ id: scenario.id, browser: name, mount: scenario.mount, error: String(e.message || e), workloads: {} });
      } finally {
        if (browser) await browser.close().catch(() => {});
      }
      await persist();
      console.log(`[sm202]   done (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
    // CPU profiles: Chromium only (CDP). Own browser.
    if (name === 'chromium') {
      let browser;
      try {
        browser = await launchCleanFrom(pw, name);
        const prof = await captureProfiles(browser, nativeUrl, reactUrl);
        // Retain raw profiles externally and keep only summaries in the report.
        const profPath = join(RAW_DIR, `${args.target}-${stamp}.profiles-${name}.json`);
        const retained = prof.phases.map((p) => {
          const rest = { ...p };
          delete rest._profile;
          return rest;
        });
        await writeFile(profPath, JSON.stringify(prof.phases.map((p) => ({ phase: p.phase, profile: p._profile }))));
        report.cpuProfiles.push({ browser: name, ...prof, phases: retained, rawProfileArtifact: { location: profPath, sha256: artifactSha256(profPath) } });
      } catch (e) {
        report.cpuProfiles.push({ browser: name, error: String(e.message || e) });
      } finally {
        if (browser) await browser.close().catch(() => {});
      }
    }
    // Phase attribution for WebKit-in-container (§12): WebKit has no CDP CPU
    // profiler, so we record per-phase long-task / max-interaction-task observed
    // in the page window (same six phases) through the warm container worker.
    if (viaContainer && !args.noProfiles && scope.fullQualification && !budgetStopped) {
      try {
        const worker = await getWebkitWorker();
        const scenario = SCENARIOS.find((s) => s.id === 'native-single-1000');
        const url = scenario.target === 'react' ? reactUrlC : nativeUrlC;
        const phaseNames = ['mountIngest', 'coldOpen', 'warmReopen', 'pointerSelect', 'keyboardSelect', 'chipRemove'];
        const phases = [];
        for (const phase of phaseNames) {
          const r = await worker.request('phase', { scenario, url, phase }, 120000).catch((e) => ({ phase, error: String(e.message || e) }));
          phases.push({ phase, ...r, profileNote: 'WebKit has no CDP CPU profile; long-task/interaction attribution only.' });
        }
        report.cpuProfiles.push({ browser: name, scenario: scenario.id, phases, profileAvailable: false });
      } catch (e) {
        report.cpuProfiles.push({ browser: name, error: String(e.message || e), profileAvailable: false });
      }
    }
  }

  // Stop the WebKit container worker (if started) before closing the servers.
  if (webkitWorker) await webkitWorker.close().catch(() => {});

  nativeSrv.server.close();
  reactSrv.server.close();

  // ---- raw artifact reference (§6) ----
  const rawSha = sha256File(rawPath);
  report.rawArtifact = { location: rawPath, sha256: rawSha, format: 'jsonl', lineCount: (readFileSync(rawPath, 'utf8').match(/\n/g) || []).length };
  report.rawArtifactBytes = rawSha ? readFileSync(rawPath).length : 0;
  report.sourceTreeSha = prov.sourceTreeSha;

  await persist();

  // ---- self-validation (§5) ----
  const validation = validateReport(report, { mandatoryScenarioIds: args.secondary ? [] : MANDATORY_SCENARIO_IDS });
  report.validation = { verdict: validation.verdict, reasons: validation.reasons, details: validation.details };

  // ---- bounded-execution terminal verdict (§7 / §6) ----
  const invalidCells = report.scenarios.filter((s) => s.error || Object.values(s.workloads || {}).some((w) => w.state === 'NOT_QUALIFIED')).length;
  const insufficient = report.scenarios.reduce((n, s) => n + Object.values(s.workloads || {}).filter((w) => w.state === 'INCOMPLETE' || w.state === 'BLOCKED').length, 0);
  const budgetTripped = budgetStopped || budget.tripped().tripped;
  const attempted = report.scenarios.length;
  const terminal = computeTerminalVerdict({
    fullQualification: scope.fullQualification,
    budgetTripped,
    budgetReason: budget.stopReason || budget.tripped().reason || (scope.reasons.join('; ') || null),
    attempted,
    invalid: invalidCells,
    validatorVerdict: validation.verdict,
    missingMandatory: 0,
    insufficient,
  });
  report.batch.terminalVerdict = terminal;
  report.batch.budgetStopped = budgetStopped;
  report.batch.resumedCells = [...resumedKeys];
  report.batch.completedAt = new Date().toISOString();

  // §13 diagnostic experiments + §15 budgets, derived from the same evidence.
  try {
    report.analysis = analyze(report, { browser: 'chromium' });
  } catch (e) {
    report.analysis = { error: String(e.message || e) };
  }
  await writeFile(outFile, JSON.stringify(report, null, 2));
  // `*-latest.json` is NON-AUTHORITATIVE. Only a full-qualification PASS may
  // publish it as a qualified latest; a bounded subset never overwrites it.
  if (scope.fullQualification && terminal.verdict === 'PASS') {
    await writeFile(join(RESULTS, `${args.target}-latest.json`), JSON.stringify(report, null, 2));
  } else {
    console.log(`[sm202] bounded/non-PASS run (${terminal.verdict}) — NOT updating ${args.target}-latest.json`);
  }

  console.log(`[sm202] wrote ${outFile}`);
  console.log(`[sm202] raw artifact ${rawPath} (sha256 ${rawSha})`);
  console.log(`[sm202] self-validation: ${validation.verdict}${validation.reasons.length ? ` (${validation.reasons.length} reasons)` : ''}`);
  for (const rzn of validation.reasons.slice(0, 40)) console.log(`  - ${rzn}`);
  console.log(`[sm202] TERMINAL VERDICT: ${terminal.verdict} (${terminal.reason})`);
  console.log(`[sm202] validator string: ${verdictString(validation.verdict)}`);
  // A non-PASS bounded execution returns a non-success status (§7).
  process.exitCode = terminal.verdict === 'PASS' ? 0 : (terminal.verdict === 'FAIL' ? 1 : 3);
}

main().catch((e) => { console.error(e); process.exit(1); });
