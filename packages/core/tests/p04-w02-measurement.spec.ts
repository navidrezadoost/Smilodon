import { describe, it, expect } from 'vitest';
import {
  isValidHeight,
  sanitizeMeasurements,
  type RowMeasurement,
  type MeasurementBatch,
} from '../src/sparse/index.js';

describe('P04-S3 W02 — measurement contract helpers', () => {
  it('isValidHeight accepts positive finite (incl. fractional) and rejects invalid', () => {
    expect(isValidHeight(32)).toBe(true);
    expect(isValidHeight(32.5)).toBe(true);
    expect(isValidHeight(0.5)).toBe(true);
    expect(isValidHeight(0)).toBe(false);
    expect(isValidHeight(-1)).toBe(false);
    expect(isValidHeight(Number.NaN)).toBe(false);
    expect(isValidHeight(Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('sanitizeMeasurements keeps valid rows, drops invalid/empty-key, preserves fractions', () => {
    const input: RowMeasurement[] = [
      { rowKey: 'a', heightPx: 40 },
      { rowKey: 'b', heightPx: 33.25 }, // fractional preserved
      { rowKey: 'c', heightPx: 0 }, // dropped (zero)
      { rowKey: 'd', heightPx: -5 }, // dropped (negative)
      { rowKey: 'e', heightPx: Number.NaN }, // dropped (NaN)
      { rowKey: '', heightPx: 20 }, // dropped (empty key)
      // @ts-expect-error — non-string key is invalid at runtime
      { rowKey: 123, heightPx: 20 },
    ];
    const out = sanitizeMeasurements(input);
    expect(out.map((m) => m.rowKey)).toEqual(['a', 'b']);
    expect(out[1].heightPx).toBe(33.25);
  });

  it('MeasurementBatch shape carries snapshot + layout generation + revision', () => {
    const batch: MeasurementBatch = {
      snapshotId: 'snap-1' as MeasurementBatch['snapshotId'],
      layoutGeneration: 3,
      revision: 5,
      measurements: [{ rowKey: 'a', heightPx: 40 }],
    };
    expect(batch.layoutGeneration).toBe(3);
    expect(batch.measurements).toHaveLength(1);
  });
});
