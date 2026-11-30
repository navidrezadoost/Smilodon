/**
 * W1-R7 — Custom Option Element Realization.
 *
 * Single explicit owner of the DOM normalization applied to *custom* rendered
 * option elements (elements returned by a user `optionRenderer`, i.e. not built
 * by the built-in option realizer). Normalization covers:
 *   - part/class tokens (namespaced + legacy) and `classMap`-driven state classes;
 *   - active-state class/data synchronization (`syncActiveClasses`);
 *   - data-* attribute contract (`smState`, index/value, legacy selectable flags);
 *   - component-generated id refresh with renderer-supplied id preservation;
 *   - tabindex defaulting and the "bound" marker (native click listeners are
 *     intentionally NOT attached — interactions are delegated container-wide);
 *   - accessibility normalization (aria-label refresh + nested-focusable demotion).
 *
 * This collaborator owns only per-element WeakMap bookkeeping
 * (bound/normalized-id/normalized-label/managed-active-classes). It owns NO
 * selection identity, active identity, registry, engine, request or render-plan
 * state — those remain the authorities of the engine, registry and render
 * scheduler. It is a pure DOM-decoration sequencer over an element it is given.
 *
 * The component injects `classMap` and `classNames` accessors so the realizer
 * reads current configuration without owning it.
 */
import type { ClassMap } from '../../types.js';

/** The subset of style class overrides the realizer reads. */
export interface CustomOptionClassNames {
  option?: string;
  selectedOption?: string;
  disabledOption?: string;
  activeOption?: string;
}

/** Meta describing the option being normalized. */
export interface CustomOptionMeta {
  index: number;
  value: unknown;
  label: string;
  selected: boolean;
  active: boolean;
  disabled: boolean;
  disabledBehavior: {
    selectable: boolean;
    hoverable: boolean;
    focusable: boolean;
  };
  id: string;
}

/**
 * Reads the realizer applies but does not own. The component supplies current
 * configuration via these accessors; the realizer only reads them.
 */
export interface CustomOptionRealizerDeps {
  classMap: () => ClassMap | undefined;
  classNames: () => CustomOptionClassNames | undefined;
}

const NESTED_FOCUSABLE_SELECTORS = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  '[tabindex]',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="textbox"]',
].join(', ');

/**
 * Normalizes custom option DOM elements and tracks their decoration state.
 */
export class CustomOptionRealizer {
  private readonly boundElements = new WeakSet<HTMLElement>();
  private readonly normalizedIds = new WeakMap<HTMLElement, string>();
  private readonly normalizedLabels = new WeakMap<HTMLElement, string>();
  private readonly managedActiveClasses = new WeakMap<HTMLElement, string[]>();

  constructor(private readonly deps: CustomOptionRealizerDeps) {}

  /**
   * Normalize a (possibly freshly rendered) custom option element. A non-element
   * input yields a fresh `<div>` so every branch returns a real HTMLElement.
   */
  normalizeElement(element: HTMLElement | null | undefined, meta: CustomOptionMeta): HTMLElement {
    const optionEl = element instanceof HTMLElement ? element : document.createElement('div');
    const classNames = this.deps.classNames();

    // Add part attribute for styling
    if (!optionEl.hasAttribute('part')) {
      optionEl.setAttribute('part', 'option');
    }

    // Add both semantic namespaced classes and the legacy internal classes that CSS uses
    optionEl.classList.add('smilodon-option', 'option');
    if (classNames?.option) {
      optionEl.classList.add(...classNames.option.split(' ').filter(Boolean));
    }

    // Toggle state classes using classMap if available
    const isSelected = meta.selected;
    const isActive = meta.active;
    const isDisabled = meta.disabled;
    const isDisabledSelectable = isDisabled && meta.disabledBehavior.selectable;
    const isDisabledHoverable = isDisabled && meta.disabledBehavior.hoverable;
    const isDisabledFocusable = isDisabled && meta.disabledBehavior.focusable;
    const isDisabledInteractive = isDisabled && (isDisabledSelectable || isDisabledHoverable);

    // Resolve classes from classMap or defaults
    const classMap = this.deps.classMap();
    const selectedClasses = (classMap?.selected ?? 'selected sm-selected').split(' ').filter(Boolean);
    const disabledClasses = (classMap?.disabled ?? 'disabled sm-disabled').split(' ').filter(Boolean);

    if (isSelected) {
      optionEl.classList.add(...selectedClasses);
      optionEl.classList.add('smilodon-option--selected');
      if (classNames?.selectedOption) {
        optionEl.classList.add(...classNames.selectedOption.split(' ').filter(Boolean));
      }
    } else {
      optionEl.classList.remove(...selectedClasses);
      optionEl.classList.remove('smilodon-option--selected');
      if (classNames?.selectedOption) {
        optionEl.classList.remove(...classNames.selectedOption.split(' ').filter(Boolean));
      }
    }

    this.syncActiveClasses(optionEl, isActive);

    if (isDisabled) {
      optionEl.classList.add(...disabledClasses);
      optionEl.classList.add('smilodon-option--disabled');
      if (classNames?.disabledOption) {
        optionEl.classList.add(...classNames.disabledOption.split(' ').filter(Boolean));
      }
    } else {
      optionEl.classList.remove(...disabledClasses);
      optionEl.classList.remove('smilodon-option--disabled');
      if (classNames?.disabledOption) {
        optionEl.classList.remove(...classNames.disabledOption.split(' ').filter(Boolean));
      }
    }

    optionEl.classList.toggle('smilodon-option--disabled-interactive', isDisabledInteractive);
    optionEl.classList.toggle('smilodon-option--disabled-hoverable', isDisabledHoverable);
    optionEl.classList.toggle('smilodon-option--disabled-focusable', isDisabledFocusable);
    optionEl.classList.toggle('smilodon-option--disabled-selectable', isDisabledSelectable);

    // Data Attributes Contract
    const state = [];
    if (isSelected) state.push('selected');
    if (isActive) state.push('active');
    if (state.length) {
      optionEl.dataset.smState = state.join(' ');
    } else {
      delete optionEl.dataset.smState;
    }

    // Legacy data attribute support
    if (!optionEl.hasAttribute('data-selectable')) {
      optionEl.setAttribute('data-selectable', '');
    }
    // New delegation attribute
    if (!optionEl.hasAttribute('data-sm-selectable')) {
      optionEl.setAttribute('data-sm-selectable', '');
    }

    optionEl.dataset.index = String(meta.index);
    optionEl.dataset.value = String(meta.value);
    // New standard attributes
    optionEl.dataset.smIndex = String(meta.index);
    if (meta.value != null) {
      optionEl.dataset.smValue = String(meta.value);
    } else {
      delete optionEl.dataset.smValue;
    }

    // Refresh component-generated IDs when a renderer reuses an option node,
    // while preserving an ID that the renderer supplied itself.
    const previousNormalizedId = this.normalizedIds.get(optionEl);
    if (!optionEl.id || (previousNormalizedId !== undefined && optionEl.id === previousNormalizedId)) {
      optionEl.id = meta.id;
      this.normalizedIds.set(optionEl, meta.id);
    } else {
      this.normalizedIds.delete(optionEl);
    }

    if (!optionEl.hasAttribute('tabindex')) {
      optionEl.tabIndex = -1;
    }

    if (!this.boundElements.has(optionEl)) {
      // Intentionally NOT binding native option click listeners for custom options!
      // All option interactions are globally handled by _optionsContainer.addEventListener('click', handleOptionEvent);
      // Re-attaching here causes the double-click toggle bug if a child component fails to stopPropagation.
      this.boundElements.add(optionEl);
    }

    this.normalizeAccessibility(optionEl, {
      label: meta.label,
      disabled: meta.disabled,
    });

    return optionEl;
  }

  /**
   * Synchronize the active-state classes and `data-sm-state` active token on a
   * custom option. Shared by normalization and external focus/active management.
   */
  syncActiveClasses(optionEl: HTMLElement, active: boolean): void {
    const classNames = this.deps.classNames();
    const classMap = this.deps.classMap();
    const mapped = (classMap?.active ?? 'active sm-active').split(/\s+/).filter(Boolean);
    const styled = (classNames?.activeOption ?? '').split(/\s+/).filter(Boolean);
    const current = [...new Set([...mapped, ...styled, 'smilodon-option--active'])];
    const previous = this.managedActiveClasses.get(optionEl) ?? [];
    optionEl.classList.remove(...new Set([...previous, ...current, 'active', 'sm-active', 'smilodon-option--active']));
    if (active) optionEl.classList.add(...current);
    this.managedActiveClasses.set(optionEl, current);

    const states = new Set((optionEl.dataset.smState ?? '').split(/\s+/).filter(Boolean));
    if (active) states.add('active');
    else states.delete('active');
    if (states.size) optionEl.dataset.smState = [...states].join(' ');
    else delete optionEl.dataset.smState;
  }

  private normalizeAccessibility(optionEl: HTMLElement, meta: { label: string; disabled: boolean }): void {
    const previousNormalizedLabel = this.normalizedLabels.get(optionEl);
    const currentAriaLabel = optionEl.getAttribute('aria-label');
    const canRefreshNormalizedLabel = previousNormalizedLabel !== undefined
      && currentAriaLabel === previousNormalizedLabel;
    if (!optionEl.hasAttribute('aria-labelledby') && (!currentAriaLabel || canRefreshNormalizedLabel)) {
      optionEl.setAttribute('aria-label', meta.label);
      this.normalizedLabels.set(optionEl, meta.label);
    } else {
      this.normalizedLabels.delete(optionEl);
    }

    optionEl.querySelectorAll<HTMLElement>(NESTED_FOCUSABLE_SELECTORS).forEach((child) => {
      if (child === optionEl) return;

      child.tabIndex = -1;

      if (!child.hasAttribute('data-smilodon-keep-role')) {
        child.setAttribute('role', 'presentation');
      }

      if ((meta.disabled || child.matches('button, input, select, textarea, summary, a[href]')) && !child.hasAttribute('data-smilodon-keep-aria')) {
        child.setAttribute('aria-hidden', 'true');
      }
    });
  }
}
