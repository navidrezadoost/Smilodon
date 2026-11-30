/**
 * W1-R4A — Keyboard intent normalization.
 *
 * Pure, DOM-free translation of an explicit keyboard input plus the relevant
 * component context into a single deterministic interaction decision.
 *
 * This module is NOT an interaction authority. It never mutates state, never
 * touches the DOM, never dispatches engine events and never reads
 * `KeyboardEvent`/`window`/`document`. It answers exactly two questions for a
 * given input:
 *
 *   1. Which high-level interaction operation should the component run?
 *   2. Should the browser's default action / event propagation be suppressed?
 *
 * The component (`EnhancedSelect`) remains fully responsible for *executing*
 * the decision: DOM focus, event cancellation, public events, popup animation,
 * ARIA writes, rendering, scroll scheduling, async data loading and resource
 * disposal. All semantic navigation and selection algorithms stay in the
 * existing engine and component helpers — none are duplicated here.
 *
 * The decision is a pure function of explicit scalar inputs, so it can be
 * exhaustively unit-tested and mutation-probed independently of any DOM.
 */

/**
 * The discrete, high-level operation the component should execute for a given
 * keystroke. Semantic meaning (how far to move, what a range covers, what gets
 * selected) is intentionally coarse here and resolved by the component/engine.
 */
export type KeyboardIntent =
  | { type: 'open' }
  | { type: 'move'; delta: number }
  | { type: 'boundary'; boundary: 'first' | 'last' }
  | { type: 'activate' }
  | { type: 'select-all' }
  | { type: 'close-escape' }
  | { type: 'close-tab' }
  | { type: 'type-ahead'; char: string }
  | { type: 'dismiss-tooltip' }
  | { type: 'native-space' }
  | { type: 'none' };

export interface KeyboardDecision {
  /** The operation to perform, or null when the key is to be ignored. */
  intent: KeyboardIntent | null;
  /** Call `event.preventDefault()` before/while executing the intent. */
  preventDefault: boolean;
  /** Call `event.stopPropagation()` before/while executing the intent. */
  stopPropagation: boolean;
}

export interface KeyboardModifiers {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * The explicit context the decision depends on. Every field is a plain scalar
 * or boolean captured from the component at keydown time — no DOM nodes, no
 * event objects, no component references are retained.
 */
export interface KeyboardContext {
  /** The `KeyboardEvent.key` value. */
  key: string;
  modifiers: KeyboardModifiers;
  /** Component enabled state (`config.enabled`). */
  enabled: boolean;
  /** Popup currently open (`engine.state.isOpen`). */
  isOpen: boolean;
  /** Component is searchable. */
  searchable: boolean;
  /** Selection mode. */
  selectionMode: 'single' | 'multi';
  /** Whether the event target is the searchable text input. */
  targetIsInput: boolean;
  /** Whether the selected-label tooltip is currently visible. */
  tooltipVisible: boolean;
}

const NONE: KeyboardDecision = { intent: null, preventDefault: false, stopPropagation: false };

function decide(intent: KeyboardIntent, preventDefault: boolean, stopPropagation = false): KeyboardDecision {
  return { intent, preventDefault, stopPropagation };
}

/**
 * Translate a keyboard input and its context into a deterministic decision.
 *
 * Order of evaluation matters and mirrors the established component contract:
 *   1. Tooltip dismissal pre-guard (Escape while tooltip visible) — fires even
 *      when the component is disabled.
 *   2. Disabled short-circuit (after the tooltip guard).
 *   3. Key switch.
 */
export function resolveKeyboardIntent(ctx: KeyboardContext): KeyboardDecision {
  const { key, modifiers } = ctx;

  // 1. Escape dismisses a visible tooltip first and must not close the popup.
  //    This guard runs before the enabled check (preserves baseline ordering).
  if (key === 'Escape' && ctx.tooltipVisible) {
    return decide({ type: 'dismiss-tooltip' }, true, true);
  }

  // 2. Disabled component ignores all remaining keys.
  if (!ctx.enabled) return NONE;

  switch (key) {
    case 'ArrowDown':
      return decide(ctx.isOpen ? { type: 'move', delta: 1 } : { type: 'open' }, true);
    case 'ArrowUp':
      return decide(ctx.isOpen ? { type: 'move', delta: -1 } : { type: 'open' }, true);
    case 'Home':
      // preventDefault is applied even when closed (baseline switch-arm parity).
      return decide(ctx.isOpen ? { type: 'boundary', boundary: 'first' } : { type: 'none' }, true);
    case 'End':
      return decide(ctx.isOpen ? { type: 'boundary', boundary: 'last' } : { type: 'none' }, true);
    case 'PageDown':
      return decide(ctx.isOpen ? { type: 'move', delta: 10 } : { type: 'none' }, true);
    case 'PageUp':
      return decide(ctx.isOpen ? { type: 'move', delta: -10 } : { type: 'none' }, true);
    case 'Enter':
      return decide(ctx.isOpen ? { type: 'activate' } : { type: 'open' }, true);
    case ' ':
      // Space targeted at a searchable input must preserve native insertion and
      // only shield ancestors from the composed Space keydown.
      if (ctx.searchable && ctx.targetIsInput) {
        return decide({ type: 'native-space' }, false, true);
      }
      return decide(ctx.isOpen ? { type: 'activate' } : { type: 'open' }, true);
    case 'Escape':
      return decide({ type: 'close-escape' }, true);
    case 'Tab':
      // No preventDefault: native focus traversal must proceed. Closed => no-op.
      return ctx.isOpen ? decide({ type: 'close-tab' }, false) : NONE;
    case 'a':
    case 'A':
      if (
        (modifiers.ctrlKey || modifiers.metaKey)
        && !modifiers.altKey
        && ctx.selectionMode === 'multi'
        && !ctx.searchable
      ) {
        return decide({ type: 'select-all' }, true);
      }
      return NONE;
    default:
      // Type-ahead: a single printable character with no modifiers.
      if (key.length === 1 && !modifiers.ctrlKey && !modifiers.altKey && !modifiers.metaKey) {
        return decide({ type: 'type-ahead', char: key }, false);
      }
      return NONE;
  }
}
