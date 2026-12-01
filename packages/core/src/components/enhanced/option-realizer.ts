/**
 * W1-R8 — Per-option realization.
 *
 * Single explicit owner of building a *single* option element during options
 * rendering: it decides between the custom-renderer path (delegating DOM
 * decoration to the `normalizeCustom` collaborator supplied by the component)
 * and the built-in `SelectOption` path (construction + `decorateBuiltInOption`
 * structural decoration + `optionRemove` event wiring), then appends the result
 * to the supplied target node.
 *
 * It owns NO selection identity, active identity, registry, engine, render plan,
 * scheduler or virtualization state. All such inputs are passed explicitly per
 * call (or via read-only accessors), so the realizer cannot reach component
 * state it does not own.
 *
 * Interaction model preserved: it never binds a native click listener. Click
 * toggling is delegated on the options container by the component; only the
 * `optionRemove` custom event is wired here (to the injected handler).
 */
import type { ClassMap, RendererHelpers } from '../../types.js';
import type { OptionRenderer as OptionRendererFn } from '../../renderers/contracts.js';
import { SelectOption } from '../select-option.js';
import { decorateBuiltInOption } from './dom-realizer.js';
import type { CustomOptionMeta } from './custom-option-realizer.js';

/** Inputs describing the single option being built. */
export interface SingleOptionInput {
  item: unknown;
  index: number;
  getValue: (item: any) => any;
  getLabel: (item: any) => string;
}

/**
 * Fully-resolved disabled-option behavior (all flags present). The component
 * resolves the (all-optional) config into this shape before handing it over,
 * matching what `SelectOption` and `CustomOptionMeta` consume.
 */
export interface ResolvedDisabledOptionBehavior {
  selectable: boolean;
  hoverable: boolean;
  focusable: boolean;
  closeOnClick: boolean;
}

/**
 * Read-only inputs the realizer needs from the component. Supplied as accessors
 * so the realizer reads current state without owning it.
 */
export interface OptionRealizerDeps {
  uniqueId: () => string;
  optionRenderer: () => OptionRendererFn | undefined;
  rendererHelpers: () => RendererHelpers;
  normalizeCustom: (element: HTMLElement | null | undefined, meta: CustomOptionMeta) => HTMLElement;
  disabledBehavior: () => ResolvedDisabledOptionBehavior;
  isSelected: (index: number) => boolean;
  isActive: (index: number) => boolean;
  classMap: () => ClassMap | undefined;
  direction: () => 'ltr' | 'rtl';
  classNames: () => {
    option?: string;
    selectedOption?: string;
    activeOption?: string;
    disabledOption?: string;
  } | undefined;
  showRemoveButton: () => boolean;
  removeButtonIcon: () => string | undefined;
  handleRemove: (index: number) => void;
}

/**
 * Builds single option elements (custom-renderer or built-in) into a target.
 */
export class OptionRealizer {
  constructor(private readonly deps: OptionRealizerDeps) {}

  /**
   * Build the option for `input` and append it to `target`. Returns the element
   * appended (custom-normalized HTMLElement or the built-in SelectOption).
   */
  renderSingle(
    input: SingleOptionInput,
    target: Node,
  ): HTMLElement {
    const { item, index, getValue, getLabel } = input;
    const isSelected = this.deps.isSelected(index);
    const isActive = this.deps.isActive(index);
    const isDisabled = Boolean((item as any)?.disabled);
    const uniqueId = this.deps.uniqueId();
    const optionId = `${uniqueId}-option-${index}`;

    const optionRenderer = this.deps.optionRenderer();
    if (optionRenderer) {
      const rendered = optionRenderer(item, index, this.deps.rendererHelpers());
      const optionElement = this.deps.normalizeCustom(rendered, {
        index,
        value: getValue(item),
        label: getLabel(item),
        selected: isSelected,
        active: isActive,
        disabled: isDisabled,
        disabledBehavior: this.deps.disabledBehavior(),
        id: optionId,
      });
      optionElement.setAttribute('dir', this.deps.direction());
      target.appendChild(optionElement);
      return optionElement;
    }

    const classNames = this.deps.classNames();
    const classMap = this.deps.classMap();
    const direction = this.deps.direction();
    const option = new SelectOption({
      item,
      index,
      id: optionId,
      selected: isSelected,
      disabled: isDisabled,
      disabledBehavior: this.deps.disabledBehavior(),
      active: isActive,
      getValue,
      getLabel,
      showRemoveButton: this.deps.showRemoveButton(),
      removeButtonIcon: this.deps.removeButtonIcon(),
      classMap,
      className: classNames?.option,
    });

    decorateBuiltInOption(option, {
      index,
      value: getValue(item),
      optionClassName: classNames?.option,
      selectedOptionClassName: classNames?.selectedOption,
      activeOptionClassName: classNames?.activeOption,
      disabledOptionClassName: classNames?.disabledOption,
      direction,
      selected: isSelected,
      active: isActive,
      disabled: isDisabled,
    });

    // Do NOT bind a native click listener here for SelectOption elements.
    // Like custom rendered options, they are fully handled by the
    // `handleOptionEvent` delegator on the options container. Adding this
    // listener causes the double-click toggle bug since both fire on selection.
    option.addEventListener('optionRemove', (event: Event) => {
      const detail = (event as CustomEvent).detail as { index?: number } | undefined;
      const targetIndex = detail?.index ?? index;
      this.deps.handleRemove(targetIndex);
    });

    target.appendChild(option);

    if (option instanceof SelectOption) {
      option.ensureRendered();
    }
    return option;
  }
}
