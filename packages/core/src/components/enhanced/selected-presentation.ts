/**
 * W1-R10B — Selected-value (chip) presentation ownership.
 *
 * Narrow presentation boundary that owns the *DOM realization* of the
 * multi-select chip/badge presentation and the *presentation-specific resource
 * lifetime* of chip exit animations. It is a presenter, not a selection
 * authority: it never owns selected identity/records or a selection state
 * machine. The component supplies the already-projected entries (derived from
 * the engine + `SelectedRecordCache` via R3/R6C) and every cross-cutting effect
 * (label lookup, class maps, remove handling, icon rendering) as explicit
 * callbacks.
 *
 * Two pure planning helpers are also exported so the deterministic decisions
 * (what to mount/exit/reorder; whether the placeholder is visible) can be
 * reasoned about and tested without any DOM:
 *
 *   - `planChipRender(currentKeys, desiredKeys)`
 *   - `deriveMultiSelectPlaceholder(input)`
 *
 * The presenter owns exactly the per-chip DOM elements and the exit
 * timers/animations. It does NOT own:
 *   - the selected-value scroll generation (`_latestChipScroll*`) — the
 *     component owns it (interaction/scroll execution),
 *   - focus restoration/movement between chips and the input (interaction
 *     execution — stays in the component, invoked via `beforeBeginExit`),
 *   - the placeholder input element itself (structure owner R10A).
 *
 * W1-R12A: this presenter ALSO owns the selected-label tooltip state machine
 * (trigger tracking, show/hide/dismiss, deferred hide, resize observation,
 * measurement scheduling, and aria-describedby sync). The component supplies
 * the DOM refs and pure resolvers/measurement via `ChipPresenterEffects`; the
 * former R10B deferral ("selected-label tooltip owner behaviour") is resolved.
 */

import type { SelectKey } from '../../engine/contracts.js';

/** Entries are the already-projected selection, in display order. */
export interface ChipEntry {
  key: SelectKey;
  index: number;
  item: unknown;
}

export interface ChipRenderPlan {
  /** Keys present in the desired order that are not yet mounted. */
  toMount: SelectKey[];
  /** Currently-mounted keys absent from the desired set (must begin exit). */
  toExit: SelectKey[];
  /** Desired key order (mounted-or-to-mount). */
  orderedKeys: SelectKey[];
  /** True when the current mounted order differs from the desired order. */
  orderChanged: boolean;
}

/**
 * Deterministic chip render plan. Pure: depends only on the currently-mounted
 * key order and the desired (projected) key order.
 */
export function planChipRender(
  currentKeys: readonly SelectKey[],
  desiredKeys: readonly SelectKey[],
): ChipRenderPlan {
  const current = new Set(currentKeys);
  const desired = new Set(desiredKeys);
  const toMount = desiredKeys.filter((key) => !current.has(key));
  const toExit = currentKeys.filter((key) => !desired.has(key));
  const orderChanged =
    currentKeys.length !== desiredKeys.length ||
    desiredKeys.some((key, i) => currentKeys[i] !== key);
  return { toMount, toExit, orderedKeys: [...desiredKeys], orderChanged };
}

export interface PlaceholderInput {
  mode: 'single' | 'multi';
  hasLogicalSelection: boolean;
  hasMountedChip: boolean;
  placeholder: string | undefined;
  multiMode: 'wrap' | 'horizontal';
}

export interface PlaceholderDecision {
  isEmpty: boolean;
  placeholder: string;
  resetHorizontalScroll: boolean;
}

export const DEFAULT_PLACEHOLDER = 'Select an option...';

/**
 * Deterministic multi-select placeholder visibility decision. Pure.
 */
export function deriveMultiSelectPlaceholder(input: PlaceholderInput): PlaceholderDecision {
  const isEmpty = !input.hasLogicalSelection && !input.hasMountedChip;
  return {
    isEmpty,
    placeholder: isEmpty ? (input.placeholder || DEFAULT_PLACEHOLDER) : '',
    resetHorizontalScroll: isEmpty && input.multiMode === 'horizontal',
  };
}

// ---- W1-R19C.6: keyframe materialisation helpers -------------------------
//
// These pure-ish helpers turn an authored `@keyframes` rule + an element's
// computed style into WAAPI `Keyframe` objects / timing values. They exist so
// the chip presenter can own the enter/exit animation lifecycle deterministically
// on every engine (see ChipPresenter's class doc).

/** Split a comma-separated computed animation list at top level (ignores commas inside parentheses, e.g. cubic-bezier()). */
function splitTopLevelList(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim() || parts.length === 0) parts.push(current.trim());
  return parts;
}

/** Parse a CSS time (`300ms`, `0.3s`) into milliseconds; defaults to 0. */
function parseTimeMs(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  if (trimmed.endsWith('ms')) return Number.parseFloat(trimmed);
  if (trimmed.endsWith('s')) return Number.parseFloat(trimmed) * 1000;
  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) ? numeric : 0;
}

/** Parse a CSS `animation-iteration-count` value (`infinite` or a number) for WAAPI. */
function parseIterations(value: string): number {
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'infinite') return trimmed === 'infinite' ? Infinity : 1;
  const numeric = Number.parseFloat(trimmed);
  return Number.isFinite(numeric) ? numeric : 1;
}

/**
 * Locate the `@keyframes` rule `name` and return its `cssText`. Searched first in
 * the badge's owning root (ShadowRoot: the built-in `badgeEnter`/`badgeExit`),
 * then in `document.styleSheets` (consumer rules). Returns null when absent.
 */
function findKeyframesCssText(name: string, root: Node): string | null {
  // CSSRule.KEYFRAMES_RULE === 7. Compare by numeric type rather than the
  // `CSSKeyframesRule` global, which is not defined in every environment
  // (e.g. jsdom exposes the rule object but not the global constructor).
  const KEYFRAMES_RULE = 7;
  const fromSheet = (sheet: CSSStyleSheet): string | null => {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule.type === KEYFRAMES_RULE && (rule as CSSKeyframesRule).name === name) {
          return rule.cssText;
        }
      }
    } catch {
      // Cross-origin / unreadable sheet — skip.
    }
    return null;
  };

  const rootSheet = (root as ShadowRoot).styleSheets;
  if (rootSheet) {
    for (const sheet of Array.from(rootSheet)) {
      const found = fromSheet(sheet);
      if (found) return found;
    }
  }
  // Consumer-authored `@keyframes` live in the document stylesheets. This must
  // be searched even when `root` is a ShadowRoot (a ShadowRoot also exposes a
  // `styleSheets` property, so keying off `root.styleSheets` alone would never
  // look at the document).
  const documentSheets = typeof document !== 'undefined' ? document.styleSheets : undefined;
  if (documentSheets) {
    for (const sheet of Array.from(documentSheets)) {
      const found = fromSheet(sheet);
      if (found) return found;
    }
  }
  return null;
}

/** Resolve `var(--x, fallback)` occurrences in a declaration value from the element's computed style. */
function resolveCssVars(value: string, computed: CSSStyleDeclaration): string {
  return value.replace(/var\(\s*(--[^,\s)]+)\s*(?:,\s*([^)]*))?\)/g, (_match, prop: string, fallback?: string) => {
    const resolved = computed.getPropertyValue(prop).trim();
    if (resolved) return resolved;
    return fallback !== undefined ? fallback.trim() : '';
  });
}

/** Convert a CSS declaration property name (kebab-case) to the WAAPI camelCase key. */
function toCamelCaseProperty(prop: string): string {
  return prop.replace(/-([a-z])/g, (_m, letter: string) => letter.toUpperCase());
}

/**
 * Materialise an `@keyframes` rule's `cssText` into WAAPI `Keyframe` objects,
 * resolving `var()` against the element (so custom-property-driven keyframes run
 * with the same values the CSS engine would have used).
 */
function materializeKeyframes(cssText: string, computed: CSSStyleDeclaration): Keyframe[] {
  const body = cssText.slice(cssText.indexOf('{') + 1, cssText.lastIndexOf('}'));
  const keyframes: Keyframe[] = [];
  const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
  let block: RegExpExecArray | null;
  while ((block = blockPattern.exec(body)) !== null) {
    const selector = block[1].trim();
    const declarations = block[2];
    const offset = selector === 'from'
      ? 0
      : selector === 'to'
        ? 1
        : Number.parseFloat(selector.replace('%', '')) / 100;
    const frame: Record<string, string> = { offset: String(Number.isFinite(offset) ? offset : 0) };
    for (const decl of declarations.split(';')) {
      const colon = decl.indexOf(':');
      if (colon < 0) continue;
      const prop = decl.slice(0, colon).trim();
      if (!prop) continue;
      const rawValue = decl.slice(colon + 1).trim();
      const value = resolveCssVars(rawValue, computed);
      if (value) frame[toCamelCaseProperty(prop)] = value;
    }
    keyframes.push(frame as Keyframe);
  }
  return keyframes;
}

/**
 * Cross-cutting effects the presenter invokes but does not own. The component
 * supplies the implementations; the presenter decides only when to call them.
 */
export interface ChipPresenterEffects {
  /** Resolve the human label for a selected item. */
  getLabel: (item: unknown) => string;
  /** Whether the remove button is rendered for chips (showRemoveButton !== false). */
  showRemoveButton: () => boolean;
  /** Whether the whole chip renderer is active (multi mode). */
  isMultiMode: () => boolean;
  /** Class-name map slices relevant to chips. */
  classNames: () => {
    badge?: string;
    badgeLabel?: string;
    removeButton?: string;
    badgeRemove?: string;
    badgeRemoveIcon?: string;
  };
  /** Remove-button icon markup / fallback (config.selection.removeButtonIcon). */
  removeButtonIcon: () => string | undefined;
  /** Set icon content into a target element (preserves React-portal semantics). */
  setIconContent: (target: HTMLElement, markup: string | undefined, fallback: string) => void;
  /** Register the component-owned label→key WeakMap entry for a chip label. */
  onLabelCreated: (label: HTMLElement, key: SelectKey) => void;
  /** Remove interaction intent (selection change goes through the engine path). */
  onRemove: (index: number, key: SelectKey) => void;
  /** Whether the host is currently connected (gates post-exit reconciliation). */
  isConnected: () => boolean;
  /**
   * #142: called synchronously immediately BEFORE the exiting chip's DOM node is
   * detached. The component uses this to reserve the chip's laid-out width so the
   * horizontal scroll range does not shrink (and clamp `scrollLeft`) inside the
   * same frame as the removal. It must not mutate the badge.
   */
  beforeChipRemoved?: (badge: HTMLSpanElement) => void;
  /** Called after a chip finishes exiting (placeholder/tooltip refresh). */
  onExitFinished: () => void;
  /** Move focus out of an exiting chip before its exit animation starts. */
  moveFocusOutOfChip: (badge: HTMLSpanElement) => void;
  /** Clear the selected-label tooltip description bound to an exiting chip label. */
  onExitBeginLabel: (label: HTMLElement) => void;
  /** Called when a chip has finished (or been cancelled) to reconcile placeholder. */
  onAfterRender: (content: HTMLElement, input: HTMLInputElement) => void;

  // ---- W1-R12A: selected-label tooltip ownership deps ---------------------
  // The presenter owns the tooltip state machine (which trigger, show/hide,
  // scheduling, observation lifecycle). Resolution/measurement and DOM access
  // are supplied by the component (they need input/content/layout context).
  /** The tooltip popover element (structure owner R10A). */
  tooltipElement: () => HTMLElement;
  /** The offscreen text-measure span used for input-content width. */
  tooltipMeasureElement: () => HTMLElement;
  /** The scroll host containing chip labels. */
  inputContent: () => HTMLElement;
  /** The single-select input (a possible trigger / observation target). */
  input: () => HTMLInputElement;
  /** Resolve tooltip content for a trigger, or null when none applies. */
  resolveTooltipContent: (trigger: HTMLElement) => { kind: 'selected-label' | 'search-query'; text: string } | null;
  /** Whether the resolved content is visually truncated for `trigger`. */
  isTooltipContentTruncated: (
    trigger: HTMLElement,
    content: { kind: 'selected-label' | 'search-query'; text: string },
  ) => boolean;
  /** Whether a chip label is visually truncated (tabindex eligibility). */
  isLabelTruncated: (trigger: HTMLElement) => boolean;
  /** Whether a chip label is inside the visible options-viewport (RTL/scroll aware). */
  isLabelVisibleInViewport: (trigger: HTMLElement) => boolean;
  /** Whether the input should be observed (single-select w/ selection or search-query content). */
  shouldObserveInput: () => boolean;
  /** Active chip badges (structure query delegated to the presenter). */
  activeChipBadges: () => HTMLSpanElement[];
  /** Lifecycle timer registration (component-owned set). */
  setTimer: (callback: () => void, delay: number) => number;
  /** Lifecycle timer cancellation. */
  clearTimer: (id: number) => void;
  /** Lifecycle frame request/registration. */
  requestFrame: (callback: () => void) => number;
}

interface ChipExitState {
  badge: HTMLSpanElement;
  timer: number;
}

/**
 * Owns chip DOM realization and the chip exit-animation resource lifetime.
 *
 * W1-R19C.6 (Option A): the chip enter/badge enter/exit animations are driven by
 * the presenter itself via the Web Animations API rather than relying on the
 * engine to spontaneously run an *outer-tree* `::part(chip)` / `::part(chip-exiting)`
 * CSS animation on a shadow-internal element. Empirical behaviour of that
 * engine-driven animation is non-portable:
 *
 *   - Chromium creates a projected `::part()` animation on a shadow-internal
 *     element "pending" and commits it non-deterministically — an unrelated
 *     `updateConfig`/`setItems` issued before the first committed frame
 *     re-commits it (a user-visible replay), and the `::part(chip-exiting)`
 *     animation of an exiting chip is *never* instantiated into `getAnimations()`.
 *   - Firefox instantiates the projected exit animation but re-instantiates it
 *     after `cancel()` on the next style recalculation.
 *
 * Such an outer-tree `::part()` rule also outranks a normal inline style, so the
 * only deterministic way to own the lifecycle is to (a) read the *declared*
 * animation, (b) suppress the engine animation with an inline
 * `animation: none !important`, and (c) run a presenter-owned WAAPI animation
 * materialised from the authored `@keyframes`. The presenter:
 *
 *   1. reads the *declared* animation list (computed `animation-*` longhands) on
 *      the badge for the part it is currently presenting, *before* suppressing,
 *   2. for each declared animation resolves its `@keyframes` — first from the
 *      badge's owning `ShadowRoot` stylesheets (the built-in `badgeEnter` /
 *      `badgeExit` live there), then from `document.styleSheets` (consumer
 *      rules) — and materialises the keyframes into WAAPI `Keyframe` objects
 *      (resolving `var()` against the badge's computed custom properties),
 *   3. suppresses the declarative engine animation with
 *      `animation: none !important` and cancels any already-instantiated engine
 *      animation of the same names, then
 *   4. creates one presenter-owned `Animation` per declared animation via
 *      `element.animate(...)`.
 *
 * The owned animations are created exactly once per badge entrance (or per
 * exit), are never re-created by an unrelated render, and their `finished`
 * promises drive removal. When no animation is declared the chip simply
 * appears/disappears without motion. Consumers keep authoring plain
 * `::part(chip)` / `::part(chip-exiting)` CSS (and the `--select-badge-*-animation`
 * tokens); the built-in `badgeEnter`/`badgeExit` keyframes are materialised the
 * same way. Suppressing the engine animation is the key that makes the lifecycle
 * deterministic on every engine: the sole animation driving the chip is the one
 * the presenter created, so nothing can replay it.
 */
export class ChipPresenter {
  private readonly elements = new Map<SelectKey, HTMLSpanElement>();
  private readonly exitStates = new Map<SelectKey, ChipExitState>();
  // W1-R19C.6: presenter-owned enter animation per badge (created once on mount,
  // never re-created by an unrelated render). Keyed by element via WeakMap so a
  // removed badge's entry leaks nothing.
  private readonly enterAnimations = new WeakMap<HTMLSpanElement, Animation[]>();
  // W1-R19C.6: every presenter-owned Animation per badge (enter + exit), so
  // teardown can cancel them all and `ownDeclaredAnimations` never observes its
  // own output.
  private readonly ownedAnimations = new WeakMap<HTMLSpanElement, Set<Animation>>();
  // W1-R12A: selected-label tooltip state machine. The presenter owns which
  // trigger is showing, pointer/focus tracking, dismissal, the hide timer, the
  // measurement frame and the resize observation lifecycle. Resolution/measure
  // and DOM access are injected (they need input/content/layout context).
  private tooltipTrigger: HTMLElement | null = null;
  private tooltipPointerTrigger: HTMLElement | null = null;
  private tooltipFocusTrigger: HTMLElement | null = null;
  private tooltipPointerInside = false;
  private tooltipDismissedTrigger: HTMLElement | null = null;
  private tooltipHideTimer: number | null = null;
  private tooltipResizeObserver: ResizeObserver | null = null;
  private tooltipMeasureFrame: number | null = null;

  constructor(private readonly effects: ChipPresenterEffects) {}

  /**
   * Number of chips currently in an exit period. Observable invariant used to
   * confirm no exit resources leak when the host disconnects or the selection
   * mode changes. Read-only; the presenter owns the exit-state lifetime.
   */
  get pendingExitCount(): number {
    return this.exitStates.size;
  }

  /** Active chip badges (excludes exiting / inert) in current DOM order. */
  getActiveBadges(content: HTMLElement): HTMLSpanElement[] {
    return Array.from(
      content.querySelectorAll<HTMLSpanElement>('.selection-badge'),
    ).filter((badge) => badge.dataset.motion !== 'exiting' && !badge.hasAttribute('inert'));
  }

  /** Active chip remove buttons (enabled only) in current DOM order. */
  getActiveRemoveButtons(content: HTMLElement): HTMLButtonElement[] {
    return this.getActiveBadges(content)
      .map((badge) => badge.querySelector<HTMLButtonElement>('[part="chip-remove"]'))
      .filter((button): button is HTMLButtonElement => button !== null && !button.disabled);
  }

  /** Badge currently presenting a logical key (active or exiting), if any. */
  getBadge(key: SelectKey): HTMLSpanElement | undefined {
    return this.elements.get(key);
  }

  /** Key for a mounted badge (active or exiting), if any. */
  keyForBadge(badge: HTMLElement): SelectKey | null {
    for (const [key, candidate] of this.elements) {
      if (candidate === badge) return key;
    }
    return null;
  }

  /** Mounted key order as it appears in the DOM (active chips only). */
  mountedOrder(content: HTMLElement): SelectKey[] {
    return this.getActiveBadges(content)
      .map((badge) => this.keyForBadge(badge))
      .filter((key): key is SelectKey => key !== null);
  }

  /**
   * Remove all chip DOM and cancel all exit resources. Does NOT touch tooltip
   * or placeholder state: those are component-owned and handled by the caller.
   */
  clear(content: HTMLElement): void {
    for (const state of this.exitStates.values()) {
      window.clearTimeout(state.timer);
    }
    for (const badge of this.elements.values()) {
      badge.removeAttribute('inert');
      // Cancels every presenter-owned animation for the badge (enter + exit),
      // so the explicit exit-period cancel is not repeated here.
      this.cancelOwnedAnimations(badge);
      badge.remove();
    }
    // Any lingering '.selection-badge' not tracked in `elements` (already
    // detached but referenced by an exit state) is removed defensively.
    content
      .querySelectorAll<HTMLSpanElement>('.selection-badge')
      .forEach((badge) => badge.remove());
    this.exitStates.clear();
    this.elements.clear();
  }

  /**
   * Render the desired entries: mount new, update existing, begin exit for the
   * removed, and reorder active badges when the desired order changed.
   */
  render(content: HTMLElement, input: HTMLInputElement, entries: readonly ChipEntry[]): void {
    const desiredKeys = entries.map((entry) => entry.key);
    const desiredSet = new Set(desiredKeys);

    for (const { key, index, item } of entries) {
      let badge = this.elements.get(key);
      if (!badge) badge = this.createChip(key);
      this.cancelExit(key, badge);
      this.updateChip(key, index, item, badge);
    }

    for (const [key, badge] of this.elements) {
      if (!desiredSet.has(key)) this.beginExit(key, badge);
    }

    // Do not move chips merely because another chip entered its exit period:
    // that keeps an exiting chip in its original layout slot while the active
    // sequence stays correct. Reorder only when the active order differs from
    // the desired order.
    const desiredBadges = entries
      .map(({ key }) => this.elements.get(key))
      .filter((badge): badge is HTMLSpanElement => badge !== undefined);
    const currentBadges = this.getActiveBadges(content);
    const orderChanged = desiredBadges.length !== currentBadges.length
      || desiredBadges.some((badge, position) => badge !== currentBadges[position]);
    if (orderChanged) {
      let nextSibling: Node = input;
      for (let position = desiredBadges.length - 1; position >= 0; position -= 1) {
        const badge = desiredBadges[position];
        if (badge.nextSibling !== nextSibling) content.insertBefore(badge, nextSibling);
        nextSibling = badge;
      }
    }

    // W1-R19C.6 (Option A): project the declared enter animation on each
    // newly-installed chip into a single presenter-owned WAAPI animation. Only
    // chips with no owned enter animation yet are started; an unrelated render
    // never re-creates it, so the animation runs exactly once and cannot replay.
    for (const badge of desiredBadges) {
      if (badge.dataset.motion === 'exiting') continue;
      if (this.enterAnimations.has(badge)) continue;
      this.startOwnedEnterAnimation(badge);
    }

    this.effects.onAfterRender(content, input);
  }

  private createChip(key: SelectKey): HTMLSpanElement {
    const badge = document.createElement('span');
    badge.className = 'selection-badge';
    badge.setAttribute('part', 'chip');
    const label = document.createElement('span');
    label.className = 'selection-badge-label';
    label.setAttribute('part', 'chip-label');
    this.effects.onLabelCreated(label, key);
    badge.appendChild(label);
    this.elements.set(key, badge);
    return badge;
  }

  private updateChip(key: SelectKey, index: number, item: unknown, badge: HTMLSpanElement): void {
    const labelText = this.effects.getLabel(item);
    const classNames = this.effects.classNames();
    badge.className = 'selection-badge';
    if (classNames.badge) badge.classList.add(...classNames.badge.split(' ').filter(Boolean));
    badge.setAttribute('part', 'chip');
    badge.removeAttribute('aria-hidden');
    badge.removeAttribute('inert');
    badge.removeAttribute('data-motion');
    const label = badge.querySelector<HTMLElement>('.selection-badge-label')!;
    label.className = 'selection-badge-label';
    if (classNames.badgeLabel) label.classList.add(...classNames.badgeLabel.split(' ').filter(Boolean));
    label.textContent = labelText;
    this.effects.onLabelCreated(label, key);

    if (!this.effects.showRemoveButton()) {
      badge.querySelector<HTMLButtonElement>('[part="chip-remove"]')?.remove();
      return;
    }
    let removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (!removeButton) {
      removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        event.preventDefault();
      });
      removeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        event.preventDefault();
        this.effects.onRemove(index, key);
      });
      const removeIcon = document.createElement('span');
      removeIcon.className = 'badge-remove-icon';
      removeIcon.setAttribute('part', 'chip-remove-icon');
      removeButton.appendChild(removeIcon);
      badge.appendChild(removeButton);
    }
    removeButton.className = 'badge-remove';
    if (classNames.removeButton) removeButton.classList.add(...classNames.removeButton.split(' ').filter(Boolean));
    if (classNames.badgeRemove) removeButton.classList.add(...classNames.badgeRemove.split(' ').filter(Boolean));
    removeButton.setAttribute('part', 'chip-remove');
    removeButton.setAttribute('aria-label', `Remove ${labelText}`);
    removeButton.disabled = false;
    const removeIcon = removeButton.querySelector<HTMLElement>('[part="chip-remove-icon"]')!;
    removeIcon.className = 'badge-remove-icon';
    if (classNames.badgeRemoveIcon) removeIcon.classList.add(...classNames.badgeRemoveIcon.split(' ').filter(Boolean));
    this.effects.setIconContent(removeIcon, this.effects.removeButtonIcon(), '×');
  }

  private cancelExit(key: SelectKey, badge: HTMLSpanElement): void {
    const state = this.exitStates.get(key);
    if (!state || state.badge !== badge) return;
    window.clearTimeout(state.timer);
    this.exitStates.delete(key);
    badge.removeAttribute('data-motion');
    badge.removeAttribute('aria-hidden');
    badge.removeAttribute('inert');
    badge.setAttribute('part', 'chip');
    const removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (removeButton) removeButton.disabled = false;
    // W1-R19C.6: the badge is active again — its exit (and stale enter) owned
    // animations are cancelled and dropped here so the render loop starts a
    // fresh owned enter animation for it. (`cancelOwnedAnimations` cancels the
    // exit animations, so they are not cancelled twice.)
    this.cancelOwnedAnimations(badge);
  }

  private beginExit(key: SelectKey, badge: HTMLSpanElement): void {
    if (this.exitStates.has(key)) return;
    this.effects.moveFocusOutOfChip(badge);
    const label = badge.querySelector<HTMLElement>('.selection-badge-label');
    if (label) {
      this.effects.onExitBeginLabel(label);
      label.tabIndex = -1;
    }

    badge.dataset.motion = 'exiting';
    badge.setAttribute('aria-hidden', 'true');
    badge.setAttribute('inert', '');
    badge.setAttribute('part', 'chip-exiting');
    const removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (removeButton) removeButton.disabled = true;
    // W1-R19C.6: stop the active-state enter animation; the exiting part's
    // animations are owned below.
    this.cancelOwnedAnimations(badge);
    // Force style resolution after the exiting part is exposed so the computed
    // animation-name reflects the `::part(chip-exiting)` rule.
    badge.getBoundingClientRect();
    // Project the declared exit animation(s) into presenter-owned WAAPI
    // animations so the lifecycle is deterministic (no pending/commit replay).
    const animations = this.ownDeclaredAnimations(badge);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion || animations.length === 0) {
      animations.forEach((animation) => animation.cancel());
      badge.removeAttribute('data-motion');
      this.exitStates.set(key, { badge, timer: 0 });
      this.finishExit(key, badge);
      return;
    }

    const endTimes = animations.map((animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0));
    const maxEndTime = Math.max(0, ...endTimes);
    const fallbackDelay = Math.min(Number.isFinite(maxEndTime) ? maxEndTime + 100 : 1000, 5000);
    const timer = window.setTimeout(() => this.finishExit(key, badge), fallbackDelay);
    this.exitStates.set(key, { badge, timer });
    void Promise.allSettled(animations.map((animation) => animation.finished))
      .then(() => this.finishExit(key, badge));
  }

  /**
   * W1-R19C.6 (Option A): start a presenter-owned enter animation for a newly
   * mounted chip. Idempotent per badge — once owned animations exist for the
   * badge an unrelated render never calls this again, so the enter animation
   * runs exactly once and cannot replay.
   */
  private startOwnedEnterAnimation(badge: HTMLSpanElement): void {
    const animations = this.ownDeclaredAnimations(badge);
    // Record even an empty set so the render loop does not retry each render;
    // a chip with no declared animation simply appears without motion.
    this.enterAnimations.set(badge, animations);
  }

  /** Cancel and forget any presenter-owned animation for a badge. */
  private cancelOwnedAnimations(badge: HTMLSpanElement): void {
    const owned = this.ownedAnimations.get(badge);
    if (owned) owned.forEach((animation) => animation.cancel());
    this.ownedAnimations.delete(badge);
    this.enterAnimations.delete(badge);
    // Restore the declarative animation so a re-mounted / reselect-ed chip again
    // presents its authored enter animation (which is then re-owned on render).
    badge.style.removeProperty('animation');
  }

  /**
   * Read the animations *declared* on a badge for the part it is currently
   * presenting (computed `animation-*` longhands) and re-run each one as a
   * presenter-owned WAAPI `Animation`, materialised from the authored
   * `@keyframes`. The engine's own declarative animation is suppressed first
   * (inline `animation: none !important`, which outranks the outer-tree
   * `::part()` rule) and any already-instantiated engine animation of the same
   * names is cancelled, so the presenter-owned animations are the sole
   * animations on the badge — they cannot be replayed by an unrelated render.
   *
   * Returns the owned animations (possibly empty when nothing animatable is
   * declared, e.g. `animation: none`).
   */
  private ownDeclaredAnimations(badge: HTMLSpanElement): Animation[] {
    // `Element.animate` is required to own the lifecycle; without it fall back
    // to the declarative CSS animation (best effort, e.g. very old engines).
    if (typeof badge.animate !== 'function') return [];
    const computed = getComputedStyle(badge);
    const names = splitTopLevelList(computed.animationName).filter((name) => name && name !== 'none');
    if (names.length === 0) return [];
    const durations = splitTopLevelList(computed.animationDuration);
    const easings = splitTopLevelList(computed.animationTimingFunction);
    const delays = splitTopLevelList(computed.animationDelay);
    const iterationCounts = splitTopLevelList(computed.animationIterationCount);
    const directions = splitTopLevelList(computed.animationDirection);
    const fillModes = splitTopLevelList(computed.animationFillMode);

    const root = badge.getRootNode();
    // Suppress the engine's declarative animation before creating owned ones.
    // The inline `!important` is required because an outer-tree `::part()` rule
    // outranks a normal inline style; without it Firefox re-instantiates the
    // cancelled CSS animation on the next style recalc.
    badge.style.setProperty('animation', 'none', 'important');
    // Cancel any engine animation already instantiated for these names (Firefox
    // may have created one for the projected `::part()` rule) so only the
    // presenter-owned animations remain on the badge.
    if (typeof badge.getAnimations === 'function') {
      const declared = new Set(names);
      for (const animation of badge.getAnimations()) {
        const name = (animation as CSSAnimation).animationName;
        if (typeof name === 'string' && declared.has(name)) animation.cancel();
      }
    }

    const owned: Animation[] = [];
    names.forEach((name, index) => {
      const cssText = findKeyframesCssText(name, root);
      if (!cssText) return;
      const keyframes = materializeKeyframes(cssText, computed);
      if (keyframes.length === 0) return;
      const pick = (list: string[], fallback: string) => (list.length ? list[index % list.length] : fallback);
      const timing: KeyframeAnimationOptions = {
        duration: parseTimeMs(pick(durations, '0s')),
        easing: pick(easings, 'linear'),
        delay: parseTimeMs(pick(delays, '0s')),
        iterations: parseIterations(pick(iterationCounts, '1')),
        direction: pick(directions, 'normal') as PlaybackDirection,
        fill: pick(fillModes, 'none') as FillMode,
      };
      owned.push(badge.animate(keyframes, timing));
    });

    if (owned.length > 0) {
      let set = this.ownedAnimations.get(badge);
      if (!set) {
        set = new Set<Animation>();
        this.ownedAnimations.set(badge, set);
      }
      owned.forEach((animation) => set!.add(animation));
    }
    return owned;
  }

  private finishExit(key: SelectKey, expected: HTMLSpanElement): void {
    const state = this.exitStates.get(key);
    if (!state || state.badge !== expected) return;
    window.clearTimeout(state.timer);
    this.exitStates.delete(key);
    // `cancelOwnedAnimations` cancels every presenter-owned animation for the
    // badge (the exit animations are owned), so they are cancelled exactly once.
    this.elements.delete(key);
    // #142: let the component reserve the chip's width before it leaves layout.
    this.effects.beforeChipRemoved?.(expected);
    expected.remove();
    this.cancelOwnedAnimations(expected);
    if (this.effects.isConnected()) this.effects.onExitFinished();
  }

  // ---- W1-R12A: selected-label tooltip -----------------------------------

  /** Hidden tooltip popover element (owned by the structure builder). */
  private get tooltip(): HTMLElement { return this.effects.tooltipElement(); }

  /** True while a tooltip trigger is currently active. */
  get hasActiveTooltip(): boolean { return this.tooltipTrigger !== null; }

  /** The element currently owning the tooltip description, if any. */
  get activeTooltipTrigger(): HTMLElement | null { return this.tooltipTrigger; }

  private triggerFromTarget(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof HTMLElement)) return null;
    const input = this.effects.input();
    if (target === input) return target;
    const label = target.closest<HTMLElement>('.selection-badge-label');
    return label && this.effects.inputContent().contains(label) ? label : null;
  }

  handlePointerOver(event: PointerEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.selected-label-tooltip') === this.tooltip) {
      this.tooltipPointerInside = true;
      this.clearHideTimer();
      return;
    }
    const trigger = this.triggerFromTarget(target);
    if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    this.tooltipPointerTrigger = trigger;
    this.tooltipDismissedTrigger = null;
    this.show(trigger);
  }

  handlePointerOut(event: PointerEvent): void {
    const target = event.target as HTMLElement | null;
    if (target === this.tooltip || this.tooltip.contains(target)) {
      if (event.relatedTarget instanceof Node && this.tooltip.contains(event.relatedTarget)) return;
      this.tooltipPointerInside = false;
      this.scheduleHide();
      return;
    }
    const trigger = this.triggerFromTarget(target);
    if (!trigger || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    if (this.tooltipPointerTrigger === trigger) {
      this.tooltipPointerTrigger = null;
      if (this.tooltipDismissedTrigger === trigger) {
        this.tooltipDismissedTrigger = null;
      }
    }
    if (event.relatedTarget === this.tooltip) {
      this.tooltipPointerInside = true;
      this.clearHideTimer();
      return;
    }
    this.scheduleHide();
  }

  handleFocusIn(event: FocusEvent): void {
    const trigger = this.triggerFromTarget(event.target);
    if (!trigger) return;
    this.tooltipFocusTrigger = trigger;
    this.tooltipDismissedTrigger = null;
    this.show(trigger);
  }

  handleFocusOut(event: FocusEvent): void {
    const trigger = this.triggerFromTarget(event.target);
    if (!trigger || this.tooltipFocusTrigger !== trigger) return;
    this.tooltipFocusTrigger = null;
    if (this.tooltipDismissedTrigger === trigger) {
      this.tooltipDismissedTrigger = null;
    }
    this.scheduleHide();
  }

  show(trigger: HTMLElement): void {
    if (this.tooltipDismissedTrigger === trigger) return;
    if (!trigger.isConnected || !this.effects.isLabelVisibleInViewport(trigger)) {
      if (this.tooltipTrigger === trigger) this.hide();
      return;
    }
    const content = this.effects.resolveTooltipContent(trigger);
    if (content === null || !this.effects.isTooltipContentTruncated(trigger, content)) {
      if (trigger.classList.contains('selection-badge-label')) trigger.tabIndex = -1;
      if (this.tooltipTrigger === trigger) this.hide();
      return;
    }

    if (trigger.classList.contains('selection-badge-label')) trigger.tabIndex = 0;
    if (this.tooltipTrigger !== trigger) {
      this.removeDescription(this.tooltipTrigger);
      this.tooltipTrigger = trigger;
    }
    const tooltip = this.tooltip;
    tooltip.textContent = content.text;
    tooltip.hidden = false;
    this.position(trigger);
    this.syncDescription();
    this.clearHideTimer();
  }

  private position(trigger: HTMLElement): void {
    const tooltip = this.tooltip;
    if (tooltip.hidden || !trigger.isConnected) return;
    const triggerRect = trigger.getBoundingClientRect();
    tooltip.style.maxWidth = `min(24rem, calc(100vw - 16px))`;
    tooltip.style.direction = getComputedStyle(trigger).direction;
    const tooltipRect = tooltip.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    const rtl = getComputedStyle(trigger).direction === 'rtl';
    const desiredLeft = rtl ? triggerRect.right - tooltipRect.width : triggerRect.left;
    const left = Math.max(8, Math.min(desiredLeft, viewportWidth - tooltipRect.width - 8));
    const above = triggerRect.top - tooltipRect.height - 6;
    const top = above >= 8 ? above : Math.min(triggerRect.bottom + 6, viewportHeight - tooltipRect.height - 8);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  }

  private syncDescription(): void {
    const trigger = this.tooltipTrigger;
    this.removeDescription(trigger);
    if (trigger && !this.tooltip.hidden) {
      const id = this.tooltip.id;
      const ids = new Set((trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
      ids.add(id);
      trigger.setAttribute('aria-describedby', [...ids].join(' '));
    }
  }

  /** Remove the tooltip's id from a trigger's aria-describedby. */
  removeDescription(trigger: HTMLElement | null): void {
    if (!trigger) return;
    const id = this.tooltip.id;
    const ids = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const remaining = ids.filter((candidate) => candidate !== id);
    if (remaining.length) trigger.setAttribute('aria-describedby', remaining.join(' '));
    else trigger.removeAttribute('aria-describedby');
  }

  dismiss(): void {
    this.tooltipDismissedTrigger = this.tooltipFocusTrigger
      ?? this.tooltipTrigger
      ?? this.tooltipPointerTrigger;
    this.hide();
  }

  hide(clearInteractionState = false): void {
    this.clearHideTimer();
    this.removeDescription(this.tooltipTrigger);
    this.tooltipTrigger = null;
    const tooltip = this.tooltip;
    tooltip.hidden = true;
    this.effects.tooltipMeasureElement().textContent = '';
    if (clearInteractionState) {
      this.tooltipPointerTrigger = null;
      this.tooltipFocusTrigger = null;
      this.tooltipPointerInside = false;
      this.tooltipDismissedTrigger = null;
    }
  }

  private clearHideTimer(): void {
    if (this.tooltipHideTimer === null) return;
    this.effects.clearTimer(this.tooltipHideTimer);
    this.tooltipHideTimer = null;
  }

  private scheduleHide(): void {
    this.clearHideTimer();
    this.tooltipHideTimer = this.effects.setTimer(() => {
      this.tooltipHideTimer = null;
      if (this.tooltipPointerInside) return;
      const trigger = this.tooltipTrigger;
      if (trigger && (this.tooltipFocusTrigger === trigger
        || this.tooltipPointerTrigger === trigger)) return;
      const focusedTrigger = this.tooltipFocusTrigger;
      if (focusedTrigger && focusedTrigger !== this.tooltipDismissedTrigger
        && focusedTrigger.isConnected
        && this.effects.isLabelVisibleInViewport(focusedTrigger)) {
        this.show(focusedTrigger);
        return;
      }
      this.hide();
    }, 180);
  }

  observeTargets(): void {
    if (typeof ResizeObserver === 'undefined') return;
    // Faithful to the former inline logic: observe the input when single-select
    // has a selection OR the input content is a committed/pending search query;
    // observe every active chip label. If neither applies, disconnect.
    const shouldObserveInput = this.effects.shouldObserveInput();
    const chipLabels = this.effects.activeChipBadges()
      .map((badge) => badge.querySelector<HTMLElement>('.selection-badge-label'))
      .filter((label): label is HTMLElement => label !== null);
    if (!shouldObserveInput && chipLabels.length === 0) {
      this.tooltipResizeObserver?.disconnect();
      this.tooltipResizeObserver = null;
      return;
    }
    if (!this.tooltipResizeObserver) {
      this.tooltipResizeObserver = new ResizeObserver(() => this.scheduleMeasure());
    }
    this.tooltipResizeObserver.disconnect();
    if (shouldObserveInput) this.tooltipResizeObserver.observe(this.effects.input());
    chipLabels.forEach((label) => {
      this.tooltipResizeObserver?.observe(label);
    });
  }

  /** Disconnect the resize observer and cancel pending measure/hide resources. */
  disconnectObservation(): void {
    this.tooltipResizeObserver?.disconnect();
    this.tooltipResizeObserver = null;
    if (this.tooltipMeasureFrame !== null) {
      this.effects.clearTimer(this.tooltipMeasureFrame);
      this.tooltipMeasureFrame = null;
    }
    this.clearHideTimer();
  }

  /** Clear a dismissed-input latch (called when the user edits the query). */
  clearDismissedInput(): void {
    const input = this.effects.input();
    if (this.tooltipDismissedTrigger === input) this.tooltipDismissedTrigger = null;
  }

  /** True if any tooltip trigger is contained by one of the given badges. */
  hasTriggerWithin(badges: Iterable<HTMLSpanElement>): boolean {
    return this.tooltipTriggers().some((trigger) => trigger !== null
      && Array.from(badges).some((badge) => badge.contains(trigger)));
  }

  private tooltipTriggers(): Array<HTMLElement | null> {
    return [this.tooltipTrigger, this.tooltipPointerTrigger, this.tooltipFocusTrigger, this.tooltipDismissedTrigger];
  }

  /** Re-show on the input if the input is a focus/pointer trigger (post-focus reconciliation). */
  showIfInputTrigger(): void {
    const input = this.effects.input();
    if (this.tooltipFocusTrigger === input || this.tooltipPointerTrigger === input) {
      this.show(input);
    }
  }

  /** Public seam: resolve the tooltip trigger for an event target (test/observability). */
  resolveTrigger(target: EventTarget | null): HTMLElement | null {
    return this.triggerFromTarget(target);
  }

  /** Public seam: schedule the deferred tooltip hide (test/observability). */
  requestHide(): void {
    this.scheduleHide();
  }

  /** Whether the input is the active focus or pointer tooltip trigger. */
  inputIsTrigger(): boolean {
    const input = this.effects.input();
    return this.tooltipFocusTrigger === input || this.tooltipPointerTrigger === input;
  }

  scheduleMeasure(): void {
    if (this.tooltipMeasureFrame !== null || !this.effects.isConnected()) return;
    this.tooltipMeasureFrame = this.effects.requestFrame(() => {
      this.tooltipMeasureFrame = null;
      this.refreshMeasurements();
    });
  }

  refreshMeasurements(): void {
    this.effects.activeChipBadges().forEach((badge) => {
      const label = badge.querySelector<HTMLElement>('.selection-badge-label');
      if (!label) return;
      label.tabIndex = this.effects.isLabelTruncated(label) ? 0 : -1;
    });
    const currentTrigger = this.tooltipTrigger;
    if (currentTrigger?.classList.contains('selection-badge-label')
      && !this.effects.isLabelVisibleInViewport(currentTrigger)) {
      if (this.tooltipPointerTrigger === currentTrigger) {
        this.tooltipPointerTrigger = null;
      }
      this.hide();
    }
    const trigger = this.tooltipTrigger
      ?? this.tooltipFocusTrigger
      ?? this.tooltipPointerTrigger;
    if (!trigger) return;
    if (!trigger.isConnected || !this.effects.isLabelVisibleInViewport(trigger)) {
      if (this.tooltipPointerTrigger === trigger) {
        this.tooltipPointerTrigger = null;
      }
      if (this.tooltipTrigger === trigger) this.hide();
      return;
    }
    const content = this.effects.resolveTooltipContent(trigger);
    if (content === null || !this.effects.isTooltipContentTruncated(trigger, content)) {
      if (this.tooltipTrigger === trigger) this.hide();
      return;
    }
    this.show(trigger);
  }

  /**
   * Called when a chip begins exiting: drop any tooltip trigger state bound to
   * its label and hide the tooltip if it is currently showing that label.
   */
  beginExitLabel(label: HTMLElement): void {
    this.removeDescription(label);
    if (this.tooltipPointerTrigger === label) this.tooltipPointerTrigger = null;
    if (this.tooltipFocusTrigger === label) this.tooltipFocusTrigger = null;
    if (this.tooltipDismissedTrigger === label) this.tooltipDismissedTrigger = null;
    if (this.tooltipTrigger === label) this.hide();
  }

  /** Hidden tooltip element (read-only accessor for the component's reset paths). */
  get tooltipElement(): HTMLElement { return this.tooltip; }
}
