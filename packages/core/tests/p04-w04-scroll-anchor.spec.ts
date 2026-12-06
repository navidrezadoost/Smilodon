import { describe, it, expect } from 'vitest';
import {
  SparseMeasuredGeometry,
  ScrollAnchorCoordinator,
  type ViewportRow,
  type QuerySnapshotId,
  type AnchorRowResolver,
} from '../src/sparse/index.js';

const SNAP = 'snap-w04' as QuerySnapshotId;

function optionRows(n: number): ViewportRow[] {
  const rows: ViewportRow[] = [];
  for (let i = 0; i < n; i += 1) {
    rows.push({ rowKey: `k${i}`, kind: 'option', optionIndex: i, optionKey: `k${i}`, groupKey: null });
  }
  return rows;
}

/** Simple resolver over an array of rows for a single snapshot. */
function resolverFor(rows: ViewportRow[], snap = SNAP): AnchorRowResolver {
  const ordinal = new Map<string, number>();
  rows.forEach((r, i) => ordinal.set(r.rowKey, i));
  return {
    ordinalOfKey(s, key) { return s === snap ? (ordinal.get(key) ?? null) : null; },
    keyOfOrdinal(s, o) { return s === snap && o >= 0 && o < rows.length ? rows[o].rowKey : null; },
  };
}

function makeGeo(rows: ViewportRow[], optH = 32) {
  const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: optH, estimatedHeaderHeight: optH });
  geo.reset(SNAP, 1, rows);
  return geo;
}

function report(geo: SparseMeasuredGeometry, meas: Array<{ rowKey: string; heightPx: number }>) {
  return geo.reportMeasurements({ snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements: meas });
}

describe('P04-S3 W04 — ScrollAnchorCoordinator', () => {
  it('GM-05: measurement ABOVE the anchor keeps the anchor visually fixed (no jump)', () => {
    const rows = optionRows(100);
    const geo = makeGeo(rows);
    const coord = new ScrollAnchorCoordinator({ resolver: resolverFor(rows), geometry: geo });

    // Viewport top at row 20 (offset 640).
    const scrollTop = 20 * 32;
    coord.capture(scrollTop, SNAP);
    expect(coord.getAnchor()?.rowKey).toBe('k20');

    // Measure row 5 taller (above the anchor): +68px pushes everything below down.
    report(geo, [{ rowKey: 'k5', heightPx: 100 }]);
    const rec = coord.reconcile(scrollTop, SNAP);
    // Anchor row k20 now starts 68px lower; we add +68 so it stays put at the top.
    expect(rec.reason).toBe('above');
    expect(rec.apply).toBe(68);
    expect(rec.targetScrollTop).toBe(scrollTop + 68);
  });

  it('GM-06: measurement BELOW the anchor makes no scroll change', () => {
    const rows = optionRows(100);
    const geo = makeGeo(rows);
    const coord = new ScrollAnchorCoordinator({ resolver: resolverFor(rows), geometry: geo });
    const scrollTop = 20 * 32;
    coord.capture(scrollTop, SNAP);
    report(geo, [{ rowKey: 'k80', heightPx: 200 }]); // below
    const rec = coord.reconcile(scrollTop, SNAP);
    expect(rec.apply).toBe(0);
    expect(rec.reason).toBe('at-or-below');
  });

  it('GM-06b: measurement of the anchor row itself does not move its top', () => {
    const rows = optionRows(100);
    const geo = makeGeo(rows);
    const coord = new ScrollAnchorCoordinator({ resolver: resolverFor(rows), geometry: geo });
    const scrollTop = 20 * 32;
    coord.capture(scrollTop, SNAP);
    report(geo, [{ rowKey: 'k20', heightPx: 90 }]); // anchor row grows; its TOP is unchanged
    expect(coord.reconcile(scrollTop, SNAP).apply).toBe(0);
  });

  it('GM-12: anchor removed -> explicit fallback retains offset (no jump)', () => {
    const rows = optionRows(50);
    const geo = makeGeo(rows);
    // Capture with a resolver that knows the key, then reconcile with one that reports it absent.
    const absentResolver: AnchorRowResolver = {
      ordinalOfKey() { return null; },
      keyOfOrdinal(s, o) { return s === SNAP ? rows[o]?.rowKey ?? null : null; },
    };
    const coord = new ScrollAnchorCoordinator({ resolver: absentResolver, geometry: geo });
    coord.capture(20 * 32, SNAP);
    expect(coord.getAnchor()?.rowKey).toBe('k20');
    const rec = coord.reconcile(20 * 32, SNAP);
    expect(rec.fellBack).toBe(true);
    expect(rec.reason).toBe('fallback-retain-offset');
    expect(rec.apply).toBe(0); // retained offset, no silent jump
  });

  it('GM-12b: fallback to nearest surviving key when provided', () => {
    const rows = optionRows(50);
    const geo = makeGeo(rows);
    const absentResolver: AnchorRowResolver = {
      ordinalOfKey(s, key) { return s === SNAP && key !== 'k20' ? rows.findIndex((r) => r.rowKey === key) : null; },
      keyOfOrdinal(s, o) { return s === SNAP ? rows[o]?.rowKey ?? null : null; },
    };
    const coord = new ScrollAnchorCoordinator({
      resolver: absentResolver,
      geometry: geo,
      nearestSurvivingKey: () => 'k19',
    });
    coord.capture(20 * 32, SNAP);
    expect(coord.getAnchor()?.rowKey).toBe('k20');
    const rec = coord.reconcile(20 * 32, SNAP);
    expect(rec.fellBack).toBe(true);
    expect(rec.reason).toBe('fallback-nearest');
    expect(rec.targetScrollTop).toBe(19 * 32); // k19 at top, displacement 0
  });

  it('anchor does not bind across a different snapshot', () => {
    const rows = optionRows(50);
    const geo = makeGeo(rows);
    const coord = new ScrollAnchorCoordinator({ resolver: resolverFor(rows), geometry: geo });
    coord.capture(20 * 32, SNAP);
    const rec = coord.reconcile(20 * 32, 'other' as QuerySnapshotId);
    expect(rec.reason).toBe('no-anchor');
    expect(rec.apply).toBe(0);
  });

  it('GM-16: revealTarget (selected-first / Home / End) returns the row top offset', () => {
    const rows = optionRows(50);
    const geo = makeGeo(rows);
    const coord = new ScrollAnchorCoordinator({ resolver: resolverFor(rows), geometry: geo });
    expect(coord.revealTarget(SNAP, 'k0')).toBe(0);
    expect(coord.revealTarget(SNAP, 'k30')).toBe(30 * 32);
    expect(coord.revealTarget(SNAP, 'missing')).toBeNull();
  });
});
