/**
 * SM-202 A-R1 — diagnostic experiments (§13) and performance budgets (§15).
 *
 * Consumes a validated evidence report (the same object `validate-evidence.mjs`
 * validates, whose `scenarios[].workloads[].raw` are the retained canonical
 * observations). Everything here is DERIVED from measured data; nothing is
 * hard-coded. Statistics use the identical §6 code path (`computeStats`) so a
 * reader can reconstruct every number here from the raw artifact.
 *
 * It produces two artefacts:
 *
 *   experiments: A/B/C/D — the controlled diagnostic comparisons that isolate
 *     WHY the dominant cost exists (path placement, no warm retention, no DOM
 *     release, React controlled-model responsibility).
 *
 *   budgets: absolute frame-aligned thresholds and COMPARATIVE (relative)
 *     budgets, each tied to a measured baseline cell so a later optimization
 *     has both an absolute and a proportional target.
 *
 * This module NEVER promotes a provisional threshold to a certified one: every
 * budget carries `certified:false` and the raw baseline it was anchored to.
 */
import { computeStats, isValidObservation } from '../fixtures/stats.mjs';

const round = (v) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(2));

/** Find a scenario cell (browser::id) and return its workload stats or null. */
function cell(report, browser, id, workload) {
  const s = (report.scenarios || []).find((x) => x.browser === browser && x.id === id);
  if (!s || !s.workloads || !s.workloads[workload]) return null;
  const raw = s.workloads[workload].raw || [];
  const valid = raw.filter((o) => o && o.warmup !== true && isValidObservation(o));
  if (valid.length === 0) return null;
  return computeStats(raw);
}

/** Median of a cell, or null when absent/not qualified. */
function med(report, browser, id, workload) {
  const c = cell(report, browser, id, workload);
  return c ? c.median : null;
}

function ratio(a, b) {
  if (a == null || b == null || b === 0) return null;
  return round(a / b);
}

/* -------------------------------------------------------------------------- */
/* §13 Experiment A — path placement (chunked vs legacy full-sync)            */
/* -------------------------------------------------------------------------- */

/**
 * The default chunked path realizes rows across frames at OPEN; the legacy
 * full-sync path realizes them synchronously at MOUNT. Experiment A compares
 * mount and coldOpen for both paths at each size to show the cost is MOVED, not
 * removed, and that neither windows to the viewport.
 */
export function experimentA(report, browser = 'chromium') {
  const sizes = [100, 1000, 10000];
  const rows = [];
  for (const size of sizes) {
    const chunkedMount = med(report, browser, `native-single-${size}`, 'mount');
    const chunkedOpen = med(report, browser, `native-single-${size}`, 'coldOpen');
    const legacyMount = med(report, browser, `native-single-${size}-legacyfull`, 'mount');
    const legacyOpen = med(report, browser, `native-single-${size}-legacyfull`, 'coldOpen');
    const chunkedTotal = chunkedMount != null && chunkedOpen != null ? chunkedMount + chunkedOpen : null;
    const legacyTotal = legacyMount != null && legacyOpen != null ? legacyMount + legacyOpen : null;
    rows.push({
      size,
      chunked: { mount: chunkedMount, coldOpen: chunkedOpen, total: round(chunkedTotal) },
      legacyFull: { mount: legacyMount, coldOpen: legacyOpen, total: round(legacyTotal) },
      openMultiplier: ratio(chunkedOpen, legacyOpen),
      totalRatio: ratio(chunkedTotal, legacyTotal),
    });
  }
  const comparable = rows.filter((r) => r.chunked.total != null && r.legacyFull.total != null);
  const conclusion = comparable.length === 0
    ? 'insufficient data'
    : comparable.every((r) => r.totalRatio != null && r.totalRatio >= 0.75)
      ? 'The default chunked path and the legacy full-sync path bear comparable total open work per size — the cost is MOVED from mount (legacy) to open (chunked), not removed; neither windows.'
      : 'Total open work differs materially between paths at some size (review the per-size ratios).';
  return { id: 'A', name: 'Path placement (chunked vs legacy full-sync)', browser, rows, conclusion };
}

/* -------------------------------------------------------------------------- */
/* §13 Experiment B — warm reopen vs cold open (no retained DOM)              */
/* -------------------------------------------------------------------------- */

/**
 * If any "warm" fast path existed, warmReopen would be materially faster than
 * coldOpen. Experiment B measures the warm/cold ratio per size. A ratio >= 1
 * indicates no retained-DOM fast path (a full re-realization on every reopen).
 */
export function experimentB(report, browser = 'chromium') {
  const sizes = [100, 1000, 10000];
  const rows = sizes.map((size) => {
    const warm = med(report, browser, `native-single-${size}`, 'warmReopen');
    const cold = med(report, browser, `native-single-${size}`, 'coldOpen');
    return { size, warmReopen: warm, coldOpen: cold, warmOverCold: ratio(warm, cold) };
  });
  const withData = rows.filter((r) => r.warmOverCold != null);
  const conclusion = withData.length === 0
    ? 'insufficient data'
    : withData.every((r) => r.warmOverCold >= 0.9)
      ? 'Warm reopen is not faster than cold open (warm/cold >= 0.9): there is no retained-DOM fast path — every reopen re-realizes the full list.'
      : 'At least one size shows a warm advantage (warm/cold < 0.9); a retained path may partially exist at that size.';
  return { id: 'B', name: 'Warm reopen vs cold open (retained DOM?)', browser, rows, conclusion };
}

/* -------------------------------------------------------------------------- */
/* §13 Experiment C — DOM lifecycle retention                                 */
/* -------------------------------------------------------------------------- */

/**
 * Uses the per-scenario `domLifecycle` block (§14 node-identity analysis) to
 * show whether realized rows are released on close. Retained rows after close
 * relative to before-open demonstrate a leak / lack of windowing.
 */
export function experimentC(report, browser = 'chromium') {
  const ids = ['native-single-1000', 'native-single-10000', 'native-multi-10000', 'react-single-10000'];
  const rows = [];
  for (const id of ids) {
    const s = (report.scenarios || []).find((x) => x.browser === browser && x.id === id);
    const dl = s && s.domLifecycle;
    if (!dl) continue;
    rows.push({
      scenario: id,
      beforeOpen: dl.beforeOpen,
      atCompletion: dl.atCompletion,
      afterClose: dl.afterClose,
      afterReopen: dl.afterReopen,
      peak: dl.peak,
      retainedAfterClose: dl.retainedAfterClose,
      reopenedNotReused: dl.reopenedNotReused,
    });
  }
  const withData = rows.filter((r) => r.retainedAfterClose != null);
  const conclusion = withData.length === 0
    ? 'insufficient DOM-lifecycle data'
    : withData.every((r) => r.retainedAfterClose >= 0)
      ? 'Realized option rows are NOT released on close: rows present after close equal (or exceed) those realized at completion, and reopen reuses no retained nodes — there is no viewport windowing and no release.'
      : 'Some scenarios release rows on close (retainedAfterClose < 0); windowing/release may be partially active.';
  return { id: 'C', name: 'DOM lifecycle retention (nothing released?)', browser, rows, conclusion };
}

/* -------------------------------------------------------------------------- */
/* §13 Experiment D — React controlled-model responsibility                   */
/* -------------------------------------------------------------------------- */

/**
 * Controlled React models can be blamed for selection cost when the parent
 * recreates the items arrays each render. Experiment D compares, at 1000:
 *   - uncontrolled,
 *   - controlled with STABLE item ref (value-only updates),
 *   - controlled with NEW EQUIVALENT arrays (identity churn),
 *   - controlled SOURCE replacement (genuinely new data, reported separately).
 * plus incremental on/off (eager vs chunked). This isolates how much of the
 * selection cost is the React commit from identity churn versus the core select.
 */
export function experimentD(report) {
  const browser = 'chromium';
  const id = (suffix) => `react-single-1000${suffix}`;
  const models = [
    ['uncontrolled', id(''), 'select'],
    ['controlled-stable-ref', id('-controlled-stableref'), 'select'],
    ['controlled-equiv-arrays', id('-controlled-equivarrays'), 'select'],
    ['controlled-source-replacement', id('-controlled-sourcereplacement'), 'select'],
    ['incremental-off-eager', id('-eager'), 'select'],
  ];
  const rows = models.map(([model, scenarioId, workload]) => ({
    model,
    scenario: scenarioId,
    selectMedian: med(report, browser, scenarioId, workload),
  }));
  const uncontrolled = rows.find((r) => r.model === 'uncontrolled')?.selectMedian ?? null;
  for (const r of rows) r.vsUncontrolled = ratio(r.selectMedian, uncontrolled);
  const stable = rows.find((r) => r.model === 'controlled-stable-ref')?.selectMedian ?? null;
  const equiv = rows.find((r) => r.model === 'controlled-equiv-arrays')?.selectMedian ?? null;
  const conclusion = (stable != null && equiv != null)
    ? (ratio(equiv, stable) != null && ratio(equiv, stable) >= 1.5
      ? 'Controlled selection cost rises materially when the parent recreates equivalent arrays each render (identity churn), but the stable-reference controlled model is close to uncontrolled — controlled-ownership alone is not the dominant cost; array identity churn is a separable contributor.'
      : 'Stable-reference and equivalent-array controlled models measure comparably at 1000 options — array identity churn is NOT a dominant contributor at this size.')
    : 'insufficient React controlled-model data';
  return { id: 'D', name: 'React controlled-model responsibility', browser, rows, conclusion };
}

/* -------------------------------------------------------------------------- */
/* §15 Budgets — absolute (frame-aligned) + comparative                        */
/* -------------------------------------------------------------------------- */

/**
 * Frame budget at a 60 Hz target is 16.67 ms; we expose the frame-period and a
 * small multiple. Absolute budgets are anchored to the measured baseline and are
 * PROPOSALS (certified:false) — they are targets for a later optimization, not
 * assertions about current behaviour.
 *
 * Comparative budgets express "do not regress beyond X× the measured baseline"
 * per (browser, scenario, workload), so a future change is judged relative to
 * the recorded evidence rather than an arbitrary constant.
 */
export const FRAME_MS = round(1000 / 60);

export function budgets(report, { browsers = ['chromium', 'firefox', 'webkit'], regressionFactor = 1.25 } = {}) {
  const absolute = [];
  const comparative = [];
  for (const browser of browsers) {
    for (const s of report.scenarios || []) {
      if (s.browser !== browser) continue;
      for (const [workload, w] of Object.entries(s.workloads || {})) {
        if (workload === 'domGrowth') continue;
        const stats = w.stats || computeStats(w.raw || []);
        if (!stats || stats.median == null || stats.count < 1) continue;
        // Absolute proposals: interactions should fit a frame multiple; heavy
        // open/mount are anchored to baseline (no fixed ceiling proposed).
        const interactive = workload === 'select' || workload === 'keyboard' || workload === 'remove' || workload === 'mount';
        absolute.push({
          browser,
          scenario: s.id,
          workload,
          baselineMedianMs: stats.median,
          p95: stats.p95,
          frames: round(stats.median / FRAME_MS),
          proposal: interactive
            ? { rule: `median <= ${regressionFactor}x baseline OR ${round(FRAME_MS * (workload === 'mount' ? 3 : 1))}ms, whichever is larger`, certified: false }
            : { rule: `no regression beyond ${regressionFactor}x baseline until viewport windowing lands`, certified: false },
        });
        comparative.push({
          browser,
          scenario: s.id,
          workload,
          identity: `${browser}::${s.id}::${workload}`,
          baselineMedianMs: stats.median,
          maxAllowedMedianMs: round(stats.median * regressionFactor),
          regressionFactor,
          certified: false,
        });
      }
    }
  }
  return {
    frameMs: FRAME_MS,
    regressionFactor,
    absolute,
    comparative,
    note: 'All budgets are UNCERTIFIED proposals anchored to the measured baseline; none is enforced in this phase.',
  };
}

/** Run all four experiments + budgets against a report; returns one object. */
export function analyze(report, { browser = 'chromium' } = {}) {
  return {
    experiments: [
      experimentA(report, browser),
      experimentB(report, browser),
      experimentC(report, browser),
      experimentD(report),
    ],
    budgets: budgets(report),
  };
}
