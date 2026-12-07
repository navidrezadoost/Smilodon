import { describe, it, expect, vi } from 'vitest';
import {
  SparseMeasuredGeometry,
  ResizeObserverMeasurementAdapter,
  type ViewportRow,
  type QuerySnapshotId,
  type ResizeObserverLike,
  type ResizeObserverCtor,
} from '../src/sparse/index.js';

const SNAP = 'snap-w05' as QuerySnapshotId;

function optionRows(n: number): ViewportRow[] {
  const rows: ViewportRow[] = [];
  for (let i = 0; i < n; i += 1) rows.push({ rowKey: `k${i}`, kind: 'option', optionIndex: i, optionKey: `k${i}`, groupKey: null });
  return rows;
}

/** Fake ResizeObserver that records observe/unobserve/disconnect. */
class FakeRO implements ResizeObserverLike {
  static instances: FakeRO[] = [];
  observed = new Set<Element>();
  disconnected = false;
  constructor(public readonly cb: ResizeObserverCallback) { FakeRO.instances.push(this); }
  observe(t: Element) { this.observed.add(t); }
  unobserve(t: Element) { this.observed.delete(t); }
  disconnect() { this.disconnected = true; this.observed.clear(); }
  emit(entries: Array<{ target: Element; height: number }>) {
    const evs = entries.map((e) => ({ target: e.target, contentRect: { height: e.height }, borderBoxSize: [{ blockSize: e.height }] }));
    this.cb(evs as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver);
  }
}

function fakeEl(name: string): Element {
  return { name, getBoundingClientRect: () => ({ height: 0 }) } as unknown as Element;
}

function make() {
  FakeRO.instances = [];
  const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32 });
  geo.reset(SNAP, 1, optionRows(100));
  const flushCallbacks: Array<() => void> = [];
  const adapter = new ResizeObserverMeasurementAdapter({
    geometry: geo,
    snapshotId: SNAP,
    revision: 1,
    ResizeObserver: FakeRO as unknown as ResizeObserverCtor,
    schedule: (cb) => flushCallbacks.push(cb),
    // no readHeight -> uses the ResizeObserver entry's border-box height
  });
  const flushAll = () => { while (flushCallbacks.length) flushCallbacks.shift()!(); };
  return { geo, adapter, ro: FakeRO.instances[0], flushAll };
}

describe('P04-S3 W05 — ResizeObserverMeasurementAdapter', () => {
  it('observes only mounted rows and reports coalesced measurement into geometry', () => {
    const { geo, adapter, ro, flushAll } = make();
    const e1 = fakeEl('e1'); const e2 = fakeEl('e2');
    adapter.updateRows([{ element: e1, rowKey: 'k5' }, { element: e2, rowKey: 'k6' }]);
    expect(ro.observed.size).toBe(2);
    ro.emit([{ target: e1, height: 100 }, { target: e2, height: 33.5 }]);
    flushAll();
    expect(geo.heightOfRow(5)).toBe(100);
    expect(geo.heightOfRow(6)).toBe(33.5);
  });

  it('GM-14: unobserves recycled rows (no observer leak across remounts)', () => {
    const { adapter, ro } = make();
    const e1 = fakeEl('e1');
    adapter.updateRows([{ element: e1, rowKey: 'k5' }]);
    expect(ro.observed.has(e1)).toBe(true);
    adapter.updateRows([]); // row scrolled away / recycled
    expect(ro.observed.has(e1)).toBe(false);
  });

  it('GM-11: a pending batch observed before invalidation is rejected (stale layout generation)', () => {
    const { geo, adapter, ro, flushAll } = make();
    const e1 = fakeEl('e1');
    adapter.updateRows([{ element: e1, rowKey: 'k5' }]);
    ro.emit([{ target: e1, height: 100 }]); // observed under the current generation...
    geo.invalidate(); // ...then invalidation lands before the flush
    flushAll();
    expect(geo.isMeasured(5)).toBe(false); // rejected wholesale as stale
  });

  it('skips no-op re-reports (bounds callback volume)', () => {
    const { geo, adapter, ro, flushAll } = make();
    const e1 = fakeEl('e1');
    adapter.updateRows([{ element: e1, rowKey: 'k5' }]);
    ro.emit([{ target: e1, height: 100 }]);
    flushAll();
    const spy = vi.spyOn(geo, 'reportMeasurements');
    ro.emit([{ target: e1, height: 100 }]); // same height again
    flushAll();
    expect(spy).not.toHaveBeenCalled();
  });

  it('GM-14b: destroy() disconnects the observer and drops state', () => {
    const { adapter, ro } = make();
    const e1 = fakeEl('e1');
    adapter.updateRows([{ element: e1, rowKey: 'k5' }]);
    adapter.destroy();
    expect(ro.disconnected).toBe(true);
    expect(adapter.isActive).toBe(false);
  });

  it('SSR-safe: no ResizeObserver ctor -> inert adapter, no throw', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    const adapter = new ResizeObserverMeasurementAdapter({
      geometry: geo,
      snapshotId: SNAP,
      revision: 1,
      ResizeObserver: null,
    });
    expect(adapter.isActive).toBe(false);
    expect(() => { adapter.updateRows([{ element: fakeEl('x'), rowKey: 'k0' }]); adapter.flush(); adapter.destroy(); }).not.toThrow();
  });

  it('does not change selection/active-key (adapter only touches geometry)', () => {
    const { geo, adapter, ro, flushAll } = make();
    const e1 = fakeEl('e1');
    adapter.updateRows([{ element: e1, rowKey: 'k5' }]);
    ro.emit([{ target: e1, height: 100 }]);
    flushAll();
    // geometry has no selection concept; assert only geometry changed
    expect(geo.isMeasured(5)).toBe(true);
  });
});
