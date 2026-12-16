import type { SelectKey } from '../../engine/contracts.js';
import type { AccessibilityEffect } from '../../engine/accessibility.js';

export interface WebAccessibilityTargets<TKey extends SelectKey = SelectKey> {
  combobox?: HTMLElement | null;
  listbox?: HTMLElement | null;
  getOptionByKey?: (key: TKey) => HTMLElement | null;
  liveRegion?: HTMLElement | null;
  focusTargets?: {
    input?: HTMLElement | null;
    clearButton?: HTMLElement | null;
    getActiveOption?: () => HTMLElement | null;
  };
}

export interface ApplyAccessibilityEffectOptions {
  /** Focus is opt-in so applying semantic state does not add focus behavior. */
  applyFocus?: boolean;
}

/**
 * SM-202 write efficiency: every attribute write below is conditional on the
 * element's live attribute value. Setting an attribute to the value it already
 * has still mutates the DOM (attribute-change records, custom-element
 * `attributeChangedCallback`, style invalidation and, in the browser, the
 * whole row accessibility subtree); removing an absent attribute is a no-op
 * but still pays for the call. The DOM is the source of truth here — the
 * comparison reads `getAttribute`, never a mirror of previously applied
 * state, so an external mutation of a row is re-normalised exactly as before.
 */
function sameAttribute(element: HTMLElement, name: string, value: string): boolean {
  return element.getAttribute(name) === value;
}

function setBooleanAttribute(element: HTMLElement, name: string, value: boolean): void {
  const next = String(value);
  if (!sameAttribute(element, name, next)) element.setAttribute(name, next);
}

function setOptionalAttribute(element: HTMLElement, name: string, value: string | null): void {
  if (value) {
    if (!sameAttribute(element, name, value)) element.setAttribute(name, value);
  } else if (element.hasAttribute(name)) {
    element.removeAttribute(name);
  }
}

/** Set a fixed attribute value only when it differs; never removes. */
function setFixedAttribute(element: HTMLElement, name: string, value: string): void {
  if (!sameAttribute(element, name, value)) element.setAttribute(name, value);
}

function setIdListAttribute(element: HTMLElement, name: string, ids: readonly string[]): void {
  setOptionalAttribute(element, name, ids.length > 0 ? ids.join(' ') : null);
}

function applyCombobox<TKey extends SelectKey>(
  effect: Extract<AccessibilityEffect<TKey>, { type: 'SYNC_COMBOBOX_ARIA' }>,
  targets: WebAccessibilityTargets<TKey>,
): void {
  const combobox = targets.combobox;
  if (!combobox) return;

  setFixedAttribute(combobox, 'role', effect.role);
  setBooleanAttribute(combobox, 'aria-expanded', effect.expanded);
  setBooleanAttribute(combobox, 'aria-disabled', effect.disabled);
  setBooleanAttribute(combobox, 'aria-readonly', effect.readonly);
  setBooleanAttribute(combobox, 'aria-required', effect.required);
  setBooleanAttribute(combobox, 'aria-invalid', effect.invalid);
  setFixedAttribute(combobox, 'aria-autocomplete', effect.autocomplete);
  setOptionalAttribute(combobox, 'aria-controls', effect.controlsId);
  setIdListAttribute(combobox, 'aria-labelledby', effect.labelledBy);
  setIdListAttribute(combobox, 'aria-describedby', effect.describedBy);
  setOptionalAttribute(combobox, 'aria-label', effect.ariaLabel);
  setOptionalAttribute(combobox, 'aria-description', effect.ariaDescription);

  const activeOption = effect.activeKey == null
    ? null
    : targets.getOptionByKey?.(effect.activeKey) ?? null;
  setOptionalAttribute(combobox, 'aria-activedescendant', activeOption?.id || null);
}

function applyListbox<TKey extends SelectKey>(
  effect: Extract<AccessibilityEffect<TKey>, { type: 'SYNC_LISTBOX_ARIA' }>,
  targets: WebAccessibilityTargets<TKey>,
): void {
  const listbox = targets.listbox;
  if (!listbox) return;

  setFixedAttribute(listbox, 'role', effect.role);
  if (effect.multiple) setFixedAttribute(listbox, 'aria-multiselectable', 'true');
  else if (listbox.hasAttribute('aria-multiselectable')) listbox.removeAttribute('aria-multiselectable');
  if (effect.busy) setFixedAttribute(listbox, 'aria-busy', 'true');
  else if (listbox.hasAttribute('aria-busy')) listbox.removeAttribute('aria-busy');
  setIdListAttribute(listbox, 'aria-labelledby', effect.labelledBy);
  setOptionalAttribute(listbox, 'aria-label', effect.ariaLabel);
}

function applyOption<TKey extends SelectKey>(
  effect: Extract<AccessibilityEffect<TKey>, { type: 'SYNC_OPTION_ARIA' }>,
  targets: WebAccessibilityTargets<TKey>,
): void {
  const option = targets.getOptionByKey?.(effect.key);
  if (!option) return;

  setFixedAttribute(option, 'role', 'option');
  setBooleanAttribute(option, 'aria-selected', effect.selected);
  if (effect.disabled) setFixedAttribute(option, 'aria-disabled', 'true');
  else if (option.hasAttribute('aria-disabled')) option.removeAttribute('aria-disabled');
}

function applyFocusIntent<TKey extends SelectKey>(
  target: 'input' | 'clear-button' | 'active-option' | 'none',
  targets: WebAccessibilityTargets<TKey>,
  options: ApplyAccessibilityEffectOptions,
): void {
  if (!options.applyFocus || target === 'none') return;

  const focusTarget = target === 'input'
    ? targets.focusTargets?.input
    : target === 'clear-button'
      ? targets.focusTargets?.clearButton
      : targets.focusTargets?.getActiveOption?.();
  focusTarget?.focus();
}

/** Applies engine accessibility effects to caller-owned web DOM targets. */
export function applyAccessibilityEffects<TKey extends SelectKey>(
  effects: readonly AccessibilityEffect<TKey>[],
  targets: WebAccessibilityTargets<TKey>,
  options: ApplyAccessibilityEffectOptions = {},
): void {
  for (const effect of effects) {
    switch (effect.type) {
      case 'SYNC_COMBOBOX_ARIA':
        applyCombobox(effect, targets);
        break;
      case 'SYNC_LISTBOX_ARIA':
        applyListbox(effect, targets);
        break;
      case 'SYNC_OPTION_ARIA':
        applyOption(effect, targets);
        break;
      case 'ANNOUNCE':
        if (targets.liveRegion) {
          setFixedAttribute(targets.liveRegion, 'aria-live', effect.politeness);
          setFixedAttribute(targets.liveRegion, 'aria-atomic', 'true');
          if (targets.liveRegion.textContent !== effect.message) {
            targets.liveRegion.textContent = effect.message;
          }
        }
        break;
      case 'FOCUS_INTENT':
        applyFocusIntent(effect.target, targets, options);
        break;
    }
  }
}
