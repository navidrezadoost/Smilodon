import { test, expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

interface StageResult {
  readonly ok: boolean;
  readonly ms: number;
  readonly error?: string;
  readonly [k: string]: unknown;
}
interface RuntimeEvidence {
  readonly ROWS: number;
  readonly retentionMs: number;
  readonly ok: boolean;
  readonly browser: { readonly ua: string; readonly engine?: string; readonly hasWebLocks: boolean; readonly hasBroadcastChannel: boolean };
  readonly stages: Record<string, StageResult>;
  readonly errors: string[];
  readonly logicalStorage: { usage: number | null; quota: number | null } | null;
}

declare global {
  interface Window {
    __RUNTIME_EVIDENCE__?: RuntimeEvidence;
  }
}

/**
 * SM-DH-GA-01-R3 · §3 — runtime evidence on the shipped bundle, in REAL browsers.
 *
 * Covers the runtime evidence the consolidated report was missing:
 *  - §3.1 real IdleGcScheduler liveness (defer before floor, auto-reclaim after floor, lease defer +
 *         reclaim on release, dispose stops the cadence), driven by injected timers + a fake clock;
 *  - §3.2 real SyncCoordinator end-to-end with a real installer-backed strategy + real post-publish
 *         GC (publication → checkpoint settlement → post-publish scheduling → reclamation);
 *  - §3.3 raw retained-storage accounting across the whole dataset scope (active + retired rows),
 *         before and after reclamation.
 *
 * Runs on Chromium, Firefox and WebKit (one project each). Writes
 * `test-results/runtime-evidence-<project>.json` for the GA report.
 */
test('runtime evidence: idle-GC liveness, integrated sync, retained-storage accounting (correctness asserted)', async ({
  page,
}, testInfo) => {
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('[driver console.error]', m.text());
  });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));

  await page.goto('/qualification/runtime-evidence.html');
  await page.waitForFunction(
    () => window.__RUNTIME_EVIDENCE__ && typeof window.__RUNTIME_EVIDENCE__.stages === 'object',
    undefined,
    { timeout: 5 * 60 * 1000 },
  );

  const captured = await page.evaluate(() => window.__RUNTIME_EVIDENCE__);
  expect(captured, 'driver did not publish a result').toBeDefined();
  const result = captured!;
  console.log('[RUNTIME-EVIDENCE] ' + JSON.stringify(result));

  const projectName = testInfo.project.name;
  const outDir = resolve(__dirname, 'test-results');
  await mkdir(outDir, { recursive: true });
  await writeFile(
    resolve(outDir, `runtime-evidence-${projectName}.json`),
    JSON.stringify({ project: projectName, ...result, capturedAt: new Date().toISOString() }, null, 2),
  );

  // ---- correctness assertions (engine-agnostic) -----------------------------
  expect(result.errors, 'driver reported errors: ' + (result.errors.join(' | ') || '(none)')).toEqual([]);
  expect(result.ok).toBe(true);

  const s = result.stages;
  const requiredStages = [
    'integratedSync',
    'accountingBeforeGc',
    'idleGcDeferredBeforeFloor',
    'idleGcReclaimsOnIdle',
    'accountingAfterGc',
    'disposeStopsIdleGc',
  ];
  for (const name of requiredStages) {
    expect(s[name], `stage ${name} did not run`).toBeDefined();
    expect(s[name].ok, `stage ${name} failed: ${s[name].error ?? ''}`).toBe(true);
  }

  // §3.2 — four publications committed (full/delta/delta/full), GC ran on each commit but deferred.
  expect((s.integratedSync.publications as unknown[]).length).toBe(4);
  expect(s.integratedSync.stateAfterSync).toBe('idle');
  expect(s.integratedSync.freshnessCommittedEqualsActive).toBe(true);
  expect(s.integratedSync.postPublishGcPasses).toBe(4);
  expect((s.integratedSync.postPublishGcStatuses as string[]).every((x) => x === 'complete')).toBe(true);
  expect((s.integratedSync.noChange as { kind: string }).kind).toBe('no-change');

  // §3.3 — raw retained rows exceed the active revision's resolved count while retired rows persist.
  expect((s.accountingBeforeGc.retiredRevisions as unknown[]).length).toBeGreaterThanOrEqual(1);
  expect(s.accountingBeforeGc.rawRecordRows as number).toBeGreaterThan(s.accountingBeforeGc.resolvedActiveRecords as number);

  // §3.1 — before the floor the tick defers; after the floor idle GC reclaims; disposal is inert.
  expect(s.idleGcDeferredBeforeFloor.passReclaimed).toBe(false);
  expect(s.idleGcReclaimsOnIdle.activeIntact).toBe(true);
  expect(s.idleGcReclaimsOnIdle.retiredRemaining).toBe(0);
  expect(s.disposeStopsIdleGc.reclaimCalls).toBe(0);

  // §3.3 — after GC only the active revision's rows remain, and the reclaimed rows equal the retired rows.
  expect(s.accountingAfterGc.reclaimedRawRecordRows).toBe(s.accountingAfterGc.retiredRowsInPreGc);
  const post = s.accountingAfterGc.postGc as { rawRecordRows: number; resolvedActiveRecords: number; retiredRevisions: unknown[] };
  expect(post.rawRecordRows).toBe(post.resolvedActiveRecords);
  expect(post.retiredRevisions).toHaveLength(0);

  expect(result.browser.hasWebLocks, 'navigator.locks unavailable in this engine').toBe(true);
  expect(result.browser.hasBroadcastChannel, 'BroadcastChannel unavailable in this engine').toBe(true);
});
