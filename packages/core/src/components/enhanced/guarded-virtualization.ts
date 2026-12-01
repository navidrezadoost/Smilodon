import { Virtualizer, type VirtualizerScrollResult } from '../../utils/virtualizer.js';
import type { SelectKey } from '../../engine/contracts';

/**
 * W1-R5C — Guarded virtualization lifecycle owner.
 *
 * One explicit owner for the private, opt-in "guarded" virtualized window path:
 *  - the `Virtualizer` instance and current window ({startIndex,endIndex});
 *  - the scroll listener on the options container;
 *  - the ResizeObserver used for per-option measurement;
 *  - measurement generations and invalidation;
 *  - the scheduled window-update animation frame;
 *  - top/bottom spacer geometry;
 *  - teardown/disposal of every retained resource.
 *
 * This is NOT a rendering engine and NOT a replacement virtualizer: it reuses the
 * existing `Virtualizer` and holds only lifecycle/bookkeeping state. Selection and
 * active identity stay authoritative in the component's headless engine; this
 * controller never owns identity. Guarded mode remains private and disabled by
 * default (the component activates it only through a private seam).
 *
 * The component keeps the render-pipeline coupling (rewriting `_renderPlan`,
 * scroll capture/restore around the DOM rebuild, spacer *append* into the
 * freshly-cleared container) and delegates the lifecycle/measurement/geometry
 * decisions here.
 */

export interface GuardedVirtualWindow {
  startIndex: number;
  endIndex: number;
}

export interface GuardedWindowUpdate {
  window: { startIndex: number; endIndex: number; windowSize: number };
  scrollTop: number;
  viewportHeight: number;
}

interface OptionMeasurement {
  key: SelectKey;
  index: number;
  generation: number;
}

export interface GuardedVirtualizationDeps {
  /** The scrolling options container that hosts rows and spacers. */
  getOptionsContainer: () => HTMLElement;
  /** Filtered keys for the current render plan, in presentation order. */
  getFilteredKeys: () => readonly SelectKey[];
  /** Current filtered index for a stable key (undefined when not present). */
  getFilteredIndex: (key: SelectKey) => number | undefined;
  /** Source index -> stable key lookup (registry). */
  getIndexToKey: () => ReadonlyMap<number, SelectKey>;
  /** Configured estimated item height (0 / invalid falls back to measurement). */
  getEstimatedItemHeight: () => number | undefined;
  /** Schedule a lifecycle-safe animation frame; returns a cancellable id. */
  requestFrame: (callback: () => void) => number;
  /** Cancel a frame obtained from requestFrame. */
  cancelFrame: (id: number) => void;
  /** Invoked (not owned) when the render plan should be re-rendered. */
  onRequestRender: () => void;
  /** Invoked when the options container fires a guarded scroll event. */
  onGuardedScroll: () => void;
}

export class GuardedVirtualizationController {
  private window: GuardedVirtualWindow | null = null;
  private virtualizer: Virtualizer | null = null;
  private requested = false;
  private virtualizerKeys: SelectKey[] = [];
  private measurementQueryValue: string | null = null;
  private optionResizeObserver: ResizeObserver | null = null;
  private observedOptions = new Set<HTMLElement>();
  private observerSeenOptions = new WeakSet<HTMLElement>();
  private optionMeasurements = new WeakMap<HTMLElement, OptionMeasurement>();
  private measurementGeneration = 0;
  private scrollTop = 0;
  private viewportHeight = 0;
  private overscan = 0;
  private windowRafId: number | null = null;
  private scrollListenerAttached = false;
  private readonly onGuardedVirtualScroll = (): void => this.deps.onGuardedScroll();

  constructor(private readonly deps: GuardedVirtualizationDeps) {}

  // --- state readers (used by the render-pipeline coupling in the component) ---
  get currentWindow(): GuardedVirtualWindow | null {
    return this.window;
  }
  get isActive(): boolean {
    return this.requested;
  }
  get hasVirtualizer(): boolean {
    return this.virtualizer !== null;
  }
  /** Live instance for read-only geometry reads (computeWindow/cumulativeOffset). */
  get virtualizerInstance(): Virtualizer | null {
    return this.virtualizer;
  }
  /** Current overscan (read by the render pipeline when applying updates). */
  get currentOverscan(): number {
    return this.overscan;
  }
  get virtualScrollTop(): number {
    return this.scrollTop;
  }
  get virtualViewportHeight(): number {
    return this.viewportHeight;
  }
  get measurementQuery(): string | null {
    return this.measurementQueryValue;
  }

  // --- read accessors for the component's private lifecycle test contract ---
  get currentWindowRafId(): number | null {
    return this.windowRafId;
  }
  get currentOptionResizeObserver(): ResizeObserver | null {
    return this.optionResizeObserver;
  }
  get isScrollListenerAttached(): boolean {
    return this.scrollListenerAttached;
  }
  /** Test seam: replace the virtualizer instance (used by stubbing tests). */
  setVirtualizerForTest(value: Virtualizer | null): void {
    this.virtualizer = value;
  }


  /** Records the logical scroll position captured at the start of a render. */
  captureScrollTop(value: number): void {
    if (this.virtualizer) this.scrollTop = value;
  }

  /** Records the current physical scroll position without a virtualizer guard. */
  setScrollTop(value: number): void {
    this.scrollTop = value;
  }

  setMeasurementQuery(query: string): void {
    this.measurementQueryValue = query;
  }

  /** Clears the window (e.g. when no scroll update applies on the fresh plan). */
  clearWindow(): void {
    this.window = null;
  }

  // --- geometry / measurement (microstate-only) ---
  resolveEstimatedItemHeight(): number {
    const configuredHeight = this.deps.getEstimatedItemHeight();
    if (typeof configuredHeight === 'number' && Number.isFinite(configuredHeight) && configuredHeight > 0) {
      return configuredHeight;
    }

    const container = this.deps.getOptionsContainer();
    const renderedOption = container.querySelector<HTMLElement>('[part="option"]');
    const measuredHeight = renderedOption?.getBoundingClientRect().height || renderedOption?.offsetHeight;
    if (typeof measuredHeight === 'number' && Number.isFinite(measuredHeight) && measuredHeight > 0) {
      return measuredHeight;
    }

    return 48;
  }

  resolveViewportHeight(): number {
    const container = this.deps.getOptionsContainer();
    const candidates = [container.clientHeight, container.getBoundingClientRect().height];
    return candidates.find((height) => Number.isFinite(height) && height > 0) ?? 0;
  }

  setViewportHeight(height: number): void {
    this.viewportHeight = height;
  }

  clampScrollPosition(itemCount: number, viewportHeight: number): number {
    if (!this.virtualizer) return 0;

    const totalHeight = this.virtualizer.cumulativeOffset(itemCount);
    const maxScrollTop = Math.max(0, totalHeight - viewportHeight);
    const scrollTop = Math.min(Math.max(0, this.scrollTop), maxScrollTop);
    this.scrollTop = scrollTop;
    const container = this.deps.getOptionsContainer();
    if (container.scrollTop !== scrollTop) {
      container.scrollTop = scrollTop;
    }
    return scrollTop;
  }

  createSpacer(position: 'top' | 'bottom', height: number): HTMLElement {
    const spacer = document.createElement('div');
    spacer.setAttribute('data-virtual-spacer', position);
    spacer.setAttribute('aria-hidden', 'true');
    spacer.setAttribute('role', 'presentation');
    spacer.style.height = `${Number.isFinite(height) ? Math.max(0, height) : 0}px`;
    spacer.style.minHeight = '0';
    spacer.style.flex = '0 0 auto';
    spacer.style.pointerEvents = 'none';
    return spacer;
  }

  appendTopSpacer(): void {
    const virtualizer = this.virtualizer;
    const window = this.window;
    if (!virtualizer || !window) return;
    this.deps.getOptionsContainer().appendChild(
      this.createSpacer('top', virtualizer.cumulativeOffset(window.startIndex)),
    );
  }

  appendBottomSpacer(): void {
    const virtualizer = this.virtualizer;
    const window = this.window;
    if (!virtualizer || !window) return;
    const totalHeight = virtualizer.cumulativeOffset(this.deps.getFilteredKeys().length);
    const endOffset = virtualizer.cumulativeOffset(window.endIndex);
    this.deps.getOptionsContainer().appendChild(
      this.createSpacer('bottom', Math.max(0, totalHeight - endOffset)),
    );
  }

  resolveOverscan(): number {
    return 2;
  }

  // --- window application / scheduling ---
  applyWindowUpdate(update: GuardedWindowUpdate, overscan = 0): boolean {
    if (!this.virtualizer) return false;

    this.scrollTop = update.scrollTop;
    this.viewportHeight = update.viewportHeight;
    const itemCount = this.deps.getFilteredKeys().length;
    const nextWindow = {
      startIndex: Math.max(0, update.window.startIndex - overscan),
      endIndex: Math.min(itemCount, update.window.endIndex + 1 + overscan),
    };
    const changed = this.window?.startIndex !== nextWindow.startIndex
      || this.window?.endIndex !== nextWindow.endIndex;
    this.window = nextWindow;
    return changed;
  }

  scheduleWindowUpdate(): void {
    if (!this.virtualizer || this.windowRafId !== null) return;

    this.windowRafId = this.deps.requestFrame(() => {
      this.windowRafId = null;
      const virtualizer = this.virtualizer;
      if (!virtualizer) return;

      const container = this.deps.getOptionsContainer();
      const update = virtualizer.updateWindow(container.scrollTop, this.resolveViewportHeight());
      this.overscan = this.resolveOverscan();
      if (update && this.applyWindowUpdate(update, this.overscan)) {
        this.deps.onRequestRender();
      }
    });
  }

  cancelWindowUpdate(): void {
    if (this.windowRafId === null) return;
    this.deps.cancelFrame(this.windowRafId);
    this.windowRafId = null;
  }

  applyScrollResult(result: VirtualizerScrollResult | null): boolean {
    if (!result || !this.virtualizer) return false;

    this.scrollTop = result.scrollTop;
    this.deps.getOptionsContainer().scrollTop = result.scrollTop;
    const update = this.virtualizer.updateWindow(this.scrollTop, this.viewportHeight);
    if (!update) return false;

    this.window = { startIndex: update.window.startIndex, endIndex: update.window.endIndex + 1 };
    this.overscan = 0;
    return true;
  }

  // --- virtualizer instance / activation ---
  ensureVirtualizer(): Virtualizer {
    const filteredKeys = this.deps.getFilteredKeys();
    const keysChanged = this.virtualizer !== null && (
      filteredKeys.length !== this.virtualizerKeys.length
      || filteredKeys.some((key, index) => !Object.is(key, this.virtualizerKeys[index]))
    );
    if (keysChanged) this.destroy(true);

    if (!this.virtualizer) {
      // The controller only calculates ranges and scroll intents. Give it a
      // detached container so its internal styling never touches rendered UI.
      this.virtualizer = new Virtualizer(
        document.createElement('div'),
        filteredKeys.length,
        (index) => this.deps.getFilteredKeys()[index],
        {
          estimatedItemHeight: this.resolveEstimatedItemHeight(),
          buffer: 0,
          measurementThreshold: 0,
        },
      );
      const container = this.deps.getOptionsContainer();
      this.scrollTop = container.scrollTop;
      this.viewportHeight = this.resolveViewportHeight();
      container.addEventListener('scroll', this.onGuardedVirtualScroll, { passive: true });
      this.scrollListenerAttached = true;
    }

    this.virtualizerKeys = [...filteredKeys];
    return this.virtualizer;
  }

  /** Private activation seam: sets requested + ensures instance + initial window. */
  updateWindow(scrollTop: number, viewportHeight: number): boolean {
    this.requested = true;
    const virtualizer = this.ensureVirtualizer();
    this.scrollTop = scrollTop;
    this.viewportHeight = viewportHeight;
    const update = virtualizer.updateWindow(scrollTop, viewportHeight);
    if (!update) return false;

    this.overscan = 0;
    this.applyWindowUpdate(update, this.overscan);
    this.deps.getOptionsContainer().scrollTop = update.scrollTop;
    return true;
  }

  destroy(preserveRequestedMode = false): void {
    this.cancelWindowUpdate();
    this.measurementGeneration += 1;
    if (this.scrollListenerAttached) {
      this.deps.getOptionsContainer().removeEventListener('scroll', this.onGuardedVirtualScroll);
      this.scrollListenerAttached = false;
    }
    this.virtualizer?.destroy();
    this.virtualizer = null;
    this.teardownOptionResizeObserver();
    if (!preserveRequestedMode) this.requested = false;
    this.virtualizerKeys = [];
    this.window = null;
    this.scrollTop = 0;
    this.viewportHeight = 0;
    this.overscan = 0;
  }

  invalidateMeasurements(): void {
    if (this.virtualizer) this.destroy(true);
  }

  // --- option ResizeObserver lifecycle ---
  private createOptionResizeObserver(generation: number): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.optionResizeObserver = new ResizeObserver((entries) => {
      if (
        generation !== this.measurementGeneration
        || !this.virtualizer
        || !this.requested
        || !this.isConnected()
      ) return;

      const virtualizer = this.virtualizer;
      const container = this.deps.getOptionsContainer();
      const scrollTop = container.scrollTop;
      const viewportHeight = this.resolveViewportHeight();
      const anchor = this.captureScrollAnchor(virtualizer, scrollTop, viewportHeight);
      let changed = false;

      for (const entry of entries) {
        const option = entry.target;
        if (!(option instanceof HTMLElement) || !this.observedOptions.has(option)) continue;
        if (!option.isConnected || !container.contains(option)) continue;
        const meta = this.optionMeasurements.get(option);
        if (!meta || meta.generation !== generation) continue;
        const dataIndex = Number(option.getAttribute('data-index'));
        if (!Number.isInteger(dataIndex) || !Object.is(this.deps.getIndexToKey().get(dataIndex), meta.key)) continue;
        const currentIndex = this.deps.getFilteredIndex(meta.key);
        if (currentIndex === undefined || currentIndex !== meta.index) continue;

        const reportedHeight = entry.borderBoxSize?.[0]?.blockSize;
        const height = typeof reportedHeight === 'number' ? reportedHeight : entry.contentRect.height;
        if (!Number.isFinite(height) || height <= 0) continue;
        changed = virtualizer.measureItem(meta.index, height) || changed;
      }

      if (!changed) return;
      if (anchor) {
        const currentAnchorIndex = this.deps.getFilteredIndex(anchor.key);
        if (currentAnchorIndex !== undefined) {
          const anchoredScrollTop = Math.max(0, virtualizer.cumulativeOffset(currentAnchorIndex) + anchor.offset);
          this.scrollTop = anchoredScrollTop;
          container.scrollTop = anchoredScrollTop;
        }
      }
      const update = virtualizer.updateWindow(container.scrollTop, viewportHeight);
      if (update) this.applyWindowUpdate(update, this.overscan);
      this.deps.onRequestRender();
    });
  }

  private captureScrollAnchor(
    virtualizer: Virtualizer,
    scrollTop: number,
    viewportHeight: number,
  ): { key: SelectKey; offset: number } | null {
    const container = this.deps.getOptionsContainer();
    const viewportTop = container.getBoundingClientRect().top + container.clientTop;
    const viewportBottom = viewportTop + viewportHeight;
    const visible = Array.from(this.observedOptions)
      .map((option) => ({ option, rect: option.getBoundingClientRect() }))
      .filter(({ rect }) => rect.height > 0 && rect.bottom > viewportTop && rect.top < viewportBottom)
      .sort((left, right) => left.rect.top - right.rect.top)[0];
    const visibleMeta = visible ? this.optionMeasurements.get(visible.option) : undefined;
    if (visibleMeta && visibleMeta.generation === this.measurementGeneration) {
      return {
        key: visibleMeta.key,
        offset: scrollTop - virtualizer.cumulativeOffset(visibleMeta.index),
      };
    }

    const filteredKeys = this.deps.getFilteredKeys();
    if (filteredKeys.length === 0) return null;
    const index = virtualizer.computeWindow(scrollTop, 0).startIndex;
    const key = filteredKeys[index];
    return key === undefined ? null : {
      key,
      offset: scrollTop - virtualizer.cumulativeOffset(index),
    };
  }

  syncOptionResizeTargets(): void {
    const virtualizer = this.virtualizer;
    if (!virtualizer || !this.requested || !this.isConnected()) return;

    const filteredKeys = this.deps.getFilteredKeys();
    const candidates: Array<{ option: HTMLElement; key: SelectKey; index: number }> = [];
    for (const child of Array.from(this.deps.getOptionsContainer().children)) {
      if (!(child instanceof HTMLElement) || !child.hasAttribute('data-index')) continue;
      const dataIndex = Number(child.getAttribute('data-index'));
      if (!Number.isInteger(dataIndex)) continue;
      const key = this.deps.getIndexToKey().get(dataIndex);
      const index = key === undefined ? undefined : this.deps.getFilteredIndex(key);
      if (key === undefined || index === undefined) continue;
      candidates.push({ option: child, key, index });
    }
    void filteredKeys;

    const reusedTarget = candidates.some(({ option }) => this.observerSeenOptions.has(option));
    if (reusedTarget && this.optionResizeObserver) {
      this.measurementGeneration += 1;
      this.teardownOptionResizeObserver();
    }
    if (!this.optionResizeObserver) {
      this.createOptionResizeObserver(this.measurementGeneration);
    }
    const observer = this.optionResizeObserver;
    if (!observer) return;

    const current = new Set<HTMLElement>();
    for (const { option, key, index } of candidates) {
      current.add(option);
      this.optionMeasurements.set(option, {
        key,
        index,
        generation: this.measurementGeneration,
      });
      if (!this.observedOptions.has(option)) {
        observer.observe(option);
        this.observerSeenOptions.add(option);
      }
    }

    for (const previous of this.observedOptions) {
      if (!current.has(previous)) observer.unobserve(previous);
    }
    this.observedOptions = current;
  }

  teardownOptionResizeObserver(): void {
    for (const option of this.observedOptions) {
      this.optionResizeObserver?.unobserve(option);
    }
    this.observedOptions.clear();
    this.observerSeenOptions = new WeakSet();
    this.optionResizeObserver?.disconnect();
    this.optionResizeObserver = null;
    this.optionMeasurements = new WeakMap();
  }

  unobserveOptionResizeTargets(): void {
    for (const option of this.observedOptions) {
      this.optionResizeObserver?.unobserve(option);
    }
    this.observedOptions.clear();
  }

  /**
   * Materializes a distant key by scrolling the virtualizer to it. Returns true
   * when the render plan should be re-rendered so the key has a DOM target.
   */
  materializeKey(key: SelectKey): boolean {
    if (!this.virtualizer) return false;
    if (this.deps.getFilteredIndex(key) === undefined) return false;

    this.ensureVirtualizer();
    const result = this.virtualizer.scrollToKey(key, (candidate) => this.deps.getFilteredIndex(candidate));
    if (!this.applyScrollResult(result)) return false;
    this.deps.onRequestRender();
    return true;
  }

  private isConnected(): boolean {
    return this.deps.getOptionsContainer().isConnected;
  }
}
