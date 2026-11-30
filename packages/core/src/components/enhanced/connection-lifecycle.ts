/**
 * W1-R9A — Connection lifecycle coordination.
 *
 * Single explicit owner of the component's *connection-scoped* listener wiring:
 * the `AbortController` connection signal and the document/window/input-content
 * listeners that are acquired on connect and released on disconnect.
 *
 * It coordinates, but does NOT take over, the internal resources of the
 * extracted controllers (request orchestration, render scheduling, guarded
 * virtualization, popup presentation, style mirroring, option realizers). The
 * component supplies narrow callbacks for every component-specific step of the
 * connect/disconnect sequence; this module never receives the component
 * instance and cannot reach state it does not own.
 *
 * There is exactly one connection signal authority here. Reconnecting aborts the
 * previous signal and installs a fresh one, so no listener can outlive its
 * connection and no stale callback can observe a newer connection through an old
 * signal.
 */

export interface ConnectionListenerTargets {
  document: Document;
  window: Window;
  /** The input content element that hosts the explicit scroll listener. */
  inputContent: HTMLElement;
}

export interface ConnectionLifecycleDeps {
  targets: () => ConnectionListenerTargets;
  /** Pointerdown handler installed on `document` (outside-pointer detection). */
  onDocumentPointerDown: (event: PointerEvent) => void;
  /** Selected-label tooltip measurement scheduler (resize/scroll). */
  onMeasure: () => void;
}

/**
 * Acquires and releases the connection-scoped listeners under one abort signal.
 */
export class ConnectionLifecycleCoordinator {
  private _controller: AbortController | null = null;

  constructor(private readonly deps: ConnectionLifecycleDeps) {}

  /** The active connection signal, or null while disconnected. */
  get signal(): AbortSignal | null {
    return this._controller?.signal ?? null;
  }

  /** Whether the connection listeners are currently installed. */
  get isAttached(): boolean {
    return this._controller !== null;
  }

  /**
   * Install the connection listeners. Aborts any previous connection first, so
   * listeners from an older connection can never observe (or be observed by) a
   * newer one.
   */
  attach(): void {
    this.detach();
    const controller = new AbortController();
    this._controller = controller;
    const { document, window, inputContent } = this.deps.targets();
    const { signal } = controller;

    document.addEventListener('pointerdown', this.deps.onDocumentPointerDown, { signal });
    window.addEventListener('resize', this.deps.onMeasure, { signal, passive: true });
    window.addEventListener('scroll', this.deps.onMeasure, { signal, passive: true, capture: true });
    // The input-content scroll listener is explicit (not signal-scoped) to match
    // the historical registration/removal contract.
    inputContent.addEventListener('scroll', this.deps.onMeasure, { passive: true });
  }

  /** Release the connection listeners (abort signal + explicit listener). */
  detach(): void {
    const controller = this._controller;
    this._controller = null;
    controller?.abort();
    // Remove the explicit (non-signal) listener. Guarded so a detached call with
    // no prior attach is a no-op.
    if (controller) {
      const { inputContent } = this.deps.targets();
      inputContent.removeEventListener('scroll', this.deps.onMeasure);
    }
  }
}
