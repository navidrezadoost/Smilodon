/**
 * W1-R11B — Navigation execution dispatch ownership.
 *
 * Owns the *dispatch* of a resolved keyboard intent to the component's existing
 * execution helpers. This is a thin, stateless command router: it maps each
 * `KeyboardIntent` produced by the R4A keyboard-intent resolver to a single
 * injected effect callback.
 *
 * It does NOT:
 *   - resolve keyboard intents — `resolveKeyboardIntent` (R4A) remains the sole
 *     deterministic interpretation authority; the component still calls it before
 *     invoking this executor;
 *   - own active/selected identity — the engine remains authoritative; the
 *     injected effects delegate to the component's `_moveActive` / `_setActive` /
 *     `_selectKeyboardRange` / `_selectAll` etc.;
 *   - own a focus state machine — focus effects delegate to the component;
 *   - own accessibility state — ARIA is derived/applied by the component's
 *     accessibility subsystem; the executor never writes ARIA;
 *   - schedule scrolling — `OpenSelectedScrollController` and the interaction
 *     scroll helpers own that;
 *   - mutate engine state, touch the DOM, or read `KeyboardEvent`/`window`.
 *
 * Boundary rule (B2): the executor coordinates existing intents and effects. It
 * introduces no second active-index authority, keyboard resolver, focus machine,
 * accessibility representation, or scroll scheduler.
 */

import type { KeyboardIntent } from './keyboard-intents.js';

export interface NavigationModifiers {
  shiftKey: boolean;
  toggleKey: boolean;
}

/**
 * Narrow effect interface: one callback per executable intent. Each delegates to
 * an existing component helper. Intents the component executes natively (e.g.
 * `native-space`, `dismiss-tooltip`, `none`) are handled directly by the caller
 * or are no-ops here.
 */
export interface NavigationEffects {
  /** Open the popup (existing `_handleOpen`). */
  open: () => void;
  /** Move the active option by `delta` (existing `_moveActive`). */
  move: (delta: number, modifiers: NavigationModifiers) => void;
  /** Move to the first/last selectable option (existing boundary handling). */
  boundary: (boundary: 'first' | 'last', modifiers: NavigationModifiers) => void;
  /** Activate the current active option (existing activate handling). */
  activate: (modifiers: NavigationModifiers) => void;
  /** Select all (existing `_selectAll`). */
  selectAll: () => void;
  /** Close via Escape (existing `_handleClose('escape')`). */
  closeEscape: () => void;
  /** Close via Tab (existing `_handleClose()`). */
  closeTab: () => void;
  /** Type-ahead with a single character (existing `_handleTypeAhead`). */
  typeAhead: (char: string) => void;
}

/**
 * Stateless executor. Returns true when the intent was dispatched to an effect,
 * false when the intent is intentionally inert here (the caller handles any
 * remaining work, e.g. native space or tooltip dismissal decided upstream).
 */
export class NavigationExecutor {
  constructor(private readonly effects: NavigationEffects) {}

  execute(intent: KeyboardIntent, modifiers: NavigationModifiers): boolean {
    switch (intent.type) {
      case 'open':
        this.effects.open();
        return true;
      case 'move':
        this.effects.move(intent.delta, modifiers);
        return true;
      case 'boundary':
        this.effects.boundary(intent.boundary, modifiers);
        return true;
      case 'activate':
        this.effects.activate(modifiers);
        return true;
      case 'select-all':
        this.effects.selectAll();
        return true;
      case 'close-escape':
        this.effects.closeEscape();
        return true;
      case 'close-tab':
        this.effects.closeTab();
        return true;
      case 'type-ahead':
        this.effects.typeAhead(intent.char);
        return true;
      case 'dismiss-tooltip':
      case 'native-space':
      case 'none':
      default:
        return false;
    }
  }
}
