/**
 * P04-S3 (W05) — Real DOM `ResizeObserver` measurement adapter.
 *
 * Bridges the BROWSER DOM boundary (true row heights) into the core measurement contract
 * ({@link GeometryController.reportMeasurements}). Per ADR-011 the browser is the only
 * producer of true heights; this adapter is that producer. It:
 *
 *  - observes ONLY the currently mounted row elements (never the whole logical list);
 *  - disconnects observers when a row element is unobserved/recycled or the adapter is
 *    destroyed (no observer leaks across remounts);
 *  - COALESCES observations into bounded batches emitted at most once per animation frame;
 *  - never triggers synchronous layout reads in a write loop — heights come from the
 *    `ResizeObserver` entry's `contentRect`/`borderBoxSize` (already measured by the browser);
 *  - tags every batch with the snapshot id + layout generation the adapter was configured
 *    for, so a batch that spans an invalidation is rejected by the controller (staleness);
 *  - is SSR-safe: importing it never touches `window`/`document` at module load, and
 *    constructing it in a non-DOM environment yields an inert adapter.
 *
 * The adapter does NOT move the scroll position. Scroll correction is the coordinator's job
 * (W04); the adapter only supplies fresh geometry. The render/DOM layer wires the coordinator's
 * frame-bounded apply, keeping scroll-position authority singular (ADR-011 §2.2) and avoiding
 * a fight with native scroll anchoring.
 *
 * The adapter is dependency-free (no `@smilodon/data-hub`, no `idb`) — safe to bundle in the
 * opt-in `@smilodon/core/sparse` entry.
 */
import type { QuerySnapshotId } from './viewport-data-source.js';
import type { GeometryController } from './measurement.js';

/** Minimal subset of the DOM `ResizeObserver` we depend on (injectable for tests/SSR). */
export interface ResizeObserverLike {
  observe(target: Element): void;
  unobserve(target: Element): void;
  disconnect(): void;
}
export type ResizeObserverCtor = new (callback: ResizeObserverCallback) => ResizeObserverLike;

/** Minimal `Element` surface the adapter reads (injectable). */
export interface MeasurableElement {
  readonly __rowKey?: string;
}

/** An observed element plus the stable row key it represents. */
export interface RowHandle {
  /** The mounted DOM element for a row. */
  readonly element: Element;
  /** Stable row identity for the element (optionKey / group-header key). */
  readonly rowKey: string;
}

export interface ResizeObserverMeasurementAdapterOptions {
  /** The geometry controller to which batched measurements are reported. */
  readonly geometry: GeometryController;
  /** Snapshot the adapter is measuring for (batches are stamped with this). */
  readonly snapshotId: QuerySnapshotId;
  /** Revision the snapshot is pinned to (stamped on batches; not mutated). */
  readonly revision: number;
  /** Injected `ResizeObserver` constructor (defaults to `globalThis.ResizeObserver`). */
  readonly ResizeObserver?: ResizeObserverCtor | null;
  /** Scheduler used to coalesce a frame (defaults to `requestAnimationFrame`, else setTimeout). */
  readonly schedule?: (cb: () => void) => void;
  /**
   * Read a row element's measured height in px. Defaults to the ResizeObserver content height
   * captured on the entry; when an explicit reader is given it wins (useful for tests and for
   * sub-pixel border-box reads).
   */
  readonly readHeight?: (element: Element) => number;
  /** Ignore heights below this (px) to avoid 0-height rows while hidden. Default 0.5. */
  readonly minHeightPx?: number;
}

/**
 * A DOM measurement producer. Call {@link updateRows} whenever the mounted window changes to
 * reconcile the observed set; observations flow to the controller through coalesced batches.
 */
export class ResizeObserverMeasurementAdapter {
  private readonly geometry: GeometryController;
  private readonly snapshotId: QuerySnapshotId;
  private readonly revision: number;
  private readonly ro: ResizeObserverLike | null;
  private readonly schedule: (cb: () => void) => void;
  private readonly readHeight?: (element: Element) => number;
  private readonly minHeightPx: number;

  /** element -> stable row key for all currently observed elements. */
  private readonly elementKey = new WeakMap<Element, string>();
  /** rowKey -> element (for unobserve on recycle). */
  private readonly keyElement = new Map<string, Element>();
  /** Pending coalesced heights (rowKey -> px) gathered since the last flush. */
  private pending = new Map<string, number>();
  /** Layout generation the pending observations were gathered under (stamped on flush). */
  private pendingGeneration = 0;
  /** Heights already reported for the current layout generation (skip no-op re-reports). */
  private readonly reported = new Map<string, number>();
  private flushScheduled = false;
  private disposed = false;

  constructor(options: ResizeObserverMeasurementAdapterOptions) {
    this.geometry = options.geometry;
    this.snapshotId = options.snapshotId;
    this.revision = options.revision;
    this.minHeightPx = options.minHeightPx ?? 0.5;
    this.readHeight = options.readHeight ?? undefined;
    this.schedule = options.schedule ?? defaultSchedule();
    this.pendingGeneration = this.geometry.layoutGeneration;
    const Ctor = options.ResizeObserver !== undefined
      ? options.ResizeObserver
      : (globalThis as { ResizeObserver?: ResizeObserverCtor }).ResizeObserver ?? null;
    this.ro = Ctor ? new Ctor((entries) => this.onResize(entries)) : null;
  }

  /** True when a real ResizeObserver is attached (false in SSR / when no ctor is available). */
  get isActive(): boolean { return this.ro !== null && !this.disposed; }

  /**
   * Reconcile the observed set to exactly `handles`: observe new rows, unobserve recycled ones.
   * Safe to call on every render with the full visible window.
   */
  updateRows(handles: readonly RowHandle[]): void {
    if (this.disposed || !this.ro) return;
    const next = new Set<string>();
    for (const h of handles) {
      next.add(h.rowKey);
      if (this.keyElement.get(h.rowKey) !== h.element) {
        // New mapping for this key (first mount, or element recycled/replaced).
        const prev = this.keyElement.get(h.rowKey);
        if (prev && prev !== h.element) { try { this.ro.unobserve(prev); } catch { /* ignore */ } this.elementKey.delete(prev); }
        this.elementKey.set(h.element, h.rowKey);
        this.keyElement.set(h.rowKey, h.element);
        try { this.ro.observe(h.element); } catch { /* non-observable element */ }
        // Prime the flush so an initial measurement is emitted even without a resize event.
        this.setPending(h.rowKey, this.measureElement(h.element));
        this.scheduleFlush();
      }
    }
    // Unobserve rows that are no longer mounted (recycled) — prevents observer leaks.
    for (const [key, el] of this.keyElement) {
      if (!next.has(key)) {
        try { this.ro.unobserve(el); } catch { /* ignore */ }
        this.elementKey.delete(el);
        this.keyElement.delete(key);
        this.pending.delete(key);
        this.reported.delete(key);
      }
    }
  }

  /** Force-flush any pending measurements now (normally the frame does this). */
  flush(): void {
    if (this.disposed) return;
    this.flushScheduled = false;
    if (this.pending.size === 0) return;
    const batch = new Map(this.pending);
    const batchGeneration = this.pendingGeneration;
    this.pending = new Map();
    // If the controller's layout generation moved past the one the observations were gathered
    // under (invalidation landed mid-flight), the batch is stale and the controller rejects it.
    const measurements: Array<{ rowKey: string; heightPx: number }> = [];
    for (const [rowKey, heightPx] of batch) {
      if (Number.isFinite(heightPx) && heightPx >= this.minHeightPx) measurements.push({ rowKey, heightPx });
    }
    if (measurements.length === 0) return;
    this.geometry.reportMeasurements({
      snapshotId: this.snapshotId,
      layoutGeneration: batchGeneration,
      revision: this.revision,
      measurements,
    });
    // Only remember as "reported" when the batch was actually accepted for the live generation.
    if (batchGeneration === this.geometry.layoutGeneration) {
      for (const m of measurements) this.reported.set(m.rowKey, m.heightPx);
    }
  }

  /** Add a pending observation, recording the generation under which it was gathered. */
  private setPending(rowKey: string, heightPx: number): void {
    if (this.pending.size === 0) this.pendingGeneration = this.geometry.layoutGeneration;
    this.pending.set(rowKey, heightPx);
  }

  /** Disconnect all observers and drop pending state. Idempotent. */
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    try { this.ro?.disconnect(); } catch { /* ignore */ }
    this.keyElement.clear();
    this.pending.clear();
    this.reported.clear();
  }

  private onResize(entries: readonly ResizeObserverEntry[]): void {
    if (this.disposed) return;
    for (const entry of entries) {
      const el = entry.target;
      const rowKey = this.elementKey.get(el);
      if (rowKey === undefined) continue;
      const height = this.readHeight ? this.readHeight(el) : contentHeight(entry);
      // Skip no-op re-reports (same height already reported) to bound callback volume.
      if (this.reported.get(rowKey) === height) continue;
      this.setPending(rowKey, height);
    }
    if (this.pending.size > 0) this.scheduleFlush();
  }

  private measureElement(el: Element): number {
    if (this.readHeight) return this.readHeight(el);
    // Prime uses the element's own box; the ResizeObserver will refine on first frame.
    const rect = (el as unknown as { getBoundingClientRect?: () => { height: number } }).getBoundingClientRect;
    return typeof rect === 'function' ? rect.call(el).height : Number.NaN;
  }

  private scheduleFlush(): void {
    if (this.flushScheduled || this.disposed) return;
    this.flushScheduled = true;
    this.schedule(() => this.flush());
  }
}

/** Read the content height from a ResizeObserver entry (border-box when available). */
function contentHeight(entry: ResizeObserverEntry): number {
  const box = (entry as { borderBoxSize?: ReadonlyArray<{ blockSize: number }> }).borderBoxSize;
  if (box && box.length > 0 && Number.isFinite(box[0].blockSize)) return box[0].blockSize;
  return entry.contentRect?.height ?? Number.NaN;
}

/** SSR-safe scheduler: rAF when available, else a macrotask. */
function defaultSchedule(): (cb: () => void) => void {
  const g = globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number };
  if (typeof g.requestAnimationFrame === 'function') return (cb) => { g.requestAnimationFrame!(() => cb()); };
  if (typeof setTimeout === 'function') return (cb) => { setTimeout(cb, 0); };
  return (cb) => { cb(); };
}
