/**
 * W1-R9B — Interactive event resource ownership.
 *
 * Single explicit owner of the *lifetime* of the component's interactive event
 * listeners: the delegated/control handlers wired onto the stable control
 * elements (shadow root, container, input container, input content, input,
 * options container, clear control, arrow container).
 *
 * It owns WHICH listeners exist and WHEN they are acquired/released — nothing
 * about what they do. Every handler is supplied by the component (as descriptors
 * built from its own closures over its own state), so this module never receives
 * the component instance and cannot reach selection/engine/render/registry
 * authority. Handlers, options and targets are passed explicitly per `bind()`.
 *
 * Symmetric lifetime: `bind()` unbinds any prior set first, then registers the
 * full set; `unbind()` removes exactly the set it registered. This makes the
 * interactive listeners attach/release uniformly (previously only the arrow
 * listener was explicitly removed on disconnect), so a detached element leaves
 * no live interactive handler behind and a re-mount re-binds cleanly.
 */

/** A single interactive listener to own. */
export interface EventBinding {
  target: EventTarget;
  type: string;
  // The concrete event type varies per (target, type); the owner never invokes
  // the listener itself (it only registers it with add/removeEventListener), so
  // the handler is kept loosely typed to preserve each call site's own typing.
  listener: (event: any) => void;
  options?: AddEventListenerOptions | boolean;
}

/**
 * Acquires and releases a set of interactive event listeners under one owner.
 */
export class InteractiveEventBinding {
  private _bindings: EventBinding[] = [];

  /** Whether any interactive listeners are currently registered by this owner. */
  get isBound(): boolean {
    return this._bindings.length > 0;
  }

  /** Number of listeners currently held (for ownership diagnostics/tests). */
  get size(): number {
    return this._bindings.length;
  }

  /**
   * Register the given listeners. Any previously-bound set is released first, so
   * rebinding never accumulates duplicates on the same targets.
   */
  bind(bindings: readonly EventBinding[]): void {
    this.unbind();
    for (const binding of bindings) {
      binding.target.addEventListener(binding.type, binding.listener, binding.options);
      this._bindings.push(binding);
    }
  }

  /**
   * Release every listener this owner registered. Idempotent: a second call is a
   * no-op because the registry is cleared.
   */
  unbind(): void {
    if (this._bindings.length === 0) return;
    const bound = this._bindings;
    this._bindings = [];
    for (const binding of bound) {
      binding.target.removeEventListener(binding.type, binding.listener, binding.options);
    }
  }
}
