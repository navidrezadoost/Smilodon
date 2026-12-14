/**
 * SM-202 performance harness — canonical observation records (A-R1 §4/§5/§6).
 *
 * A single timed measurement is stored as a canonical OBSERVATION with a fixed
 * shape so the runner can retain it verbatim, the validator can recompute
 * validity/counts from the raw array, and `fixtures/stats.mjs` can derive stats
 * deterministically. The canonical fields are:
 *
 *   {
 *     durationMs  : number|null  — the primary latency for this workload
 *     timedOut    : boolean      — a measurement wait hit its timeout (NEVER success)
 *     valid       : boolean      — functional invariant held (see §4)
 *     invalidReason?: string     — why `valid` is false (surfaced in validation)
 *     error?      : string       — an exception escaped the measurement
 *     warmup      : boolean      — warm-up sample (excluded from stats)
 *     state       : 'QUALIFIED'|'UNSUPPORTED'|'NOT_QUALIFIED'|'BLOCKED'|'INCOMPLETE'
 *     unsupportedReason?: string — reason a metric is unsupported on this engine
 *     // plus workload-specific boundary detail (all optional, never used for
 *     // stats but preserved for attribution / reconstruction):
 *     boundaries, subMetrics, trusted, programmatic, eventTiming, dom, ...
 *   }
 *
 * `buildObservation` normalizes the driver's return value into this shape. It is
 * deliberately conservative: any signal of failure (timeout, invariant failure,
 * exception, null primary) yields `valid:false`, never a silent success.
 */

/** Workload → the primary latency boundary the harness measures. */
const PRIMARY_BOUNDARY = {
  mount: (r) => r.cardMs ?? r.mountMs ?? r.setItemsMs ?? r.renderMs ?? r.optionIngestionMs ?? r.componentCreateMs,
  scroll: (r) => r.scrollConvergenceMs,
  filter: (r) => r.filterConvergenceMs,
  coldOpen: (r) => r.settledMs,
  warmReopen: (r) => r.settledMs,
  select: (r) => r.trustedConvergenceMs ?? r.selectionConvergenceMs ?? r.selectMs,
  keyboard: (r) => r.trustedConvergenceMs ?? r.keyboardMs,
  remove: (r) => r.trustedConvergenceMs ?? r.removeMs,
  domGrowth: (r) => r.rows,
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Normalize a driver return into a canonical observation.
 * @param {string} workload
 * @param {object|null} raw   driver return (or null when the call threw)
 * @param {object}  [opts]
 * @param {boolean} [opts.warmup]
 * @param {string}  [opts.error]   exception text captured by the caller
 * @param {boolean|null} [opts.validOverride] explicit gate result from the driver
 * @param {string}  [opts.invalidReason]
 */
export function buildObservation(workload, raw, opts = {}) {
  const { warmup = false, error = null, validOverride = null, invalidReason = null } = opts;
  const obs = {
    workload,
    warmup,
    timedOut: false,
    valid: true,
    invalidReason: null,
    error: error ?? null,
    durationMs: null,
    state: 'QUALIFIED',
  };

  if (error) {
    obs.error = error;
    obs.valid = false;
    obs.invalidReason = invalidReason || 'measurement threw';
    obs.state = 'NOT_QUALIFIED';
    return obs;
  }
  if (!raw || typeof raw !== 'object') {
    obs.valid = false;
    obs.invalidReason = invalidReason || 'no measurement returned';
    obs.state = 'BLOCKED';
    return obs;
  }

  // Carry the driver's own failure signals explicitly.
  const timedOut = raw.timedOut === true
    || raw.outcome === 'timeout'
    || (raw.states && Object.values(raw.states).includes('timeout'))
    || (raw.outcomes && Object.values(raw.outcomes).includes('timeout'));
  obs.timedOut = Boolean(timedOut);

  // The primary metric.
  const pick = PRIMARY_BOUNDARY[workload];
  const primary = pick ? pick(raw) : null;
  obs.durationMs = isNum(primary) ? primary : null;

  // Functional invariant gate (§4). The driver reports `{valid, reasons}` from
  // assert* methods; the runner passes it via validOverride when it has run the
  // gate itself (trusted path), otherwise a nested `validity` is honored.
  let valid = true;
  let reason = null;
  const gate = raw.validity ?? raw.assertion ?? null;
  if (gate && gate.valid === false) {
    valid = false;
    reason = Array.isArray(gate.reasons) ? gate.reasons.join('; ') : 'functional invariant failed';
  }
  if (validOverride === false) {
    valid = false;
    reason = invalidReason || reason || 'functional invariant failed';
  }
  if (raw.valid === false) {
    valid = false;
    reason = raw.invalidReason || reason || 'driver marked observation invalid';
  }
  // A workload whose primary boundary is null (except the one-shot snapshot)
  // is not a valid latency observation.
  if (workload !== 'domGrowth' && obs.durationMs === null) {
    valid = false;
    reason = reason || 'primary boundary not observed';
  }

  obs.valid = valid && !obs.timedOut;
  if (!obs.valid && !reason) reason = obs.timedOut ? 'measurement wait timed out' : 'invalid';
  obs.invalidReason = obs.valid ? null : reason;
  obs.state = obs.valid ? 'QUALIFIED' : 'NOT_QUALIFIED';

  // Preserve workload-specific detail for attribution (never used for stats).
  obs.boundaries = raw.boundaries ?? null;
  obs.subMetrics = raw.subMetrics ?? null;
  obs.trusted = raw.trusted ?? null;
  obs.programmatic = raw.programmatic ?? null;
  obs.eventTiming = raw.eventTiming ?? null;
  obs.dom = raw.dom ?? raw.domCounts ?? null;
  obs.rows = raw.rows ?? null;
  obs.inputDelayMs = isNum(raw.inputDelayMs) ? raw.inputDelayMs : null;
  return obs;
}

/** A no-execution placeholder observation (e.g. a workload not run). */
export function blockedObservation(workload, reason) {
  return buildObservation(workload, null, { invalidReason: reason });
}
