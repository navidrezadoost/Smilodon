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
 *   - the selected-label tooltip/tab-stop measurement (selected-label tooltip
 *     owner behaviour — invoked via `onExitBeginFocusLabel`/`beforeBeginExit`),
 *   - the placeholder input element itself (structure owner R10A).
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
  /** Called after a chip finishes exiting (placeholder/tooltip refresh). */
  onExitFinished: () => void;
  /** Move focus out of an exiting chip before its exit animation starts. */
  moveFocusOutOfChip: (badge: HTMLSpanElement) => void;
  /** Clear the selected-label tooltip description bound to an exiting chip label. */
  onExitBeginLabel: (label: HTMLElement) => void;
  /** Called when a chip has finished (or been cancelled) to reconcile placeholder. */
  onAfterRender: (content: HTMLElement, input: HTMLInputElement) => void;
}

interface ChipExitState {
  badge: HTMLSpanElement;
  animations: Animation[];
  timer: number;
}

/**
 * Owns chip DOM realization and the chip exit-animation resource lifetime.
 */
export class ChipPresenter {
  private readonly elements = new Map<SelectKey, HTMLSpanElement>();
  private readonly exitStates = new Map<SelectKey, ChipExitState>();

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
      state.animations.forEach((animation) => animation.cancel());
    }
    for (const badge of this.elements.values()) {
      badge.removeAttribute('inert');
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
    state.animations.forEach((animation) => animation.cancel());
    badge.removeAttribute('data-motion');
    badge.removeAttribute('aria-hidden');
    badge.removeAttribute('inert');
    badge.setAttribute('part', 'chip');
    const removeButton = badge.querySelector<HTMLButtonElement>('[part="chip-remove"]');
    if (removeButton) removeButton.disabled = false;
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
    // Force style resolution after the exiting part is exposed. This also
    // verifies that a consumer keyframe is actually available across Shadow DOM.
    badge.getBoundingClientRect();
    const animations = (typeof badge.getAnimations === 'function' ? badge.getAnimations() : []).filter((animation) => {
      const cssAnimation = animation as CSSAnimation;
      return typeof cssAnimation.animationName === 'string'
        && cssAnimation.animationName !== 'none'
        && animation.playState !== 'idle';
    });
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion || animations.length === 0) {
      badge.removeAttribute('data-motion');
      this.exitStates.set(key, { badge, animations: [], timer: 0 });
      this.finishExit(key, badge);
      return;
    }

    const endTimes = animations.map((animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0));
    const maxEndTime = Math.max(0, ...endTimes);
    const fallbackDelay = Math.min(Number.isFinite(maxEndTime) ? maxEndTime + 100 : 1000, 5000);
    const timer = window.setTimeout(() => this.finishExit(key, badge), fallbackDelay);
    this.exitStates.set(key, { badge, animations, timer });
    void Promise.allSettled(animations.map((animation) => animation.finished))
      .then(() => this.finishExit(key, badge));
  }

  private finishExit(key: SelectKey, expected: HTMLSpanElement): void {
    const state = this.exitStates.get(key);
    if (!state || state.badge !== expected) return;
    window.clearTimeout(state.timer);
    this.exitStates.delete(key);
    state.animations.forEach((animation) => {
      if (animation.playState !== 'finished') animation.cancel();
    });
    this.elements.delete(key);
    expected.remove();
    if (this.effects.isConnected()) this.effects.onExitFinished();
  }
}
