/**
 * SM-202 benchmark statistics (A-R1 §6).
 *
 * Statistics are computed ONLY from VALID raw observations (§6): an observation
 * participates iff its functional invariants passed and its duration is finite.
 * Invalids are excluded from the sample set but retained in `raw`; their count
 * is reported so nothing is dropped silently.
 *
 * Quantile method (documented, §6): LINEAR INTERPOLATION between order statistics
 * (the same method as R type-7 / NumPy default / Excel PERCENTILE.INC):
 *
 *     pos = (n - 1) * q
 *     base = floor(pos); frac = pos - base
 *     Q(q) = sorted[base] + frac * (sorted[base + 1] - sorted[base])
 *
 * This is deterministic and reproducible: `recomputeFromRaw` yields the SAME
 * numbers as `computeStats` for the same valid set, so a report's stats can be
 * independently reconstructed from its raw observations.
 *
 * p99 is deliberately NOT a certified metric (§7): at the sampling counts used
 * here a p99 is a handful of order statistics, not a stable estimate. Callers
 * MUST NOT present p99 as a qualified value; `computeStats` reports p99 only with
 * an explicit note and `certified: false`.
 */

/** Is a raw observation included in the valid sample set? */
export function isValidObservation(o) {
  if (!o || typeof o !== 'object') return false;
  if (o.valid === false) return false;
  if (o.error) return false;
  if (o.timedOut === true) return false;
  if (o.warmup === true) return false;
  return typeof o.durationMs === 'number' && Number.isFinite(o.durationMs);
}

/** Linear-interpolation quantile (R type 7). */
export function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const frac = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + frac * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

const round = (v) => (v == null ? null : +v.toFixed(2));

/**
 * Compute statistics from an array of numeric samples OR from a raw-observation
 * array (§6). When given raw observations, invalids are counted and excluded.
 *
 * @param {(number|object|null)[]} samples
 * @returns {{count:number, invalid:number, median:number|null, p95:number|null,
 *   min:number|null, max:number|null, p99:number|null, p99Certified:false,
 *   quantileMethod:string, samples:number[]}}
 */
export function computeStats(samples) {
  const isRaw = samples.length > 0 && typeof samples[0] === 'object' && samples[0] !== null;
  let valid;
  let invalid;
  if (isRaw) {
    valid = samples.filter(isValidObservation).map((o) => o.durationMs);
    invalid = samples.length - valid.length;
  } else {
    valid = samples.filter((s) => typeof s === 'number' && Number.isFinite(s));
    invalid = samples.length - valid.length;
  }
  const sorted = [...valid].sort((a, b) => a - b);
  return {
    count: valid.length,
    invalid,
    median: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    min: round(sorted.length ? sorted[0] : null),
    max: round(sorted.length ? sorted[sorted.length - 1] : null),
    // p99 is reported but NOT certified (§7): small sample -> unstable tail.
    p99: round(quantile(sorted, 0.99)),
    p99Certified: false,
    quantileMethod: 'r-type-7-linear-interpolation',
    samples: sorted.map(round),
  };
}

/**
 * Independently recompute statistics from raw observations (§6). This is the
 * function a validator/auditor uses; it MUST agree with `computeStats(raw)`.
 */
export function recomputeFromRaw(raw) {
  return computeStats(raw);
}
