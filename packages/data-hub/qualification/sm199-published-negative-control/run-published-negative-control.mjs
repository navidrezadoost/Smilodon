#!/usr/bin/env node
/**
 * SM-199-IDLE-GC-01-R2 §5 — Actual published-package negative control.
 *
 * Drives the REAL published `@smilodon/data-hub@1.0.0` `IdleGcScheduler` (imported from the npm
 * archive tarball, NOT a handwritten model) and reports, SEPARATELY and truthfully:
 *
 *   - native timers created (setTimeout / setInterval),
 *   - maximum live native handles,
 *   - live handles after stop() and after dispose(),
 *   - native callback entries after shutdown,
 *   - new scheduler pass initiations (passes the scheduler started),
 *   - actual reclamation callback invocations (the reclaim callback ran).
 *
 * Native callback delivery is reported separately from reclamation: a leaked repeating interval can
 * deliver many native callbacks while, due to the published `started` guard inside the callback,
 * starting NO new pass. That distinction is the correction to the earlier handwritten model (which
 * omitted the `started` guard and conflated the two, producing a misleading ~242k figure).
 *
 * Usage:
 *   node run-published-negative-control.mjs            # download + verify + run published 1.0.0
 *   node run-published-negative-control.mjs --archive path/to/data-hub-1.0.0.tgz
 *   node run-published-negative-control.mjs --candidate  # same instrumentation over a LOCAL build
 *
 * Output: one JSON line on stdout. Exit 0 on a clean run (whatever the measured defect), non-zero on
 * a harness/identity failure. All created native timers are cleared in a `finally` block.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXPECTED_NAME = '@smilodon/data-hub';
const EXPECTED_VERSION = '1.0.0';
const EXPECTED_INTEGRITY = 'sha512-iZR6XPAZjsMGhseQL1V9QtfLX5P/l6yGMmNLtYwVJ5HYHW5OMCuFADj7P9b6F3Ift+bMqy/PWVYlsBKNmLr9Tg==';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const candidateMode = args.includes('--candidate');

function integrityOf(buf) {
  return 'sha512-' + createHash('sha512').update(buf).digest('base64');
}

/** Resolve the ESM entry to import plus an identity check. */
function resolveEntry() {
  if (candidateMode) {
    // The corrected candidate: the local build of THIS worktree.
    const entry = resolve(here, '../../dist/index.mjs');
    if (!existsSync(entry)) throw new Error(`candidate build missing: ${entry} (run npm run build)`);
    const pkg = JSON.parse(readFileSync(resolve(here, '../../package.json'), 'utf8'));
    return { entry, declared: { name: pkg.name, version: pkg.version }, integrity: null, source: 'local-build' };
  }
  const archiveArg = opt('--archive');
  const work = mkdtempSync(join(tmpdir(), 'sm199-negative-'));
  let tgz;
  if (archiveArg) {
    tgz = resolve(archiveArg);
  } else {
    // Download the exact published archive with npm pack (bounded; one small tarball).
    const out = execFileSync('npm', ['pack', `${EXPECTED_NAME}@${EXPECTED_VERSION}`, '--pack-destination', work], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    tgz = join(work, out.trim().split('\n').pop());
  }
  const buf = readFileSync(tgz);
  const integrity = integrityOf(buf);
  // Verify package identity BEFORE running anything.
  if (integrity !== EXPECTED_INTEGRITY) {
    throw new Error(
      `archive integrity mismatch: got ${integrity}, expected ${EXPECTED_INTEGRITY}`,
    );
  }
  execFileSync('tar', ['-xzf', tgz, '-C', work], { stdio: 'ignore' });
  const pkgDir = join(work, 'package');
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  if (pkg.name !== EXPECTED_NAME || pkg.version !== EXPECTED_VERSION) {
    throw new Error(`unexpected package identity: ${pkg.name}@${pkg.version}`);
  }
  return {
    entry: join(pkgDir, 'dist/index.mjs'),
    declared: { name: pkg.name, version: pkg.version },
    integrity,
    source: 'published-npm-archive',
    cleanup: () => rmSync(work, { recursive: true, force: true }),
  };
}

/** Faithful native instrumentation. Returns the REAL handles; clears always delegate. */
function installInstrumentation() {
  const orig = {
    setTimeout: globalThis.setTimeout,
    setInterval: globalThis.setInterval,
    clearTimeout: globalThis.clearTimeout,
    clearInterval: globalThis.clearInterval,
  };
  const sleep = (ms) => new Promise((r) => orig.setTimeout(r, ms)); // uninstrumented
  const recs = new Map(); // real handle -> { kind, state }
  const acc = { timeouts: 0, intervals: 0, canceled: 0, nativeCallbacks: 0, liveNow: 0, maxLive: 0 };
  const refresh = () => {
    let live = 0;
    for (const r of recs.values()) if (r.state === 'pending') live += 1;
    acc.liveNow = live;
    if (live > acc.maxLive) acc.maxLive = live;
  };
  globalThis.setTimeout = (fn, ms, ...a) => {
    const rec = { kind: 'timeout', state: 'pending' };
    const w = function (...x) {
      acc.nativeCallbacks += 1;
      if (rec.state === 'pending') rec.state = 'fired';
      refresh();
      return fn.apply(this, x);
    };
    const h = orig.setTimeout(w, ms, ...a);
    recs.set(h, rec);
    acc.timeouts += 1;
    refresh();
    return h;
  };
  globalThis.setInterval = (fn, ms, ...a) => {
    const rec = { kind: 'interval', state: 'pending' };
    const w = function (...x) {
      acc.nativeCallbacks += 1;
      refresh();
      return fn.apply(this, x);
    };
    const h = orig.setInterval(w, ms, ...a);
    recs.set(h, rec);
    acc.intervals += 1;
    refresh();
    return h;
  };
  globalThis.clearTimeout = (h) => {
    const r = recs.get(h);
    if (r && r.state === 'pending') {
      r.state = 'canceled';
      acc.canceled += 1;
    }
    orig.clearTimeout(h);
    refresh();
  };
  globalThis.clearInterval = (h) => {
    const r = recs.get(h);
    if (r && r.state === 'pending') {
      r.state = 'canceled';
      acc.canceled += 1;
    }
    orig.clearInterval(h);
    refresh();
  };
  const restore = () => Object.assign(globalThis, orig);
  return { acc, sleep, restore, recs };
}

function leaderCoordinator() {
  return {
    isLeader: () => true,
    tryAcquireLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    authorizeLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    grantForReclaim: async () => ({ leaderEpoch: 1, metaKey: 'k', onStale: () => new Error('stale') }),
  };
}

async function main() {
  const resolved = resolveEntry();
  if (resolved.cleanup) process.on('exit', resolved.cleanup);
  const mod = await import(pathToFileURL(resolved.entry).href);
  const IdleGcScheduler = mod.IdleGcScheduler;
  if (typeof IdleGcScheduler !== 'function') {
    throw new Error(`resolved archive does not export IdleGcScheduler (source: ${resolved.source})`);
  }

  const COMPLETE = {
    status: 'complete',
    reclaimedRevisions: [],
    deletedRecordRows: 0,
    deletedNavRows: 0,
    deferred: 0,
    interruptedRevisions: [],
  };
  const ID = { scopeIdentity: 'sm199', datasetKey: 'negative-control', definitionVersion: 'v1' };

  const instr = installInstrumentation();
  let passInitiations = 0; // the scheduler STARTS a new pass (reclaim callback entered)
  let reclaimInvocations = 0; // the reclaim callback actually returned a result
  let sched;
  try {
    sched = new IdleGcScheduler({
      resolveLeader: () => ({
        coordinator: leaderCoordinator(),
        reclaim: async () => {
          passInitiations += 1;
          const r = COMPLETE;
          reclaimInvocations += 1;
          return r;
        },
      }),
      targets: [{ identity: ID }],
      intervalMs: 2, // tiny, like the earlier reproduction, but bounded by the observation windows below
    });

    sched.start();
    await instr.sleep(30); // let several ticks accrue
    const timersCreatedDuringRun = { timeouts: instr.acc.timeouts, intervals: instr.acc.intervals };
    const maxLiveDuringRun = instr.acc.maxLive;
    const passInitiationsAtStop = passInitiations;
    const reclaimInvocationsAtStop = reclaimInvocations;

    sched.stop();
    const liveAfterStop = instr.acc.liveNow;
    const nativeCallbacksAtStop = instr.acc.nativeCallbacks;
    const passInitiationsAfterStopBaseline = passInitiations;

    await instr.sleep(40); // observe what (if anything) runs after stop
    const nativeCallbacksAfterStop = instr.acc.nativeCallbacks - nativeCallbacksAtStop;
    const newPassInitiationsAfterStop = passInitiations - passInitiationsAfterStopBaseline;
    const reclaimInvocationsAfterStop = reclaimInvocations - reclaimInvocationsAtStop;

    // Dispose and observe again (bounded).
    sched.dispose();
    const liveAfterDispose = instr.acc.liveNow;
    const nativeCallbacksAtDispose = instr.acc.nativeCallbacks;
    const passInitiationsAtDispose = passInitiations;
    await instr.sleep(30);
    const nativeCallbacksAfterDispose = instr.acc.nativeCallbacks - nativeCallbacksAtDispose;
    const newPassInitiationsAfterDispose = passInitiations - passInitiationsAtDispose;

    return {
      source: resolved.source,
      identity: { name: resolved.declared.name, version: resolved.declared.version, integrity: resolved.integrity },
      native: {
        timersCreatedDuringRun,
        maxLiveDuringRun,
        liveAfterStop,
        liveAfterDispose,
        nativeCallbacksAfterStop,
        nativeCallbacksAfterDispose,
      },
      scheduler: {
        passInitiationsAtStop,
        newPassInitiationsAfterStop,
        reclaimInvocationsAtStop,
        reclaimInvocationsAfterStop,
        newPassInitiationsAfterDispose,
      },
      // Distinguish delivery from work (the correction to the handwritten model).
      interpretation: {
        leakedRepeatingTimers: timersCreatedDuringRun.intervals > 1 || liveAfterDispose > 0,
        passesKeepRunningAfterStop: newPassInitiationsAfterStop > 0,
      },
    };
  } finally {
    // Guaranteed cleanup: stop/dispose and cancel every timer we created.
    try {
      sched?.dispose?.();
    } catch {
      /* ignore */
    }
    for (const [h, r] of instr.recs) if (r.state === 'pending') globalThis.clearTimeout(h);
    instr.restore();
    if (resolved.cleanup) resolved.cleanup();
  }
}

main()
  .then((r) => {
    process.stdout.write(JSON.stringify(r) + '\n');
    process.exit(0);
  })
  .catch((e) => {
    process.stderr.write('negative-control harness failure: ' + (e && e.stack ? e.stack : e) + '\n');
    process.exit(2);
  });
