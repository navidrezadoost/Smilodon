/**
 * SM-202 A-R1-EXEC-002 — bounded execution controls (§6, §7, §8).
 *
 * Pure, testable helpers (no Playwright, no filesystem writes) for:
 *
 *   - EXACT scenario selection by id (replacing the ambiguous substring
 *     filter that could select `native-single-10000` when asked for
 *     `native-single-1000`);
 *   - exact workload-id and browser-id restriction;
 *   - a finite execution budget (deadline + max scenarios + max samples)
 *     with a terminal PASS | FAIL | BLOCKED | INCOMPLETE verdict;
 *   - batch/checkpoint identity so a completed batch can be validated and
 *     resumed independently, and an interrupted batch preserves prior
 *     completed observations;
 *   - "partial cannot pass full qualification": a bounded/diagnostic subset
 *     — or a subset selected by explicit ids — can NEVER produce a
 *     QUALIFIED full-matrix verdict.
 */

/** Terminal verdicts for a bounded execution (§7). */
export const VERDICTS = Object.freeze(['PASS', 'FAIL', 'BLOCKED', 'INCOMPLETE']);

/**
 * Parse a comma-separated list of ids, trimming and dropping empties. The list
 * is interpreted as EXACT ids — never substrings (§6).
 */
export function parseIdList(csv) {
  if (csv == null) return [];
  if (Array.isArray(csv)) return csv.map((s) => String(s).trim()).filter(Boolean);
  return String(csv).split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Select scenarios from the fixed matrix by EXACT id.
 *
 * Rules (§6):
 *   - `ids` is a list of EXACT scenario ids; each must exist in the matrix,
 *     otherwise an error is thrown listing the unknown ids (fail closed —
 *     a typo never silently selects nothing or the wrong scenario).
 *   - `secondary` allows secondary scenarios to remain in the base pool, but
 *     exact `ids` always take precedence: an exact id selects that scenario
 *     whether or not it is secondary.
 *   - substring matching is NOT performed. A request for `native-single-1000`
 *     selects exactly that id and never `native-single-1000-legacyfull` or
 *     `native-single-10000`.
 */
export function selectScenarios(matrix, { ids = [], secondary = false } = {}) {
  const exact = parseIdList(ids);
  if (exact.length > 0) {
    const byId = new Map(matrix.map((s) => [s.id, s]));
    const unknown = exact.filter((id) => !byId.has(id));
    if (unknown.length > 0) {
      return { scenarios: [], error: `unknown scenario id(s): ${unknown.join(', ')}`, exact };
    }
    // Preserve canonical matrix order and de-duplicate.
    const wanted = new Set(exact);
    return { scenarios: matrix.filter((s) => wanted.has(s.id)), error: null, exact };
  }
  return {
    scenarios: matrix.filter((s) => secondary || !s.secondary),
    error: null,
    exact,
  };
}

/**
 * Restrict the workloads of each selected scenario to an EXACT workload-id set
 * (when supplied). Unknown workload ids are a fail-closed error.
 */
export function selectWorkloads(scenarios, { workloadIds = [] } = {}) {
  const wanted = parseIdList(workloadIds);
  if (wanted.length === 0) return { scenarios, error: null };
  const known = new Set();
  for (const s of scenarios) for (const w of s.workloads) known.add(w);
  const unknown = wanted.filter((w) => !known.has(w));
  if (unknown.length > 0) {
    return { scenarios: [], error: `unknown workload id(s): ${unknown.join(', ')}` };
  }
  const set = new Set(wanted);
  const out = scenarios.map((s) => ({ ...s, workloads: s.workloads.filter((w) => set.has(w)) }))
    .filter((s) => s.workloads.length > 0);
  return { scenarios: out, error: null };
}

/**
 * Determine whether a run is a FULL-qualification run or a bounded/diagnostic
 * subset. A full qualification run requires: the full (non-subset) scenario
 * inventory for the run mode, all mandatory browsers, and no max-scenario /
 * explicit-id restriction. Any restriction ⇒ `fullQualification: false` (§6).
 */
export function classifyRunScope({
  exactIds, workloadIds, browsers, mandatoryBrowsers, selectedCount, fullPoolCount, secondary,
  maxScenarios, batch,
}) {
  const reasons = [];
  const ex = parseIdList(exactIds);
  const wl = parseIdList(workloadIds);
  if (ex.length > 0) reasons.push(`explicit exact scenario id selection (${ex.length})`);
  if (wl.length > 0) reasons.push(`explicit workload restriction (${wl.length})`);
  if (Number.isFinite(maxScenarios)) reasons.push(`maxScenarios=${maxScenarios}`);
  if (batch) reasons.push(`batched execution (${batch})`);
  for (const b of mandatoryBrowsers) {
    if (!parseIdList(browsers).includes(b)) reasons.push(`mandatory browser '${b}' not requested`);
  }
  if (selectedCount !== fullPoolCount) reasons.push(`selected ${selectedCount} of ${fullPoolCount} scenarios`);
  if (reasons.length > 0) reasons.push(...(secondary ? [] : []));
  return { fullQualification: reasons.length === 0, reasons };
}

/**
 * A bounded execution budget (§7). All fields optional/`Infinity`-able.
 *   - deadline: absolute epoch ms by which the run must stop gracefully
 *   - maxScenarios: stop before starting scenario #maxScenarios+1
 *   - maxWallMs: relative budget from `runStart`
 */
export function makeBudget({ deadline = null, maxScenarios = null, maxWallMs = null, runStart = Date.now() } = {}) {
  const absDeadline = deadline ?? (Number.isFinite(maxWallMs) ? runStart + maxWallMs : null);
  return {
    runStart,
    absDeadline,
    maxScenarios: Number.isFinite(maxScenarios) ? maxScenarios : null,
    scenarioCount: 0,
    exceededAt: null,
    stopReason: null,
    /** True if another scenario may be started. */
    canStartMore(now = Date.now()) {
      if (absDeadline != null && now >= absDeadline) { this.exceededAt ??= now; this.stopReason ??= 'deadline'; return false; }
      if (this.maxScenarios != null && this.scenarioCount >= this.maxScenarios) { this.stopReason ??= 'maxScenarios'; return false; }
      return true;
    },
    /** Terminal budget state for a verdict. */
    tripped(now = Date.now()) {
      if (absDeadline != null && now >= absDeadline) return { tripped: true, reason: this.stopReason || 'deadline' };
      if (this.maxScenarios != null && this.scenarioCount >= this.maxScenarios) return { tripped: true, reason: this.stopReason || 'maxScenarios' };
      return { tripped: false, reason: null };
    },
  };
}

/**
 * Compute the terminal verdict for a bounded execution (§7 / §8).
 *
 * - FAIL    — any invalid/failed observation in a cell that was attempted.
 * - BLOCKED — nothing could be attempted (e.g. no launchable browser).
 * - INCOMPLETE — a budget tripped, a subset was run, or a required cell is
 *   missing/insufficient. **A subset can never be PASS.**
 * - PASS    — a full-qualification scope with the underlying validator
 *   reporting QUALIFIED for every required cell.
 */
export function computeTerminalVerdict({ fullQualification, budgetTripped, budgetReason, attempted, invalid, validatorVerdict, missingMandatory = 0, insufficient = 0 }) {
  if (invalid > 0) return { verdict: 'FAIL', reason: 'one or more observations/cells are invalid' };
  if (!fullQualification) {
    return { verdict: 'INCOMPLETE', reason: `bounded/diagnostic subset (${budgetReason || 'subset selection'}) — cannot pass full qualification` };
  }
  if (budgetTripped) return { verdict: 'INCOMPLETE', reason: `execution budget tripped: ${budgetReason || 'unknown'}` };
  if (attempted === 0) return { verdict: 'BLOCKED', reason: 'no scenario could be attempted (no launchable browser)' };
  if (missingMandatory > 0) return { verdict: 'INCOMPLETE', reason: `${missingMandatory} mandatory scenario cell(s) missing` };
  if (insufficient > 0) return { verdict: 'INCOMPLETE', reason: `${insufficient} workload(s) short of required valid samples` };
  if (validatorVerdict !== 'QUALIFIED') return { verdict: 'INCOMPLETE', reason: `validator verdict ${validatorVerdict}` };
  return { verdict: 'PASS', reason: 'full matrix qualified' };
}

/** Deterministic batch identifier from the batch identity fields (§8). */
export function batchId({ target, browsers, scenarioIds, workloadIds = [], sourceCommitSha, harnessTreeSha, startedAt }) {
  const norm = [
    target, parseIdList(browsers).sort().join('+'),
    parseIdList(scenarioIds).join('+'), parseIdList(workloadIds).join('+'),
    sourceCommitSha || 'nocommit', harnessTreeSha || 'notree', startedAt || 'nostart',
  ].join('|');
  // djb2-style stable hash (no crypto dependency needed for an id token).
  let h = 5381;
  for (let i = 0; i < norm.length; i += 1) h = ((h << 5) + h + norm.charCodeAt(i)) >>> 0;
  return `batch-${h.toString(16)}`;
}

/**
 * Checkpoint/resume: decide which (browser, scenarioId) cells still need to
 * run, given a set of already-completed cell keys and the resume policy.
 *
 * A cell is "completed" iff a prior checkpoint recorded it with a terminal
 * classification of QUALIFIED (and a matching harness/source identity when
 * `requireSameProvenance` is set). Anything else is (re)run. Returned
 * `resumed` / `remaining` are deterministic.
 */
export function planResume({ cells, completed, policy = 'skip-qualified', requireSameProvenance = true, currentProvenance = null }) {
  const remaining = [];
  const resumed = [];
  for (const cell of cells) {
    const key = `${cell.browser}::${cell.id}`;
    const done = completed.get(key);
    if (policy === 'rerun-all') { remaining.push(cell); continue; }
    if (done && done.classification === 'QUALIFIED') {
      const provOk = !requireSameProvenance
        || (done.sourceCommitSha === currentProvenance?.sourceCommitSha
          && done.harnessTreeSha === currentProvenance?.harnessTreeSha);
      if (provOk) { resumed.push(key); continue; }
    }
    remaining.push(cell);
  }
  return { remaining, resumed };
}

/** Is a checkpoint's provenance compatible with the current harness? (§8) */
export function provenanceMatches(current, recorded) {
  if (!current || !recorded) return false;
  return current.sourceCommitSha === recorded.sourceCommitSha
    && current.harnessTreeSha === recorded.harnessTreeSha;
}
