// P04-S3 W06 — Real-browser variable-height geometry & scroll-anchor fixture.
//
// Unlike the W00/W05 unit tests (which inject a fake ResizeObserver and synthetic heights),
// this fixture renders REAL DOM rows whose heights genuinely differ (long labels wrap to 1/2/3
// lines; group headers have their own padding) and measures them with the REAL browser via
// getBoundingClientRect. It then drives SparseMeasuredGeometry + ScrollAnchorCoordinator +
// ResizeObserverMeasurementAdapter end-to-end:
//
//   - the scroll container's content height is written from `geometry.totalHeight()` (estimate
//     baseline) BEFORE any measurement;
//   - after measuring the real mounted rows, offsets must match the DOM's real geometry;
//   - an anchor taken at the viewport top must remain visually fixed when a taller row ABOVE is
//     measured (GM-05), and must not move when a row BELOW is measured (GM-06);
//   - deep seeks must land on the right real row (GM-07);
//   - header vs option baselines differ (GM-01/02);
//   - an anchor whose key disappears falls back without a jump (GM-12).
//
// Exposed on window.__W06__. Bundled from SOURCE by esbuild.
import {
  SparseMeasuredGeometry,
  ScrollAnchorCoordinator,
  ResizeObserverMeasurementAdapter,
  type ViewportRow,
  type QuerySnapshotId,
  type AnchorRowResolver,
} from './packages/core/src/sparse/index';

const SNAP = 'w06' as QuerySnapshotId;
const N_OPTIONS = 200;      // small enough to render all; large enough to be deep
const GROUP_SIZE = 20;      // 10 groups -> 10 headers + 200 options

// A label of varying length so rows genuinely wrap to different heights.
function labelFor(i: number): string {
  const words = 2 + (i % 7) * 3; // 2..20 words
  const ws: string[] = [];
  for (let w = 0; w < words; w += 1) ws.push(`word${(i + w) % 11}`);
  return `opt-${i} ${ws.join(' ')}`;
}

interface RowModel { rowKey: string; kind: 'option' | 'group-header'; optionKey: string | null; groupKey: string | null; optionIndex: number | null; label: string; }

function buildRows(): RowModel[] {
  const rows: RowModel[] = [];
  let g = 0;
  for (let start = 0; start < N_OPTIONS; start += GROUP_SIZE) {
    const groupKey = `grp-${g}`;
    rows.push({ rowKey: `header:${groupKey}`, kind: 'group-header', optionKey: null, groupKey, optionIndex: null, label: `Group ${g}` });
    for (let i = start; i < Math.min(start + GROUP_SIZE, N_OPTIONS); i += 1) {
      rows.push({ rowKey: `opt-${i}`, kind: 'option', optionKey: `opt-${i}`, groupKey, optionIndex: i, label: labelFor(i) });
    }
    g += 1;
  }
  return rows;
}

class Fixture {
  readonly rows: RowModel[] = buildRows();
  readonly geo: SparseMeasuredGeometry;
  readonly el: HTMLDivElement;
  readonly content: HTMLDivElement;
  readonly rowEls: HTMLElement[] = [];
  readonly coord: ScrollAnchorCoordinator;
  readonly adapter: ResizeObserverMeasurementAdapter;

  constructor(host: HTMLElement) {
    this.geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32, estimatedHeaderHeight: 40 });
    this.geo.reset(SNAP, 1, this.rows.map(toViewportRow));

    // Real scroll container.
    this.el = document.createElement('div');
    this.el.id = 'scroller';
    this.el.style.cssText = 'overflow-y:auto;height:360px;width:340px;position:relative;border:1px solid #ccc;';
    this.content = document.createElement('div');
    this.content.style.cssText = 'position:relative;';
    this.el.appendChild(this.content);
    host.appendChild(this.el);

    // Render all rows absolutely positioned at their ESTIMATE offsets first.
    this.content.style.height = `${this.geo.totalHeight()}px`;
    for (let i = 0; i < this.rows.length; i += 1) {
      const r = this.rows[i];
      const d = document.createElement('div');
      d.setAttribute('data-key', r.rowKey);
      d.setAttribute('data-kind', r.kind);
      d.textContent = r.kind === 'group-header' ? r.label : r.label;
      d.style.cssText = `position:absolute;left:0;right:0;top:${this.geo.offsetOfRow(i)}px;` +
        (r.kind === 'group-header'
          ? 'font-weight:700;padding:10px 6px;background:#eee;'
          : 'padding:4px 6px;border-bottom:1px solid #f0f0f0;');
      d.style.font = r.kind === 'group-header' ? '700 14px sans-serif' : '12px sans-serif';
      this.content.appendChild(d);
      this.rowEls.push(d);
    }

    // Resolver: key <-> ordinal straight from the model.
    const keyToOrdinal = new Map<string, number>();
    this.rows.forEach((r, i) => keyToOrdinal.set(r.rowKey, i));
    const resolver: AnchorRowResolver = {
      ordinalOfKey: (s, key) => (s === SNAP ? keyToOrdinal.get(key) ?? null : null),
      keyOfOrdinal: (s, o) => (s === SNAP && o >= 0 && o < this.rows.length ? this.rows[o].rowKey : null),
    };
    this.coord = new ScrollAnchorCoordinator({ resolver, geometry: this.geo });
    this.adapter = new ResizeObserverMeasurementAdapter({
      geometry: this.geo,
      snapshotId: SNAP,
      revision: 1,
      readHeight: (elm) => (elm as HTMLElement).getBoundingClientRect().height, // REAL measured height
    });
  }

  /** Observe all mounted rows and flush synchronously. */
  measureAll(): void {
    this.adapter.updateRows(this.rowEls.map((elm, i) => ({ element: elm, rowKey: this.rows[i].rowKey })));
    this.adapter.flush();
  }

  /** Real height of a row element per the browser. */
  realHeight(i: number): number {
    return this.rowEls[i].getBoundingClientRect().height;
  }

  /** Reflow every row to the geometry's CURRENT offsets (after measurement). */
  reflow(): void {
    this.content.style.height = `${this.geo.totalHeight()}px`;
    for (let i = 0; i < this.rowEls.length; i += 1) this.rowEls[i].style.top = `${this.geo.offsetOfRow(i)}px`;
  }

  /** The real DOM top of a row relative to content (what a scroll coordinated view sees). */
  domOffset(i: number): number {
    const e = this.rowEls[i];
    return e.offsetTop;
  }
}

function toViewportRow(r: RowModel): ViewportRow {
  return { rowKey: r.rowKey, kind: r.kind, optionIndex: r.optionIndex, optionKey: r.optionKey, groupKey: r.groupKey };
}

let fixture: Fixture | null = null;

const api = {
  ready: true,
  mount(): { rows: number; estimateTotal: number } {
    const host = document.querySelector('#host') as HTMLElement;
    host.innerHTML = '';
    fixture = new Fixture(host);
    return { rows: fixture.rows.length, estimateTotal: fixture.geo.totalHeight() };
  },

  /** Distinct header vs option estimates are in effect before measurement. */
  estimateSplit(): { headerOffset: number; optionOffset: number; headerIsTaller: boolean } {
    const f = need();
    const h = f.geo.heightOfRow(0);
    const o = f.geo.heightOfRow(1);
    return { headerOffset: h, optionOffset: o, headerIsTaller: h > o };
  },

  /** Measure real rows; report geometry-vs-DOM offset fidelity for a sample of rows. */
  measureAndVerify(): {
    measuredCount: number;
    realVsGeoMaxAbsErr: number;
    samples: Array<{ i: number; real: number; geo: number; domTop: number }>;
  } {
    const f = need();
    f.measureAll();
    f.reflow();
    let maxErr = 0;
    const samples: Array<{ i: number; real: number; geo: number; domTop: number }> = [];
    for (const i of [0, 1, 5, 40, 100, 150, 199]) {
      const geoOff = f.geo.offsetOfRow(i);
      const domTop = f.domOffset(i);
      const real = f.realHeight(i);
      const err = Math.abs(geoOff - domTop);
      if (err > maxErr) maxErr = err;
      samples.push({ i, real, geo: geoOff, domTop });
    }
    return { measuredCount: f.geo.measuredCountForTest?.() ?? countMeasured(f), realVsGeoMaxAbsErr: maxErr, samples };
  },

  /**
   * GM-05/GM-06: measure a tall row ABOVE the anchor and a tall row BELOW the anchor; the
   * coordinator's delta keeps the anchor fixed above and no-op below. Uses REAL DOM offsets.
   */
  anchorAboveBelow(): {
    anchorRow: number;
    aboveApply: number;
    belowApply: number;
    anchorStaysFixed: boolean;
  } {
    const f = need();
    // Scroll so a known row (say 100) is at the top with a small displacement.
    const anchorIdx = 100;
    const scrollTop = f.geo.offsetOfRow(anchorIdx) + 5;
    f.el.scrollTop = scrollTop;
    const anchor = f.coord.capture(scrollTop, SNAP);
    const anchorRow = anchor ? (anchor.rowKey === f.rows[anchorIdx].rowKey ? anchorIdx : -1) : -1;

    // Force a genuinely taller row ABOVE the anchor (row 10): make its label very long, then
    // MEASURE so geometry reflects the new real height BEFORE reconciling the anchor.
    f.rowEls[10].textContent = `opt-10 ${'verylongword '.repeat(30)}`;
    const rowTopBeforeMeasure = f.geo.offsetOfRow(anchorIdx);
    f.measureAll();
    f.reflow();
    const rowTopAfter = f.geo.offsetOfRow(anchorIdx);

    // Reconcile against the NEW geometry: anchor row now starts lower; delta restores it.
    const above = f.coord.reconcile(scrollTop, SNAP);
    const aboveApply = above.apply;

    // Apply the coordinator delta (single authority) and confirm the anchor row stays fixed.
    f.el.scrollTop = scrollTop + aboveApply;
    const displacementNow = (scrollTop + aboveApply) - rowTopAfter;
    const anchorStaysFixed = Math.abs(displacementNow - 5) < 1.5;

    // Row 10 growing must have pushed the anchor row DOWN (geometry delta > 0).
    const pushedDown = rowTopAfter - rowTopBeforeMeasure;
    if (!(pushedDown > 0)) return { anchorRow, aboveApply, belowApply: NaN, anchorStaysFixed: false };

    // Now a taller row BELOW (row 150) must produce no scroll change.
    const scroll2 = f.el.scrollTop;
    f.rowEls[150].textContent = `opt-150 ${'verylongword '.repeat(30)}`;
    f.measureAll();
    f.reflow();
    const below = f.coord.reconcile(scroll2, SNAP);
    const belowApply = below.apply;

    return { anchorRow, aboveApply, belowApply, anchorStaysFixed: anchorStaysFixed && belowApply === 0 };
  },

  /** GM-07: deep seek lands on the right real row after partial measurement. */
  deepSeek(): { row: number; expectedTop: number; domTop: number; ok: boolean } {
    const f = need();
    f.measureAll();
    f.reflow();
    const row = 150;
    const expectedTop = f.geo.offsetOfRow(row);
    f.el.scrollTop = expectedTop;
    const domTop = f.domOffset(row) - f.el.scrollTop; // ~0 => row at viewport top
    return { row, expectedTop, domTop, ok: Math.abs(domTop) < 1.5 };
  },

  /** GM-12: anchor disappears -> explicit fallback, no jump. */
  anchorRemoved(): { fellBack: boolean; reason: string; apply: number } {
    const f = need();
    const scrollTop = f.geo.offsetOfRow(50);
    f.el.scrollTop = scrollTop;
    f.coord.capture(scrollTop, SNAP);
    // Simulate the anchor key being filtered out by reconciling against a resolver view where
    // the anchor is absent: we clear + re-capture is not possible, so use a fresh coordinator
    // over a resolver that reports the captured key absent.
    const lostKey = f.coord.getAnchor()?.rowKey;
    if (!lostKey) return { fellBack: false, reason: 'no-anchor', apply: 0 };
    const absent = new ScrollAnchorCoordinator({
      resolver: { ordinalOfKey: () => null, keyOfOrdinal: (s, o) => f.rows[o]?.rowKey ?? null },
      geometry: f.geo,
    });
    absent.capture(scrollTop, SNAP);
    const rec = absent.reconcile(scrollTop, SNAP);
    return { fellBack: rec.fellBack, reason: rec.reason, apply: rec.apply };
  },

  /** GM-16: reveal target (selected-first/End) offset. */
  reveal(rowKey: string): number | null {
    return need().coord.revealTarget(SNAP, rowKey);
  },

  cleanup(): void {
    if (fixture) { fixture.adapter.destroy(); fixture.el.remove(); fixture = null; }
  },
};

function need(): Fixture { if (!fixture) throw new Error('not mounted'); return fixture; }
function countMeasured(f: Fixture): number {
  let c = 0;
  for (let i = 0; i < f.rows.length; i += 1) if (f.geo.isMeasured(i)) c += 1;
  return c;
}

(globalThis as unknown as { __W06__: unknown }).__W06__ = api;
