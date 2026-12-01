/**
 * W1-R10A — Component structure & DOM reference ownership.
 *
 * Narrow browser-platform boundary that owns the *static structural* skeleton of
 * the EnhancedSelect shadow DOM and the acquisition of the structural element
 * references. It is the sole constructor of:
 *
 *   - the container / input-container / input-content / input hierarchy,
 *   - the dropdown + options container,
 *   - the selected-label tooltip + its offscreen text-measure element,
 *   - the arrow container (with its slotchange semantics),
 *   - the clear control button + icon,
 *   - the offscreen live region and error description,
 *   - the local stylesheet injection.
 *
 * It owns ONLY element construction, the fixed assembly order, the `aria-owns`
 * relationship, and the stylesheet insertion. It returns a typed
 * `StructuralRefs` contract so the component keeps a *single authoritative*
 * reference to each element (no duplicated query/creation).
 *
 * It explicitly does NOT own:
 *   - configuration/state reconciliation of those elements (config-classes,
 *     multi-select sizing, clear-control visibility) — those are behavioural and
 *     stay in the component (`_syncInputContainerMode`, `_syncClearControlState`,
 *     etc.),
 *   - option realization (OptionRealizer) or group headers (dom-realizer),
 *   - popup visual lifecycle (PopupPresentation),
 *   - virtualization spacers/window (GuardedVirtualizationController),
 *   - style *mirroring* (GlobalStyleMirroring) — only the local stylesheet is
 *     injected here.
 *
 * The module never receives the EnhancedSelect instance; every input is an
 * explicit construction primitive, following the `dom-realizer.ts` precedent.
 */

/** The structural presentation config the skeleton is built from. */
export interface StructureBuildConfig {
  uniqueId: string;
  placeholder?: string;
  enabled?: boolean;
  searchable?: boolean;
  styles: {
    container?: Record<string, unknown>;
    input?: Record<string, unknown>;
    dropdown?: Record<string, unknown>;
    classNames?: {
      container?: string;
      input?: string;
      dropdown?: string;
    };
  };
  clearControl: {
    icon?: string;
    ariaLabel?: string;
  };
}

/** Mutable lookup bag used only while assembling before handing back typed refs. */
interface StructureParts {
  container: HTMLElement;
  inputContainer: HTMLElement;
  inputContent: HTMLElement;
  input: HTMLInputElement;
  selectedLabelTooltip: HTMLDivElement;
  selectedLabelTooltipTextMeasure: HTMLSpanElement;
  arrowContainer: HTMLElement;
  clearControl: HTMLButtonElement;
  clearControlIcon: HTMLElement;
  dropdown: HTMLElement;
  optionsContainer: HTMLElement;
  liveRegion: HTMLElement;
  errorDescription: HTMLElement;
}

/** Typed, authoritative structural references returned to the component. */
export interface StructuralRefs {
  readonly container: HTMLElement;
  readonly inputContainer: HTMLElement;
  readonly inputContent: HTMLElement;
  readonly input: HTMLInputElement;
  readonly selectedLabelTooltip: HTMLDivElement;
  readonly selectedLabelTooltipTextMeasure: HTMLSpanElement;
  readonly arrowContainer: HTMLElement;
  readonly clearControl: HTMLButtonElement;
  readonly clearControlIcon: HTMLElement;
  readonly dropdown: HTMLElement;
  readonly optionsContainer: HTMLElement;
  readonly liveRegion: HTMLElement;
  readonly errorDescription: HTMLElement;
}

/**
 * Callback the arrow container uses on `slotchange` to reflect custom-arrow
 * presence as a host-level marker attribute. Kept as an explicit injected
 * callback so the structure module never touches the host element directly.
 */
export type OnArrowSlotChange = (hasCustomArrow: boolean) => void;

/** Shell-like input style keys routed to `.input-container` (single control look). */
const INPUT_SHELL_STYLE_KEYS = [
  'background',
  'backgroundColor',
  'border',
  'borderColor',
  'borderStyle',
  'borderWidth',
  'borderRadius',
  'boxShadow',
  'padding',
  'height',
  'minHeight',
  'maxHeight',
] as const;

const OFFSCREEN_STYLE =
  'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0;';

/**
 * Build the static component structure. Pure construction: deterministic given
 * the config, no reconciliation, no state, no engine access.
 */
export function buildStructure(
  config: StructureBuildConfig,
  onArrowSlotChange: OnArrowSlotChange,
  mirroredStylesScopeClass: string,
): StructuralRefs {
  const parts = {} as StructureParts;

  parts.container = createContainer(config);
  parts.inputContainer = createInputContainer(config);
  parts.inputContent = createInputContent();
  parts.input = createInput(config);
  parts.selectedLabelTooltip = createSelectedLabelTooltip(config.uniqueId);
  parts.selectedLabelTooltipTextMeasure = createSelectedLabelTooltipTextMeasure();
  parts.arrowContainer = createArrowContainer(onArrowSlotChange);
  parts.clearControl = createClearControl(config);
  parts.clearControlIcon = parts.clearControl.querySelector(
    '.clear-control-icon',
  ) as HTMLElement;
  parts.dropdown = createDropdown(config);
  parts.optionsContainer = createOptionsContainer(mirroredStylesScopeClass);
  parts.liveRegion = createLiveRegion();
  parts.errorDescription = createErrorDescription(config.uniqueId);

  return parts;
}

/**
 * Assemble the created structure into its fixed shadow hierarchy and wire the
 * listbox `aria-owns` relationship. Separated from construction so the caller
 * can interleave the stylesheet injection (which must precede assembly) without
 * the structure module owning style config.
 */
export function assembleStructure(
  shadow: ShadowRoot,
  refs: StructuralRefs,
  uniqueId: string,
): void {
  refs.inputContent.appendChild(refs.input);
  refs.inputContainer.appendChild(refs.inputContent);
  refs.inputContainer.appendChild(refs.clearControl);
  refs.inputContainer.appendChild(refs.arrowContainer);

  refs.container.appendChild(refs.inputContainer);

  refs.dropdown.appendChild(refs.optionsContainer);
  refs.container.appendChild(refs.dropdown);

  shadow.appendChild(refs.container);
  shadow.appendChild(refs.liveRegion);
  shadow.appendChild(refs.errorDescription);
  shadow.appendChild(refs.selectedLabelTooltip);
  shadow.appendChild(refs.selectedLabelTooltipTextMeasure);

  // Set the listbox id contract and the input → listbox ownership relationship.
  const listboxId = `${uniqueId}-listbox`;
  refs.dropdown.id = listboxId;
  refs.input.setAttribute('aria-owns', listboxId);
}

function createContainer(config: StructureBuildConfig): HTMLElement {
  const container = document.createElement('div');
  container.className = 'select-container';

  if (config.styles.classNames?.container) {
    container.className += ' ' + config.styles.classNames.container;
  }

  if (config.styles.container) {
    Object.assign(container.style, config.styles.container);
  }

  return container;
}

function createInputContainer(config: StructureBuildConfig): HTMLElement {
  const container = document.createElement('div');
  container.className = 'input-container';
  container.setAttribute('part', 'button');

  const inputStyles = config.styles.input;
  if (inputStyles && !config.styles.container) {
    for (const key of INPUT_SHELL_STYLE_KEYS) {
      const value = (inputStyles as Record<string, unknown>)[key];
      if (value != null && value !== '') {
        (container.style as unknown as Record<string, unknown>)[key] = value;
      }
    }
  }

  return container;
}

function createInputContent(): HTMLElement {
  const content = document.createElement('div');
  content.className = 'input-content';
  return content;
}

function createInput(config: StructureBuildConfig): HTMLInputElement {
  const input = document.createElement('input');
  input.setAttribute('part', 'input');
  input.type = 'text';
  input.className = 'select-input';
  input.id = `${config.uniqueId}-input`;
  input.placeholder = config.placeholder || 'Select an option...';
  input.disabled = !config.enabled;
  input.readOnly = !config.searchable;

  // Direct inline reset so the input is only the writable text layer; the
  // `.input-container` remains the sole visible control shell.
  input.style.all = 'unset';
  input.style.display = 'block';
  input.style.flex = '1 1 auto';
  input.style.width = '100%';
  input.style.maxWidth = '100%';
  input.style.minWidth = '0';
  input.style.minInlineSize = '0';
  input.style.minHeight = '0';
  input.style.padding = '0';
  input.style.margin = '0';
  input.style.border = '0';
  input.style.background = 'transparent';
  input.style.boxSizing = 'border-box';
  input.style.outline = 'none';
  input.style.font = 'inherit';
  input.style.fontFamily = 'inherit';
  input.style.lineHeight = 'inherit';
  input.style.color = 'inherit';
  input.style.alignSelf = 'center';
  input.style.appearance = 'none';
  input.style.webkitAppearance = 'none';
  input.style.boxShadow = 'none';
  input.style.borderRadius = '0';
  input.style.overflow = 'hidden';
  input.style.textOverflow = 'ellipsis';
  input.style.whiteSpace = 'nowrap';
  input.style.cursor = config.searchable ? 'text' : 'default';

  // Update readonly when input is focused if searchable.
  input.addEventListener('focus', () => {
    if (config.searchable) {
      input.readOnly = false;
    }
  });

  if (config.styles.classNames?.input) {
    input.className += ' ' + config.styles.classNames.input;
  }

  if (config.styles.input) {
    const inputStyles = { ...config.styles.input } as Partial<CSSStyleDeclaration> &
      Record<string, unknown>;

    // Route shell-like styling to .input-container so the control appears as a
    // single styled input instead of two visually separate layers.
    delete inputStyles.background;
    delete inputStyles.backgroundColor;
    delete inputStyles.border;
    delete inputStyles.borderColor;
    delete inputStyles.borderStyle;
    delete inputStyles.borderWidth;
    delete inputStyles.borderRadius;
    delete inputStyles.boxShadow;
    delete inputStyles.padding;
    delete inputStyles.height;
    delete inputStyles.minHeight;
    delete inputStyles.maxHeight;

    Object.assign(input.style, inputStyles);
  }

  input.setAttribute('aria-haspopup', 'listbox');
  return input;
}

function createSelectedLabelTooltip(uniqueId: string): HTMLDivElement {
  const tooltip = document.createElement('div');
  tooltip.id = `${uniqueId}-selected-label-tooltip`;
  tooltip.className = 'selected-label-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  return tooltip;
}

function createSelectedLabelTooltipTextMeasure(): HTMLSpanElement {
  const measure = document.createElement('span');
  measure.setAttribute('aria-hidden', 'true');
  measure.dataset.selectInternal = 'tooltip-measure';
  measure.style.cssText = [
    'all: initial',
    'position: fixed',
    'left: -100000px',
    'top: 0',
    'display: inline-block',
    'width: max-content',
    'height: auto',
    'padding: 0',
    'margin: 0',
    'border: 0',
    'white-space: pre',
    'visibility: hidden',
    'pointer-events: none',
  ].join(';');
  return measure;
}

function createArrowContainer(onArrowSlotChange: OnArrowSlotChange): HTMLElement {
  const container = document.createElement('div');
  container.className = 'dropdown-arrow-container';
  container.innerHTML = `
      <slot name="arrow">
        <svg class="dropdown-arrow" part="arrow" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </slot>
    `;
  const slot = container.querySelector<HTMLSlotElement>('slot[name="arrow"]');
  slot?.addEventListener('slotchange', () => {
    // Do not flatten: flattening can expose the built-in SVG fallback as an
    // assigned element after the last custom arrow is removed.
    onArrowSlotChange(slot.assignedElements().length > 0);
  });
  return container;
}

function createClearControl(config: StructureBuildConfig): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'clear-control-button';
  button.setAttribute('part', 'clear-button');

  const icon = document.createElement('span');
  icon.className = 'clear-control-icon';
  icon.setAttribute('part', 'clear-icon');

  // Use config icon if provided, otherwise default SVG.
  if (config.clearControl.icon) {
    icon.textContent = config.clearControl.icon;
  } else {
    icon.innerHTML = `<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 4L4 12M4 4L12 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  button.setAttribute(
    'aria-label',
    config.clearControl.ariaLabel || 'Clear selection and search',
  );
  button.appendChild(icon);
  return button;
}

function createDropdown(config: StructureBuildConfig): HTMLElement {
  const dropdown = document.createElement('div');
  dropdown.className = 'select-dropdown';
  dropdown.setAttribute('part', 'listbox');
  dropdown.style.display = 'none';

  if (config.styles.classNames?.dropdown) {
    dropdown.className += ' ' + config.styles.classNames.dropdown;
  }

  return dropdown;
}

function createOptionsContainer(mirroredStylesScopeClass: string): HTMLElement {
  const container = document.createElement('div');
  container.className = `options-container ${mirroredStylesScopeClass}`;
  return container;
}

function createLiveRegion(): HTMLElement {
  const liveRegion = document.createElement('div');
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');
  liveRegion.style.cssText = OFFSCREEN_STYLE;
  return liveRegion;
}

function createErrorDescription(uniqueId: string): HTMLElement {
  const description = document.createElement('div');
  description.id = `${uniqueId}-error`;
  description.style.cssText = OFFSCREEN_STYLE;
  return description;
}
