import { test, expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** The result object the qualification driver page publishes on `window`. */
interface StageResult {
  readonly ok: boolean;
  readonly ms: number;
  readonly error?: string;
  readonly [k: string]: unknown;
}
interface QualificationResult {
  readonly N: number;
  readonly ok: boolean;
  readonly browser: {
    readonly ua: string;
    readonly engine?: string;
    readonly hasWebLocks: boolean;
    readonly hasBroadcastChannel: boolean;
  };
  readonly stages: Record<string, StageResult>;
  readonly errors: string[];
  readonly logicalStorage: { usage: number | null; quota: number | null } | null;
}

declare global {
  interface Window {
    __QUALIFICATION__?: QualificationResult;
  }
}

/**
 * SM-DH-GA-01 · D1 — integrated multi-browser lifecycle qualification.
 *
 * Runs the built bundle in REAL browsers (Chromium, Firefox, WebKit — one project each) against REAL
 * IndexedDB, REAL Web Locks and REAL BroadcastChannel at N = 100,000 records, driving the full
 * sync → GC lifecycle. It ASSERTS CORRECTNESS of every stage (not merely completion) and writes a
 * machine-readable per-engine record (`test-results/qualification-<project>.json`) that the GA
 * report consumes verbatim — including per-stage latencies, retained revisions and any errors.
 *
 * Latencies are THIS engine's numbers on THIS host; no universal throughput claim is made.
 */
test('integrated 100k lifecycle qualification (correctness asserted)', async ({ page }, testInfo) => {
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('[driver console.error]', m.text());
  });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));

  await page.goto('/qualification/integrated-browser.html');

  await page.waitForFunction(
    () => window.__QUALIFICATION__ && typeof window.__QUALIFICATION__.stages === 'object',
    undefined,
    { timeout: 14 * 60 * 1000 },
  );

  const captured = await page.evaluate(() => window.__QUALIFICATION__);
  expect(captured, 'driver did not publish a result').toBeDefined();
  const result = captured!;
  console.log('[INTEGRATED-100K] ' + JSON.stringify(result));

  // Persist a per-engine record for the GA report (regardless of pass/fail).
  const projectName = testInfo.project.name;
  const outDir = resolve(__dirname, 'test-results');
  await mkdir(outDir, { recursive: true });
  const record = {
    project: projectName,
    ok: result.ok,
    N: result.N,
    browser: result.browser,
    stages: result.stages,
    errors: result.errors,
    logicalStorage: result.logicalStorage,
    capturedAt: new Date().toISOString(),
  };
  await writeFile(resolve(outDir, `qualification-${projectName}.json`), JSON.stringify(record, null, 2));

  // ---- correctness assertions (engine-agnostic) -----------------------------
  expect(result.N).toBe(100_000);
  expect(result.errors, 'driver reported errors: ' + (result.errors.join(' | ') || '(none)')).toEqual([]);
  expect(result.ok).toBe(true);

  const s = result.stages;
  const requiredStages = [
    'coldInstall',
    'pageAccess',
    'navIndexConstruction',
    'successivePublications',
    'heartbeatLease',
    'idleGc',
    'transactionBoundaryAuth',
    'navConsistency',
    'leaderHandoff',
  ];
  for (const name of requiredStages) {
    expect(s[name], `stage ${name} did not run`).toBeDefined();
    expect(s[name].ok, `stage ${name} failed: ${s[name].error ?? ''}`).toBe(true);
  }

  // Spot-check the strong correctness signals that the driver already enforced, so a regression in
  // either the driver or the bundle fails the qualification explicitly here too.
  // 6 overlay deltas + 1 full republish retire the original base + 6 overlays (7 retired revisions).
  expect(s.successivePublications.retiredCount).toBe(7);
  expect(s.idleGc.status).toBe('complete');
  expect(s.idleGc.reclaimedRevisions).toBe(7);
  expect(s.idleGc.retainedRecords).toBe(100_000 - 6);
  expect(s.transactionBoundaryAuth.status).toBe('access-obsolete');
  expect(s.leaderHandoff.takeoverAdvancedEpoch).toBe(true);
  expect(s.leaderHandoff.formerLeaderFenced).toBe(true);
  expect(s.leaderHandoff.disposedLeaderFenced).toBe(true);

  // The engines we run on must expose the coordination primitives this lifecycle relies on.
  expect(result.browser.hasWebLocks, 'navigator.locks unavailable in this engine').toBe(true);
  expect(result.browser.hasBroadcastChannel, 'BroadcastChannel unavailable in this engine').toBe(true);
});
