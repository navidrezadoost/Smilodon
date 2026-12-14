/**
 * SM-202 A-R1 — source-mapped CPU profiling (§12).
 *
 * Captures CDP CPU profiles (Chromium) for the SIX distinct phases of the
 * principal select scenario, run as SEPARATE profiled runs (never mixed into
 * the primary latency samples). Each phase is isolated with a fresh mount so a
 * profile attributes cost to that phase only. Quiet waiting between phases is
 * EXCLUDED from attribution by construction: each phase wraps ONLY the action.
 *
 * Phases:
 *   1. mountIngest      — create element + setItems(1000)
 *   2. coldOpen         — first open() through realization completion
 *   3. warmReopen       — close()+open() on an already-mounted list
 *   4. pointerSelect    — real pointer click on an option (trusted)
 *   5. keyboardSelect   — real ArrowDown*+Enter (trusted)
 *   6. chipRemove       — real pointer click on a chip-remove control (trusted)
 *
 * Profiles are source-mapped: CDP returns call frames with url+line/column and
 * the harness build carries source maps the report references; we surface the
 * function → (file:line,column) so a reader can map to source. Scripting self-
 * time is aggregated by function; long tasks and max interaction task are read
 * from the page's PerformanceObserver buffers around the same window.
 */
import { buildObservation } from '../harness/observations.mjs';

/** Aggregate a V8 CPU profile to self-time-by-function (top N). */
export function aggregateProfile(profile, topN = 40) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas || [];
  profile.samples?.forEach((id, i) => {
    const node = byId.get(id);
    if (!node) return;
    const cf = node.callFrame;
    const file = (cf.url || '').split('/').pop() || '(native)';
    const key = `${cf.functionName || '(anonymous)'} @ ${file}:${cf.lineNumber}:${cf.columnNumber}`;
    self.set(key, (self.get(key) || 0) + (dt[i] || 0));
  });
  const total = [...self.values()].reduce((a, b) => a + b, 0) || 1;
  const rows = [...self.entries()]
    .map(([k, v]) => ({ fn: k, selfMs: +(v / 1000).toFixed(2), pct: +((v / total) * 100).toFixed(2) }))
    .sort((a, b) => b.selfMs - a.selfMs)
    .slice(0, topN);
  const selfMsTotal = +([...self.values()].reduce((a, b) => a + b, 0) / 1000).toFixed(2);
  return { total, selfMsTotal, top: rows };
}

/**
 * Profile one phase. `action` is an async page function performed WHILE the
 * profiler runs. Returns aggregate + the raw profile (for a retained artifact).
 */
export async function profilePhase(browser, pageUrl, scenario, { phase, action }) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const client = await page.context().newCDPSession(page);
  await client.send('Profiler.enable');
  await client.send('Profiler.setSamplingInterval', { interval: 100 });
  await page.goto(pageUrl);
  await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });

  // Prepare state OUTSIDE the profiled window (mount/setup is not attributed to
  // the measured phase unless it IS the mount phase).
  await action.prepare(page, scenario);

  // Reset page-level observers for this window.
  await page.evaluate(() => { window.__sm202ArmPerf?.(); });

  await client.send('Profiler.start');
  const wallStart = Date.now();
  const actionResult = await action.run(page, scenario);
  const { profile } = await client.send('Profiler.stop');
  const wallMs = Date.now() - wallStart;

  // Long tasks + max interaction task observed during the window.
  const perf = await page.evaluate(() => window.__sm202TakePerf?.() ?? null).catch(() => null);

  await page.close();
  const agg = aggregateProfile(profile);
  return {
    phase,
    scenario: scenario.id,
    complete: actionResult?.complete ?? null,
    outcomes: actionResult?.outcomes ?? null,
    wallMs,
    profileSummary: agg,
    rawProfile: { nodes: profile.nodes.length, samples: (profile.samples || []).length },
    longTasks: perf?.longTasks ?? null,
    maxInteractionTaskMs: perf?.maxInteractionTaskMs ?? null,
    errors,
    // Retain the full profile for a source-mapped artifact written by the runner.
    _profile: profile,
  };
}

/**
 * Marker so profiling phases can be validated by the same gate as latency
 * workloads (a phase whose action timed out is NOT_QUALIFIED, not success).
 */
export function phaseObservation(phase, result) {
  return buildObservation('mount', { durationMs: result.wallMs, validity: { valid: result.complete !== false } }, {});
}
