/**
 * W1-R12C — Busy presentation ownership.
 *
 * Owns the *derived visible busy presentation state machine*: whether the busy
 * bucket is currently shown, its start timestamp, a monotonic generation, and
 * the deferred minimum-display-time hide timer. It derives visibility from the
 * logical busy state (engine authority), the `busyBucket.enabled` config, and
 * `busyBucket.minDisplayTime`, and it applies the visible effect by requesting
 * a (component-owned) render — it does not own rendering, the busy bucket DOM,
 * or any request/snapshot/selection state.
 *
 * It does NOT own:
 *   - logical busy state (`_state.isBusy`) — the engine / acknowledged request
 *     controller owns it; the owner reads an injected `isBusy()` predicate;
 *   - the busy-bucket DOM element or content observer — render-owned by the
 *     component; the owner only signals via `onShow`/`onHide` effects and a
 *     `requestRender` callback;
 *   - render scheduling (`RenderScheduler`) or the option render plan;
 *   - lifecycle timer bookkeeping — it injects `scheduleTimeout`/`clearTimeout`
 *     operating on the component's existing lifecycle-timer set;
 *   - request / snapshot / selected-loading authority.
 *
 * The `visible`/`startedAt`/`generation`/`hideTimer` fields replace the
 * component's historical `_busyPresentation*` fields one-for-one; the hide
 * callback reproduces the former inline reset (render reset + re-render),
 * routed through the injected `onHideCompleted` effect.
 */

export interface BusyPresentationEffects {
  /** Whether a data request is logically in flight (engine/R6 authority). */
  isBusy: () => boolean;
  /** Whether the busy bucket is enabled (config). */
  isEnabled: () => boolean;
  /** Configured minimum visible display time in ms (>= 0). */
  minimumDisplayTime: () => number;
  /** Monotonic clock (Date.now by default). */
  now: () => number;
  /** Register a lifecycle timeout (component-owned set). Returns a timer id. */
  scheduleTimeout: (callback: () => void, delay: number) => number;
  /** Clear a lifecycle timeout (component-owned set). */
  clearTimeout: (id: number) => void;
  /** Request a component render (does not confer render authority). */
  requestRender: () => void;
  /**
   * Invoked after the minimum-display hide completes, before `requestRender`,
   * so the component can drop its render-owned buckets/observers.
   */
  onHideCompleted: () => void;
  /** Invoked by `cancel` so the component can drop its render-owned bucket DOM. */
  onCancel: () => void;
}

export class BusyPresentationOwner {
  private _visible = false;
  private _startedAt: number | null = null;
  private _generation = 0;
  private _hideTimer: number | null = null;

  constructor(private readonly effects: BusyPresentationEffects) {}

  /** Whether the busy bucket should currently be visible (render read). */
  get visible(): boolean {
    return this._visible;
  }

  /** Start/refresh the visible busy presentation (shows immediately). */
  begin(): void {
    this._generation += 1;
    this.clearHideTimer();
    this._visible = this.effects.isEnabled();
    this._startedAt = this.effects.now();
  }

  /** Reconcile the visible presentation with the current logical busy state. */
  sync(): void {
    if (!this.effects.isEnabled()) {
      this.cancel();
      return;
    }

    if (this.effects.isBusy()) {
      if (!this._visible || this._hideTimer !== null) {
        this.begin();
      }
      return;
    }

    if (!this._visible || this._hideTimer !== null) return;

    const configured = Number(this.effects.minimumDisplayTime());
    const minimum = Number.isFinite(configured) ? Math.max(0, configured) : 0;
    if (this._startedAt === null) this._startedAt = this.effects.now();
    const shownAt = this._startedAt;
    const remaining = minimum - Math.max(0, this.effects.now() - shownAt);
    if (remaining <= 0) {
      this._generation += 1;
      this._visible = false;
      this._startedAt = null;
      return;
    }

    const generation = this._generation;
    this._hideTimer = this.effects.scheduleTimeout(() => {
      if (generation !== this._generation || this.effects.isBusy()) return;
      this._hideTimer = null;
      this._visible = false;
      this._startedAt = null;
      this.effects.onHideCompleted();
      this.effects.requestRender();
    }, remaining);
  }

  /** Cancel the presentation and drop the hide timer (e.g. on disable/disconnect). */
  cancel(): void {
    this._generation += 1;
    this.clearHideTimer();
    this._visible = false;
    this._startedAt = null;
    this.effects.onCancel();
  }

  private clearHideTimer(): void {
    if (this._hideTimer === null) return;
    this.effects.clearTimeout(this._hideTimer);
    this._hideTimer = null;
  }
}
