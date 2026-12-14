/**
 * SM-202 benchmark statistics.
 *
 * Reports median / p95 / min / max / count and an `invalid` count for null
 * samples (workload failures). No fabricated values; nulls are counted, never
 * dropped silently.
 */

function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

/**
 * @param {(number|null)[]} samples raw samples (may contain null for failures)
 */
export function computeStats(samples) {
  const valid = samples.filter((s) => typeof s === 'number' && Number.isFinite(s));
  const invalid = samples.length - valid.length;
  const sorted = [...valid].sort((a, b) => a - b);
  const round = (v) => (v == null ? null : +v.toFixed(2));
  return {
    count: valid.length,
    invalid,
    median: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    min: round(sorted.length ? sorted[0] : null),
    max: round(sorted.length ? sorted[sorted.length - 1] : null),
  };
}
