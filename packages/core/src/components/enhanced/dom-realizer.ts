/**
 * W1-R5B — DOM realization helpers.
 *
 * A narrow browser-platform boundary that owns the *structural* DOM
 * realization of renderable elements built from a render plan:
 *
 *   - group header element construction (renderer-or-default + normalized
 *     class/part/role semantics),
 *   - built-in `SelectOption` host decoration (part/dir/dataset/state classes
 *     derived from explicit inputs).
 *
 * It owns ONLY element construction/decoration. It does NOT own:
 *   - interaction wiring (option click/remove is delegated on the container by
 *     the component; this module never binds click/remove listeners),
 *   - custom-renderer element reuse bookkeeping (that stays in the component,
 *     coupled to the reuse-tracking maps),
 *   - plan derivation, scheduling, virtualization, or ARIA derivation.
 *
 * All inputs are explicit; the module never receives the EnhancedSelect
 * instance, so it cannot reach state it does not own.
 */

import type { GroupedItem, GroupHeaderRenderer } from '../../types.js';

export interface GroupHeaderBuildOptions {
  /** Optional consumer renderer; falls back to a default header on misuse. */
  renderer?: GroupHeaderRenderer | null;
  /** Custom class names (space-separated) applied to the header. */
  customClassName?: string;
}

/**
 * Build a group header element.
 * Default: `<div>` with the group label. Renderer result is normalized so it
 * always carries `group-header`, `part="group-header"`, and a `presentation`
 * role (unless it already has a role) — preserving backward compatibility even
 * if a renderer returns a non-HTMLElement or misuses the API.
 */
export function buildGroupHeader(
  group: GroupedItem,
  groupIndex: number,
  options: GroupHeaderBuildOptions = {},
): HTMLElement {
  const className = options.customClassName;
  let header: HTMLElement;
  if (options.renderer) {
    header = options.renderer(group, groupIndex);
    if (!(header instanceof HTMLElement)) {
      header = document.createElement('div');
      header.textContent = String(group.label);
    }
  } else {
    header = document.createElement('div');
    header.textContent = group.label;
  }

  header.classList.add('group-header');
  if (className) {
    header.classList.add(...className.split(' ').filter(Boolean));
  }
  if (!header.hasAttribute('role')) {
    header.setAttribute('role', 'presentation');
  }
  header.setAttribute('part', 'group-header');
  return header;
}

export interface BuiltInOptionDecoration {
  index: number;
  value: unknown;
  optionClassName?: string;
  selectedOptionClassName?: string;
  activeOptionClassName?: string;
  disabledOptionClassName?: string;
  direction?: 'ltr' | 'rtl';
  selected: boolean;
  active: boolean;
  disabled: boolean;
}

/**
 * Apply the structural DOM decoration to a built-in SelectOption host:
 * class names, `dir`, `part`, and the `data-*`/`data-sm-*` contract attributes.
 * Selection/active/disabled *state classes* that depend on classMap are applied
 * by the component (which owns the classMap); this function handles the
 * config-derived class names + the standard data contract.
 *
 * Returns the id contract the option should carry (caller assigns), preserving
 * the historical `${uniqueId}-option-${index}` id when the element lacks one.
 */
export function decorateBuiltInOption(option: HTMLElement, d: BuiltInOptionDecoration): void {
  if (d.optionClassName) {
    option.classList.add(...d.optionClassName.split(' ').filter(Boolean));
  }
  option.setAttribute('dir', d.direction ?? 'ltr');
  if (d.selected && d.selectedOptionClassName) {
    option.classList.add(...d.selectedOptionClassName.split(' ').filter(Boolean));
  }
  if (d.active && d.activeOptionClassName) {
    option.classList.add(...d.activeOptionClassName.split(' ').filter(Boolean));
  }
  if (d.disabled && d.disabledOptionClassName) {
    option.classList.add(...d.disabledOptionClassName.split(' ').filter(Boolean));
  }

  option.setAttribute('part', 'option');
  option.dataset.index = String(d.index);
  option.dataset.value = String(d.value);
  option.dataset.smIndex = String(d.index);
  if (!option.hasAttribute('data-sm-selectable')) {
    option.toggleAttribute('data-sm-selectable', true);
  }
  const val = d.value;
  if (val != null) {
    option.dataset.smValue = String(val);
  }
}
