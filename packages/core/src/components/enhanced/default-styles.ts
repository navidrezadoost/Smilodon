/**
 * Static default stylesheet for the enhanced-select web component.
 *
 * W1-R1 extraction: this module owns the immutable presentation data that was
 * previously embedded inline inside EnhancedSelect#_initializeStyles().
 *
 * Boundary rules (see W1-R1 evidence report):
 * - No browser-global access at evaluation time (pure string constant).
 * - No instance state, no custom-element registration, no EnhancedSelect dependency.
 * - No runtime CSS compilation or transformation.
 * - Must be imported *by* EnhancedSelect; nothing here may import EnhancedSelect or
 *   any framework adapter, engine state machine, DOM controller, or global config.
 *
 * The string below is byte-for-byte identical to the literal it replaced.
 * Parity is guarded by tests/enhanced-select-default-styles-parity.spec.ts.
 */

export const DEFAULT_ENHANCED_SELECT_STYLES = `
      /* ═══════════════════════════════════════════════════════════════════════════
         ELEGANT SELECT COMPONENT — Refined Design System
         Formal aesthetics with sophisticated microinteractions
       ═══════════════════════════════════════════════════════════════════════════ */

      @layer smilodon-input-content-fallback {
        .input-container.input-container--multi:not([data-multi-scroll-mode="horizontal"]) .input-content {
          padding-inline-end: var(--select-multi-input-end-gap, 12px);
        }
      }
      
      :host {
        --select-primary: #1a1a2e;
        --select-primary-light: #16213e;
        --select-accent: #0f3460;
        --select-accent-hover: #e94560;
        --select-surface: #ffffff;
        --select-surface-elevated: rgba(0, 0, 0, 0.04);
        --select-border: #e1e5eb;
        --select-border-focus: #0f3460;
        --select-text: #1a1a2e;
        --select-text-muted: #6b7280;
        --select-text-placeholder: #9ca3af;
        --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
        --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.08);
        --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.12);
        --select-shadow-focus: 0 0 0 3px rgba(15, 52, 96, 0.12);
        --select-radius-sm: 6px;
        --select-radius-md: 10px;
        --select-radius-lg: 14px;
        --select-transition-fast: 150ms cubic-bezier(0.4, 0, 0.2, 1);
        --select-transition-smooth: 250ms cubic-bezier(0.4, 0, 0.2, 1);
        --select-transition-bounce: 350ms cubic-bezier(0.34, 1.56, 0.64, 1);
        --select-badge-animation: badgeEnter 300ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        --select-badge-exit-from-opacity: 1;
        --select-badge-exit-from-transform: scale(1) translateY(0);
        --select-badge-exit-to-opacity: 0;
        --select-badge-exit-to-transform: scale(0.8) translateY(-4px);
        --select-badge-enter-from-opacity: 0;
        --select-badge-enter-from-transform: scale(0.8) translateY(-4px);
        --select-badge-enter-to-opacity: 1;
        --select-badge-enter-to-transform: scale(1) translateY(0);
        --select-badge-active-transform: scale(0.98);
        --select-badge-hover-transform: scale(1.02);
        --select-badge-letter-spacing: 0.01em;
        --select-badge-hover-shadow: var(--select-shadow-md), inset 0 1px 0 rgba(255, 255, 255, 0.15);
        --select-badge-remove-icon-size: 10px;
        --select-badge-remove-icon-color: currentColor;
        --select-badge-remove-icon-font-size: inherit;
        --select-badge-remove-icon-line-height: 1;
        --select-badge-remove-icon-transform: none;
        --select-badge-remove-icon-opacity: 1;
        --select-badge-remove-focus-outline: 2px solid rgba(255, 255, 255, 0.5);
        --select-badge-remove-focus-offset: 1px;
        --select-badge-remove-hover-transform: scale(1.15) rotate(90deg);
        --select-badge-remove-active-transform: scale(0.95) rotate(90deg);
        --select-input-hover-border: var(--select-border-focus);
        --select-input-hover-shadow: var(--select-shadow-sm), 0 0 0 1px rgba(15, 52, 96, 0.05);
        --select-input-font-weight: 450;
        --select-input-letter-spacing: 0.01em;
        --select-input-disabled-opacity: 0.6;
        --select-input-overflow-x: hidden;
        --select-input-align-items: center;
        --select-input-align-content: center;
        --select-input-align-self: center;
        --select-multi-input-max-height: 160px;
        --select-multi-input-overflow-x: hidden;
        --select-multi-input-overflow-y: auto;
        --select-multi-input-flex-wrap: wrap;
        --select-multi-input-align-content: flex-start;
        --select-multi-input-horizontal-height: var(--select-input-min-height, 48px);
        --select-multi-input-horizontal-input-flex: 0 0 var(--select-multi-input-min-width, 96px);
        --select-multi-input-horizontal-cursor: grab;
        --select-multi-input-horizontal-active-cursor: grabbing;
        --select-multi-input-end-gap: 12px;
        --select-multi-separator-inset-block: 10px;
        --select-multi-separator-height: auto;
        --select-multi-action-surface-bg: var(--select-input-bg, var(--select-surface));
        --select-multi-action-divider: 1px solid var(--select-border);
        --select-separator-width: 1px;
        --select-separator-inset-block: 10px;
        --select-separator-height: auto;
        --select-separator-display: block;
        --select-separator-opacity: 0.6;
        --select-separator-active-opacity: 1;
        --select-separator-position: var(--select-arrow-width, 42px);
        --select-separator-position-with-clear: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
        --select-separator-dark-bg: linear-gradient(
          to bottom,
          transparent 0%,
          var(--select-border) 20%,
          var(--select-border) 80%,
          transparent 100%
        );
        --select-arrow-open-transform: rotate(180deg);
        --select-clear-button-hover-transform: translateY(-50%) scale(1.1);
        --select-clear-button-active-transform: translateY(-50%) scale(0.95);
        --select-clear-button-focus-offset: 2px;
        --select-clear-icon-size: 14px;
        --select-dropdown-top: calc(100% + 6px);
        --select-dropdown-bottom: calc(100% + 6px);
        --select-dropdown-animation: dropdownEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
        --select-dropdown-exit-animation: dropdownExit 160ms cubic-bezier(0.4, 0, 1, 1) forwards;
        --select-dropdown-exit-from-opacity: 1;
        --select-dropdown-exit-from-transform: translateY(0) scale(1);
        --select-dropdown-exit-to-opacity: 0;
        --select-dropdown-exit-to-transform: translateY(-8px) scale(0.98);
        --select-dropdown-top-exit-to-transform: translateY(8px) scale(0.98);
        --select-dropdown-enter-from-opacity: 0;
        --select-dropdown-enter-from-transform: translateY(-8px) scale(0.98);
        --select-dropdown-enter-to-opacity: 1;
        --select-dropdown-enter-to-transform: translateY(0) scale(1);
        --select-dropdown-top-transform-origin: bottom center;
        --select-dropdown-top-enter-from-transform: translateY(8px) scale(0.98);
        --select-dropdown-padding: 6px;
        --select-dropdown-scroll-behavior: smooth;
        --select-dropdown-transform-origin: top center;
        --select-scrollbar-width: 6px;
        --select-scrollbar-thumb-radius: 3px;
        --select-option-hover-enabled: 1;
        --select-option-hover-transform: none;
        --select-option-font-weight: 450;
        --select-option-margin: 2px 0;
        --select-input-font-size: inherit;
        --select-input-font-weight: 400;
        --select-multi-container-padding: 6px;
        --select-input-font-size: inherit;
        --select-input-font-weight: 400;
        --select-multi-container-padding: 6px;
        --select-option-disabled-opacity: 0.5;
        --select-option-disabled-cursor: not-allowed;
        --select-option-active-outline: none;
        --select-option-active-outline-offset: -2px;
        --select-option-selected-active-bg: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)));
        --select-option-selected-active-color: var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent)));
        --select-option-selected-active-border: var(--select-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-border, none)));
        --select-option-selected-active-shadow: var(--select-option-active-shadow, none);
        --select-option-selected-active-transform: var(--select-option-active-transform, none);
        --select-option-selected-active-outline: none;
        --select-option-selected-active-outline-offset: -2px;
        --select-option-selected-indicator-display: block;
        --select-option-selected-indicator-width: 3px;
        --select-option-selected-indicator-height: 60%;
        --select-option-selected-indicator-bg: var(--select-accent);
        --select-option-selected-indicator-radius: 0 2px 2px 0;
        --select-option-selected-indicator-left: 0;
        --select-option-selected-indicator-top: 50%;
        --select-option-selected-indicator-transform: translateY(-50%);
        --select-option-selected-indicator-animation: selectedIndicator 200ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        --select-option-selected-indicator-from-height: 0;
        --select-option-selected-indicator-to-height: 60%;
        --select-option-selected-indicator-from-opacity: 0;
        --select-option-selected-indicator-to-opacity: 1;
        --select-option-pressed-transform: none;
        --select-option-selected-pressed-transform: none;
        --select-button-hover-transform: translateY(-1px);
        --select-button-active-transform: translateY(0) scale(0.98);
        --select-button-font-weight: 550;
        --select-button-letter-spacing: 0.02em;
        --select-spinner-animation: spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        --select-searching-spinner-active-color: var(--select-accent);
        --select-badge-remove-margin-left: 2px;
        --select-badge-remove-radius: 50%;
        --select-badge-remove-font-weight: 600;
        --select-empty-gap: 8px;
        --select-searching-gap: 8px;
        --select-searching-spinner-size: 24px;
        --select-searching-spinner-border: 2px solid var(--select-border);
        --select-searching-spinner-animation: var(--select-spinner-animation);
        --select-group-header-separator-margin-top: 0;
        --select-group-header-separator-padding-top: 0;
        --select-group-header-separator-border-top: none;
        --select-reduced-motion-duration: 0.01ms;
        --select-reduced-motion-iteration-count: 1;
        --select-high-contrast-indicator-width: 4px;
        --select-high-contrast-focus-outline-width: 3px;
        --select-high-contrast-focus-outline-color: Highlight;
        --select-touch-target-min-height: 44px;
        --select-badge-dark-bg: linear-gradient(135deg, var(--select-accent) 0%, #4f46e5 100%);
        --select-host-z-index: auto;
        --select-host-open-z-index: var(--select-dropdown-z-index, 1000);
        --select-ancestor-open-z-index: var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000));
        
        display: block;
        position: relative;
        z-index: var(--select-host-z-index, auto);
        width: var(--select-width, 100%);
        height: var(--select-height, auto);
        font-family: var(--select-font-family, inherit);
        font-size: var(--select-font-size, inherit);
        line-height: var(--select-line-height, inherit);
        color: var(--select-color, inherit);
      }

      :host([data-open="true"]) {
        z-index: var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000));
      }

      :host([dir="ltr"]) {
        direction: ltr;
      }

      :host([dir="rtl"]) {
        direction: rtl;
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Selection Badges — Refined pill design with elegant interactions
       ───────────────────────────────────────────────────────────────────────── */
      
      .selection-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--select-badge-gap, 6px);
        flex: 0 1 auto;
        width: var(--select-badge-width, auto);
        min-width: var(--select-badge-min-width, 0);
        height: var(--select-badge-height, auto);
        min-height: var(--select-badge-min-height, 26px);
        padding: var(--select-badge-padding, 4px 10px 4px 12px);
        margin: var(--select-badge-margin, 3px);
        background: var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%));
        color: var(--select-badge-color, #ffffff);
        border: var(--select-badge-border, none);
        border-radius: var(--select-badge-border-radius, 999px);
        box-shadow: var(--select-badge-shadow, var(--select-shadow-sm), inset 0 1px 0 rgba(255, 255, 255, 0.1));
        box-sizing: border-box;
        font-size: var(--select-badge-font-size, 0.8667em);
        font-weight: var(--select-badge-font-weight, 500);
        line-height: var(--select-badge-line-height, 1.2);
        letter-spacing: var(--select-badge-letter-spacing);
        max-width: var(--select-badge-max-width, 100%);
        overflow: hidden;
        transform: scale(1);
        transition: 
          transform var(--select-transition-bounce),
          box-shadow var(--select-transition-fast),
          background var(--select-transition-fast);
        animation: var(--select-badge-enter-animation, var(--select-badge-animation));
      }

      .selection-badge[data-motion="exiting"] {
        animation: var(--select-badge-exit-animation, none);
        pointer-events: none;
        transition: none;
      }
      
      @keyframes badgeEnter {
        0% {
          opacity: var(--select-badge-enter-from-opacity);
          transform: var(--select-badge-enter-from-transform);
        }
        100% {
          opacity: var(--select-badge-enter-to-opacity);
          transform: var(--select-badge-enter-to-transform);
        }
      }

      @keyframes badgeExit {
        0% {
          opacity: var(--select-badge-exit-from-opacity, 1);
          transform: var(--select-badge-exit-from-transform, scale(1) translateY(0));
        }
        100% {
          opacity: var(--select-badge-exit-to-opacity, 0);
          transform: var(--select-badge-exit-to-transform, scale(0.8) translateY(-4px));
        }
      }
      
      .selection-badge:hover {
        background: var(--select-badge-hover-bg, var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%)));
        color: var(--select-badge-hover-color, var(--select-badge-color, #ffffff));
        border: var(--select-badge-hover-border, var(--select-badge-border, none));
        box-shadow: var(--select-badge-hover-shadow);
        transform: var(--select-badge-hover-transform);
      }

      .selection-badge:active {
        background: var(--select-badge-active-bg, var(--select-badge-hover-bg, var(--select-badge-bg, linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%))));
        color: var(--select-badge-active-color, var(--select-badge-hover-color, var(--select-badge-color, #ffffff)));
        border: var(--select-badge-active-border, var(--select-badge-hover-border, var(--select-badge-border, none)));
        box-shadow: var(--select-badge-active-shadow, var(--select-badge-hover-shadow));
        transform: var(--select-badge-active-transform);
      }

      .selection-badge-label {
        display: block;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--select-badge-label-color, inherit);
        font-size: var(--select-badge-label-font-size, inherit);
        font-weight: var(--select-badge-label-font-weight, inherit);
        line-height: var(--select-badge-label-line-height, var(--select-badge-line-height, 1.2));
        letter-spacing: var(--select-badge-label-letter-spacing, inherit);
        text-align: var(--select-badge-label-text-align, start);
      }

      .badge-remove {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-size, 18px);
        height: var(--select-badge-remove-size, 18px);
        min-width: var(--select-badge-remove-min-width, var(--select-badge-remove-size, 18px));
        min-height: var(--select-badge-remove-min-height, var(--select-badge-remove-size, 18px));
        padding: 0;
        margin-left: var(--select-badge-remove-margin-left);
        background: var(--select-badge-remove-bg, rgba(255, 255, 255, 0.2));
        border: var(--select-badge-remove-border, none);
        border-radius: var(--select-badge-remove-radius);
        color: var(--select-badge-remove-color, #ffffff);
        font-size: var(--select-badge-remove-font-size, 0.7333em);
        font-weight: var(--select-badge-remove-font-weight);
        line-height: 1;
        cursor: pointer;
        flex: 0 0 auto;
        transition: 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          border-color var(--select-transition-fast),
          box-shadow var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }

      .badge-remove-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--select-badge-remove-icon-size, 10px);
        height: var(--select-badge-remove-icon-size, 10px);
        color: var(--select-badge-remove-icon-color, currentColor);
        font-size: var(--select-badge-remove-icon-font-size, inherit);
        line-height: var(--select-badge-remove-icon-line-height, 1);
        transform: var(--select-badge-remove-icon-transform, none);
        opacity: var(--select-badge-remove-icon-opacity, 1);
        pointer-events: none;
      }

      .badge-remove-icon > [data-smilodon-fallback-icon],
      .badge-remove-icon > [data-smilodon-react-icon-root] {
        display: contents;
      }

      .badge-remove-icon[data-smilodon-icon-owner="react"] > [data-smilodon-fallback-icon] {
        display: none;
      }

      .badge-remove-icon svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      
      .badge-remove:hover {
        background: var(--select-badge-remove-hover-bg, rgba(233, 69, 96, 0.9));
        color: var(--select-badge-remove-hover-color, var(--select-badge-remove-color, #ffffff));
        border: var(--select-badge-remove-hover-border, var(--select-badge-remove-border, none));
        box-shadow: var(--select-badge-remove-hover-shadow, none);
        transform: var(--select-badge-remove-hover-transform);
      }

      .badge-remove:focus-visible {
        outline: var(--select-badge-remove-focus-outline);
        outline-offset: var(--select-badge-remove-focus-offset);
      }
      
      .badge-remove:active {
        background: var(--select-badge-remove-active-bg, var(--select-badge-remove-hover-bg, rgba(233, 69, 96, 0.9)));
        color: var(--select-badge-remove-active-color, var(--select-badge-remove-hover-color, var(--select-badge-remove-color, #ffffff)));
        border: var(--select-badge-remove-active-border, var(--select-badge-remove-hover-border, var(--select-badge-remove-border, none)));
        box-shadow: var(--select-badge-remove-active-shadow, var(--select-badge-remove-hover-shadow, none));
        transform: var(--select-badge-remove-active-transform);
      }

      :host([dir="rtl"]) .badge-remove {
        margin-left: 0;
        margin-right: var(--select-badge-remove-margin-left);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Input Container — Sophisticated control shell
       ───────────��───────────────────────────────────────────────────────────── */
      
      .select-container {
        position: relative;
        width: 100%;
      }

      .selected-label-tooltip {
        position: fixed;
        z-index: 2147483000;
        box-sizing: border-box;
        width: max-content;
        max-width: min(24rem, calc(100vw - 16px));
        padding: 8px 10px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 6px;
        background: #18202e;
        color: #fff;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24);
        font: 500 13px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        white-space: normal;
        overflow-wrap: anywhere;
        pointer-events: auto;
        direction: inherit;
      }

      .selected-label-tooltip[hidden] {
        display: none;
      }
      
      .input-container {
        position: relative;
        width: 100%;
        display: flex;
        align-items: var(--select-input-align-items, center);
        flex-wrap: nowrap;
        justify-content: var(--select-input-justify-content, flex-start);
        gap: var(--select-input-gap, 6px);
        padding: var(--select-input-padding, 10px 52px 10px 14px);
        height: var(--select-input-height, auto);
        min-height: var(--select-input-min-height, 48px);
        max-height: var(--select-input-max-height, 160px);
        overflow: hidden;
        padding: var(--select-multi-container-padding, 6px);
        align-content: var(--select-input-align-content, center);
        text-align: var(--select-input-text-align, start);
        background: var(--select-input-bg, var(--select-surface));
        font-size: var(--select-input-font-size, inherit);
        font-weight: var(--select-input-font-weight, 400);
        font-weight: var(--select-input-font-weight, 400);
        border: var(--select-input-border, 1.5px solid var(--select-border));
        border-radius: var(--select-input-border-radius, var(--select-radius-md));
        box-shadow: var(--select-shadow-sm);
        box-sizing: border-box;
        transition: 
          border-color var(--select-transition-fast),
          box-shadow var(--select-transition-smooth),
          transform var(--select-transition-fast);
      }

      .input-content {
        position: relative;
        display: flex;
        flex: 1 1 auto;
        width: 100%;
        min-width: 0;
        min-height: 0;
        align-self: stretch;
        align-items: var(--select-input-align-items, center);
        align-content: var(--select-input-align-content, center);
        justify-content: var(--select-input-justify-content, flex-start);
        flex-wrap: nowrap;
        gap: var(--select-input-gap, 6px);
        overflow-x: var(--select-input-overflow-x, hidden);
        overflow-y: var(--select-input-overflow-y, hidden);
        scrollbar-width: thin;
        box-sizing: border-box;
        padding: var(--select-input-content-padding, revert-layer);
      }
      
      .input-container:hover {
        border-color: var(--select-input-hover-border);
        box-shadow: var(--select-input-hover-shadow);
      }

      .input-container.input-container--single {
        flex-wrap: nowrap;
        align-content: center;
      }

      .input-container.input-container--multi {
        max-height: var(--select-multi-input-max-height, var(--select-multi-input-max-height-config, var(--select-input-max-height, 160px)));
        --select-multi-action-area-width: var(--select-arrow-width, 42px);
      }

      .input-container.input-container--multi .input-content {
        flex: 1 1 calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        width: calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        max-width: calc(100% - var(--select-multi-action-area-width, var(--select-arrow-width, 42px)));
        flex-wrap: var(--select-multi-input-flex-wrap, var(--select-multi-input-flex-wrap-config, wrap));
        align-content: var(--select-multi-input-align-content, var(--select-multi-input-align-content-config, flex-start));
        overflow-x: var(--select-multi-input-overflow-x, var(--select-multi-input-overflow-x-config, hidden));
        overflow-y: var(--select-multi-input-overflow-y, var(--select-multi-input-overflow-y-config, auto));
      }

      .input-container.input-container--multi .input-content .selection-badge {
        flex: 0 0 auto;
      }

      .input-container.input-container--multi.has-clear-control .input-content {
        --select-multi-action-area-width: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
      }

      .input-container.input-container--multi::after {
        top: var(--select-multi-separator-inset-block, var(--select-separator-inset-block, 10px));
        bottom: var(--select-multi-separator-inset-block, var(--select-separator-inset-block, 10px));
        height: var(--select-multi-separator-height, auto);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] {
        align-items: stretch;
        height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        min-height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        max-height: var(--select-multi-input-horizontal-height, var(--select-input-min-height, 48px));
        overflow: hidden;
      }

      /* A fixed-height chip row cannot fit its badges if the RTL shell keeps
         the 10px block padding intended for the ordinary input. Keep arrow /
         clear-control inline reservations, but give horizontal badges the
         available block size in both directions. The dedicated token allows
         consumers to opt back into explicit block padding. */
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"],
      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"],
      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].has-clear-control {
        padding-block: var(--select-multi-input-horizontal-padding-block, 0px);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content {
        flex: 1 1 100%;
        width: 100%;
        max-width: 100%;
        min-height: 0;
        height: 100%;
        cursor: var(--select-multi-input-horizontal-cursor, grab);
        align-items: center;
        align-content: center;
        flex-wrap: nowrap;
        overflow-y: hidden;
        overscroll-behavior-x: contain;
        overscroll-behavior-y: none;
        padding: var(--select-input-content-padding, 0);
        scroll-padding-inline-end: var(--select-multi-action-area-width, var(--select-arrow-width, 42px));
      }

      :host([data-smilodon-arrow-in-flow]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content {
        flex: 1 1 auto;
        width: auto;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].has-clear-control .input-content {
        --select-multi-action-area-width: calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px));
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"]::after {
        display: none;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"].is-dragging-scroll .input-content {
        cursor: var(--select-multi-input-horizontal-active-cursor, grabbing);
        user-select: none;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .selection-badge {
        flex: 0 0 auto;
        margin-top: 0;
        margin-bottom: 0;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > .select-input,
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > input.select-input,
      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .input-content > .select-input[type="text"] {
        flex: var(--select-multi-input-horizontal-input-flex, 0 0 var(--select-multi-input-min-width, 96px));
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container {
        background: var(--select-multi-action-surface-bg, var(--select-input-bg, var(--select-surface)));
        border-left: var(--select-multi-action-divider, 1px solid var(--select-border));
        z-index: 4;
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container.with-clear-control {
        right: var(--select-arrow-right-with-clear, 34px);
      }

      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container {
        border-left: none;
        border-right: var(--select-multi-action-divider, 1px solid var(--select-border));
      }

      :host([dir="rtl"]) .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .dropdown-arrow-container.with-clear-control {
        right: auto;
        left: var(--select-arrow-right-with-clear, 34px);
      }

      .input-container.input-container--multi[data-multi-scroll-mode="horizontal"] .clear-control-button {
        background: var(--select-multi-action-surface-bg, var(--select-input-bg, var(--select-surface)));
        z-index: 4;
      }
      
      .input-container:focus-within {
        border-color: var(--select-input-focus-border, var(--select-border-focus));
        box-shadow: var(--select-shadow-focus), var(--select-shadow-sm);
      }
      
      /* Elegant separator line before arrow */
      .input-container::after {
        content: '';
        display: var(--select-separator-display, block);
        position: absolute;
        top: var(--select-separator-inset-block, 10px);
        bottom: var(--select-separator-inset-block, 10px);
        right: var(--select-separator-position, var(--select-arrow-width, 42px));
        width: var(--select-separator-width, 1px);
        height: var(--select-separator-height, auto);
        background: var(--select-separator-bg, linear-gradient(
          to bottom,
          transparent 0%,
          var(--select-border) 20%,
          var(--select-border) 80%,
          transparent 100%
        ));
        pointer-events: none;
        z-index: 1;
        opacity: var(--select-separator-opacity);
        transition: opacity var(--select-transition-fast);
      }
      
      .input-container:hover::after,
      .input-container:focus-within::after {
        opacity: var(--select-separator-active-opacity);
      }

      :host([dir="rtl"]) .input-container::after {
        right: auto;
        left: var(--select-separator-position, var(--select-arrow-width, 42px));
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dropdown Arrow — Smooth rotation with refined styling
       ───────────────────────────────────────────────────────────────────────── */
      
      .dropdown-arrow-container {
        position: var(--select-arrow-container-position, absolute);
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--select-arrow-width, var(--select-arrow-size, 42px));
        height: var(--select-arrow-height, var(--select-arrow-size, auto));
        padding: var(--select-dropdown-arrow-container-padding, 0);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        border-radius: var(--select-arrow-border-radius, 0 var(--select-radius-md) var(--select-radius-md) 0);
        z-index: 2;
        transition: background-color var(--select-transition-fast);
      }

      .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear, 10px 84px 10px 14px);
      }

      .input-container.has-clear-control::after {
        right: var(--select-separator-position-with-clear, calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px)));
      }

      .dropdown-arrow-container.with-clear-control {
        right: var(--select-arrow-right-with-clear, 34px);
      }

      :host([dir="rtl"]) .dropdown-arrow-container {
        right: auto;
        left: 0;
        border-radius: var(--select-arrow-border-radius-rtl, var(--select-radius-md) 0 0 var(--select-radius-md));
      }

      :host([dir="rtl"]) .input-container.has-clear-control::after {
        right: auto;
        left: var(--select-separator-position-with-clear, calc(var(--select-arrow-right-with-clear, 34px) + var(--select-arrow-width, 42px)));
      }

      :host([dir="rtl"]) .dropdown-arrow-container.with-clear-control {
        right: auto;
        left: var(--select-arrow-right-with-clear, 34px);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Clear Control — Minimal and elegant dismiss button
       ───────────────────────────────────────────────────────────────────────── */

      .clear-control-button {
        position: absolute;
        top: 50%;
        right: var(--select-clear-button-right, 8px);
        transform: translateY(-50%);
        width: var(--select-clear-button-size, 26px);
        height: var(--select-clear-button-size, 26px);
        border: var(--select-clear-button-border, none);
        border-radius: var(--select-clear-button-radius, 50%);
        background: var(--select-clear-button-bg, transparent);
        color: var(--select-clear-button-color, var(--select-text-muted));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 3;
        transition: 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }

      .clear-control-button:hover {
        background: var(--select-clear-button-hover-bg, rgba(233, 69, 96, 0.1));
        color: var(--select-clear-button-hover-color, var(--select-accent-hover));
        transform: var(--select-clear-button-hover-transform);
      }
      
      .clear-control-button:active {
        transform: var(--select-clear-button-active-transform);
      }

      .clear-control-button:focus-visible {
        outline: var(--select-clear-button-focus-outline, 2px solid var(--select-border-focus));
        outline-offset: var(--select-clear-button-focus-offset);
      }

      .clear-control-button[hidden] {
        display: none;
      }

      :host([dir="rtl"]) .clear-control-button {
        right: auto;
        left: var(--select-clear-button-right, 8px);
      }

      .clear-control-icon {
        width: var(--select-clear-icon-size);
        height: var(--select-clear-icon-size);
        pointer-events: none;
      }
      
      .clear-control-icon svg {
        width: 100%;
        height: 100%;
      }
      
      .dropdown-arrow-container:hover {
        background-color: var(--select-arrow-hover-bg, rgba(15, 52, 96, 0.05));
      }

      :host([data-custom-arrow="true"]) .dropdown-arrow-container:hover {
        background-color: var(--select-arrow-hover-bg, transparent);
      }
      
      .dropdown-arrow {
        width: var(--select-arrow-width, var(--select-arrow-size, 16px));
        height: var(--select-arrow-height, var(--select-arrow-size, 16px));
        color: var(--select-arrow-color, var(--select-text-muted));
        transition: 
          transform var(--select-transition-smooth),
          color var(--select-transition-fast);
        transform-origin: center;
      }
      
      .dropdown-arrow path {
        stroke-width: var(--select-arrow-stroke-width, 1.5);
      }
      
      .dropdown-arrow-container:hover .dropdown-arrow {
        color: var(--select-arrow-hover, var(--select-arrow-hover-color, #667eea));
      }
      
      .dropdown-arrow.open {
        transform: var(--select-arrow-open-transform);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Input Field — Clean text entry
       ───────────────────────────────────────────────────────────────────────── */
      
      .input-container > .select-input,
      input.select-input,
      .select-input[type="text"] {
        display: block;
        flex: 1 1 auto;
        width: var(--select-input-width, 100%);
        max-width: 100%;
        min-width: var(--select-input-min-width, 0);
        min-inline-size: 0;
        min-height: 0;
        padding: var(--select-input-field-padding, 0) !important;
        margin: 0 !important;
        border: 0 !important;
        font-size: var(--select-input-font-size, inherit);
        line-height: var(--select-input-line-height, 1.5);
        color: var(--select-input-color, var(--select-text));
        background: transparent !important;
        box-sizing: border-box;
        outline: none !important;
        font-weight: var(--select-input-font-weight);
        letter-spacing: var(--select-input-letter-spacing);
        font-family: var(--select-input-font-family, inherit);
        font-style: var(--select-input-font-style, normal);
        align-self: var(--select-input-align-self, center);
        appearance: none !important;
        -webkit-appearance: none !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: var(--select-input-text-align, inherit);
        white-space: nowrap;
      }
      
      .select-input::placeholder {
        color: var(--select-input-placeholder-color, var(--select-text-placeholder));
        font-weight: 400;
      }

      :host([dir="rtl"]) .input-container {
        padding: var(--select-input-padding-rtl, 10px 14px 10px 52px);
      }

      :host([dir="rtl"]) .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear-rtl, 10px 14px 10px 84px);
      }

      /* The RTL padding above reserves the absolute arrow action area. When the
         public position token moves the arrow into flex flow, the arrow itself
         occupies that area and the reservation must shrink to the content gap. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container {
        padding: var(--select-input-padding-rtl-flow, var(--select-input-padding-rtl, 10px 14px 10px 10px));
      }

      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.has-clear-control {
        padding: var(--select-input-padding-with-clear-rtl-flow, var(--select-input-padding-with-clear-rtl, 10px 14px 10px 14px));
      }

      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.has-clear-control::after {
        left: var(--select-separator-position-with-clear, calc(var(--select-clear-button-right, 8px) + var(--select-clear-button-size, 26px) + 8px + var(--select-arrow-width, 42px)));
      }

      /* Clear remains overlay-positioned. Reserve its physical RTL action
         width in the single-select flex flow so a static/relative arrow sits
         beside it instead of overlapping it. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .input-container.input-container--single.has-clear-control .dropdown-arrow-container.with-clear-control {
        margin-left: calc(var(--select-clear-button-size, 26px) + var(--select-clear-button-right, 8px));
      }

      /* The with-clear offset is for an absolute arrow. In flow, flex placement
         and the reserved action area already position it beside the clear button. */
      :host([data-smilodon-arrow-in-flow][dir="rtl"]) .dropdown-arrow-container.with-clear-control {
        left: 0;
        right: auto;
      }

      .input-container.input-container--multi > .select-input,
      .input-container.input-container--multi > input.select-input,
      .input-container.input-container--multi > .select-input[type="text"] {
        width: auto;
        min-width: var(--select-multi-input-min-width, 96px);
        flex: 1 0 var(--select-multi-input-min-width, 96px);
      }

      .input-container.input-container--single > .select-input,
      .input-container.input-container--single > input.select-input,
      .input-container.input-container--single > .select-input[type="text"] {
        width: var(--select-input-width, 100%);
        min-width: 0;
        flex: 1 1 auto;
      }
      
      .select-input:disabled {
        background-color: var(--select-disabled-bg, #f5f5f5);
        cursor: not-allowed;
        opacity: var(--select-input-disabled-opacity);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dropdown Panel — Elegant floating container
       ───────────────────────────────────────────────────────────────────────── */
      
      .select-dropdown {
        position: absolute;
        scroll-behavior: var(--select-dropdown-scroll-behavior);
        top: var(--select-dropdown-top);
        bottom: auto;
        left: 0;
        right: 0;
        max-height: var(--select-dropdown-max-height, 320px);
        overflow: hidden;
        box-sizing: border-box;
        background: var(--select-dropdown-bg, var(--select-surface));
        border:
          var(--select-dropdown-border-width, 1px)
          var(--select-dropdown-border-style, solid)
          var(--select-dropdown-border, var(--select-border));
        border-radius: var(--select-dropdown-border-radius, var(--select-radius-lg));
        box-shadow: var(--select-dropdown-shadow, var(--select-shadow-lg));
        z-index: var(--select-dropdown-z-index, 1000);
        transform-origin: var(--select-dropdown-transform-origin);
        animation: var(--select-dropdown-animation);
      }

      .select-dropdown[data-placement="top"] {
        top: auto;
        bottom: var(--select-dropdown-bottom, calc(100% + 6px));
        transform-origin: var(--select-dropdown-top-transform-origin, bottom center);
      }

      .select-dropdown[data-placement="top"] {
        --select-dropdown-enter-from-transform: var(--select-dropdown-top-enter-from-transform, translateY(8px) scale(0.98));
        --select-dropdown-exit-to-transform: var(--select-dropdown-top-exit-to-transform, translateY(8px) scale(0.98));
      }

      /* A closed popup stays visually mounted for exit, but cannot be interacted with. */
      .select-dropdown[data-motion="closing"] {
        animation: var(--select-dropdown-exit-animation);
        pointer-events: none;
      }

      @keyframes dropdownExit {
        from {
          opacity: var(--select-dropdown-exit-from-opacity);
          transform: var(--select-dropdown-exit-from-transform);
        }
        to {
          opacity: var(--select-dropdown-exit-to-opacity);
          transform: var(--select-dropdown-exit-to-transform);
        }
      }

      @keyframes dropdownEnter {
        0% {
          opacity: var(--select-dropdown-enter-from-opacity);
          transform: var(--select-dropdown-enter-from-transform);
        }
        100% {
          opacity: var(--select-dropdown-enter-to-opacity);
          transform: var(--select-dropdown-enter-to-transform);
        }
      }
      
      .options-container {
        position: relative;
        max-height: var(--select-options-max-height, 320px);
        overflow: auto;
        box-sizing: border-box;
        padding: var(--select-options-padding, var(--select-dropdown-padding, 6px));
        background: var(--select-options-bg, var(--select-dropdown-bg, var(--select-surface)));
        
        /* Custom scrollbar styling */
        scrollbar-width: thin;
        scrollbar-color: var(--select-border) transparent;
      }
      
      .options-container::-webkit-scrollbar {
        width: var(--select-scrollbar-width);
      }
      
      .options-container::-webkit-scrollbar-track {
        background: transparent;
      }
      
      .options-container::-webkit-scrollbar-thumb {
        background: var(--select-border);
        border-radius: var(--select-scrollbar-thumb-radius);
      }
      
      .options-container::-webkit-scrollbar-thumb:hover {
        background: var(--select-text-muted);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Group Headers — Refined section dividers
       ───────────────────────────────────────────────────────────────────────── */

      .group-header {
        padding: var(--select-group-header-padding, 10px 12px 8px 12px);
        margin: var(--select-group-header-margin, 0 calc(var(--select-options-padding, 6px) * -1));
        font-weight: var(--select-group-header-weight, 600);
        color: var(--select-group-header-color, var(--select-text-muted));
        background: var(--select-group-header-bg, #f3f4f6);
        text-align: var(--select-group-header-text-align, start);
        font-size: var(--select-group-header-font-size, 0.7333em);
        text-transform: var(--select-group-header-text-transform, uppercase);
        letter-spacing: var(--select-group-header-letter-spacing, 0.08em);
        position: var(--select-group-header-position, sticky);
        top: var(--select-group-header-top, calc(var(--select-options-padding, 6px) * -1));
        left: 0;
        right: 0;
        z-index: var(--select-group-header-z-index, 100);
        border: var(--select-group-header-border, none);
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(0, 0, 0, 0.08));
        border-radius: var(--select-group-header-border-radius, 0);
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.04));
        /* Force solid background to prevent option bleed-through */
        isolation: isolate;
      }
      
      .group-header:not(:first-child) {
        margin-top: calc(
          var(--select-group-header-separator-margin-top, 0px) +
          var(--select-group-header-separator-padding-top, 0px)
        );
        border-top: var(--select-group-header-separator-border-top);
      }

      /* ─────────────────────────────────────────────────────────────────────────
         Options — Elegant hover and selection states
       ───────────────────────────────────────────────────────────────────────── */

      .option {
        position: relative;
        z-index: var(--select-option-z-index, auto);
        padding: var(--select-option-padding, 10px 14px);
        cursor: pointer;
        color: var(--select-option-color, var(--select-text));
        background: var(--select-option-bg, transparent);
        border: var(--select-option-border, none);
        box-sizing: border-box;
        text-align: var(--select-option-text-align, start);
        transition: var(--select-option-transition, 
          background var(--select-transition-fast),
          color var(--select-transition-fast),
          outline-color var(--select-transition-fast),
          box-shadow var(--select-transition-fast)
        );
        user-select: none;
        font-size: var(--select-option-font-size, inherit);
        font-weight: var(--select-option-font-weight);
        line-height: var(--select-option-line-height, 1.5);
        border-radius: var(--select-option-border-radius, var(--select-radius-sm));
        margin: var(--select-option-margin);
      }

      .option:hover:not(.disabled):not(.smilodon-option--disabled),
      .option.smilodon-option--disabled-hoverable:hover {
        background: var(--select-option-hover-bg, var(--select-surface-elevated));
        /* Hover decoration must not resize or translate the pointer hit target. */
        outline: var(--select-option-hover-border, none);
        outline-offset: -1px;
        color: var(--select-option-hover-color, var(--select-text));
      }

      .option.selected {
        background: var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.08) 0%, rgba(15, 52, 96, 0.04) 100%));
        border: var(--select-option-selected-border, var(--select-option-border, none));
        color: var(--select-option-selected-color, var(--select-accent));
        font-weight: var(--select-option-selected-weight, 550);
      }
      
      .option.selected::before {
        content: var(--select-option-selected-indicator-content, '');
        display: var(--select-option-selected-indicator-display, block);
        position: absolute;
        left: var(--select-option-selected-indicator-left);
        top: var(--select-option-selected-indicator-top);
        transform: var(--select-option-selected-indicator-transform);
        width: var(--select-option-selected-indicator-width);
        height: var(--select-option-selected-indicator-height);
        background: var(--select-option-selected-indicator-bg);
        border-radius: var(--select-option-selected-indicator-radius);
        animation: var(--select-option-selected-indicator-animation);
      }

      :host([dir="rtl"]) .option.selected::before {
        left: auto;
        right: var(--select-option-selected-indicator-right, var(--select-option-selected-indicator-left));
        border-radius: var(--select-option-selected-indicator-radius-rtl, 2px 0 0 2px);
      }
      
      @keyframes selectedIndicator {
        0% {
          height: var(--select-option-selected-indicator-from-height);
          opacity: var(--select-option-selected-indicator-from-opacity);
        }
        100% {
          height: var(--select-option-selected-indicator-to-height);
          opacity: var(--select-option-selected-indicator-to-opacity);
        }
      }

      .option.selected:hover {
        background: var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)));
        outline: var(--select-option-selected-hover-border, var(--select-option-hover-border, none));
        outline-offset: -1px;
        color: var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent)));
      }

      .option.active:not(.selected):not(.disabled):not(.smilodon-option--disabled),
      .option.active.smilodon-option--disabled-focusable:not(.selected) {
        background: var(--select-option-active-bg, var(--select-surface-elevated));
        color: var(--select-option-active-color, var(--select-option-hover-color, var(--select-option-color, var(--select-text))));
        border: var(--select-option-active-border, var(--select-option-hover-border, var(--select-option-border, none)));
        outline: var(--select-option-active-outline, none);
        outline-offset: var(--select-option-active-outline-offset);
        box-shadow: var(--select-option-active-shadow, none);
        transform: var(--select-option-active-transform, none);
      }

      .option.selected.active:not(.disabled):not(.smilodon-option--disabled),
      .option.selected.active.smilodon-option--disabled-focusable {
        background: var(--select-option-selected-active-bg, var(--select-option-selected-hover-bg, var(--select-option-selected-bg, linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%))));
        color: var(--select-option-selected-active-color, var(--select-option-selected-hover-color, var(--select-option-selected-color, var(--select-accent))));
        border: var(--select-option-selected-active-border, var(--select-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-border, none))));
        outline: var(--select-option-selected-active-outline, var(--select-option-active-outline, none));
        outline-offset: var(--select-option-selected-active-outline-offset);
        box-shadow: var(--select-option-selected-active-shadow, var(--select-option-active-shadow, none));
        transform: var(--select-option-selected-active-transform, var(--select-option-active-transform, none));
      }

      .option.disabled,
      .option.smilodon-option--disabled {
        background: var(--select-option-disabled-bg, var(--select-option-bg, transparent));
        color: var(--select-option-disabled-color, var(--select-text-muted));
        border: var(--select-option-disabled-border, var(--select-option-border, none));
        opacity: var(--select-option-disabled-opacity, 0.5);
        cursor: var(--select-option-disabled-cursor, not-allowed);
        pointer-events: var(--select-option-disabled-pointer-events, auto);
      }

      .option.smilodon-option--disabled-interactive {
        pointer-events: auto;
      }

      .option:active:not(.selected):not(.disabled):not(.smilodon-option--disabled),
      .option.smilodon-option--disabled-selectable:active:not(.selected) {
        background: var(--select-option-pressed-bg, rgba(15, 52, 96, 0.08));
        transform: var(--select-option-pressed-transform);
      }

      .option.selected:active:not(.disabled):not(.smilodon-option--disabled),
      .option.selected.smilodon-option--disabled-selectable:active {
        transform: var(--select-option-selected-pressed-transform);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Load More & Busy States — Refined feedback indicators
       ───────────────────────────────────────────────────────────────────────── */
      
      .load-more-container {
        padding: var(--select-load-more-padding, 12px);
        text-align: center;
      }
      
      .load-more-button {
        padding: var(--select-button-padding, 10px 20px);
        border: var(--select-button-border, 1.5px solid var(--select-border));
        background: var(--select-button-bg, transparent);
        color: var(--select-button-color, var(--select-accent));
        border-radius: var(--select-button-border-radius, var(--select-radius-md));
        cursor: pointer;
        font-size: var(--select-button-font-size, 0.8667em);
        font-weight: var(--select-button-font-weight);
        letter-spacing: var(--select-button-letter-spacing);
        transition: 
          background var(--select-transition-fast),
          border-color var(--select-transition-fast),
          color var(--select-transition-fast),
          transform var(--select-transition-bounce);
      }
      
      .load-more-button:hover {
        background: var(--select-button-hover-bg, var(--select-accent));
        border-color: var(--select-accent);
        color: var(--select-button-hover-color, white);
        transform: var(--select-button-hover-transform);
      }
      
      .load-more-button:active {
        transform: var(--select-button-active-transform);
      }
      
      .load-more-button:disabled {
        opacity: var(--select-button-disabled-opacity, 0.5);
        cursor: not-allowed;
        transform: none;
      }
      
      .busy-bucket {
        display: flex;
        flex-direction: column;
        gap: var(--select-loader-gap, var(--select-busy-gap, 8px));
        padding: var(--select-loader-padding, var(--select-busy-padding, 20px));
        text-align: var(--select-loader-text-align, center);
        color: var(--select-loader-color, var(--select-busy-color, var(--select-text-muted)));
        background: var(--select-loader-bg, var(--select-busy-bg, transparent));
        font-size: var(--select-loader-font-size, var(--select-busy-font-size, 0.8667em));
        align-items: var(--select-loader-align-items, center);
        justify-content: var(--select-loader-justify-content, center);
      }

      .busy-icon {
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .busy-icon[hidden] {
        display: none;
      }

      .busy-message {
        text-align: center;
      }

      .busy-content[hidden] {
        display: none;
      }

      .busy-bucket--replace .busy-icon,
      .busy-bucket--replace .busy-message {
        display: none;
      }
      
      .spinner {
        display: inline-block;
        width: var(--select-spinner-size, 22px);
        height: var(--select-spinner-size, 22px);
        border: var(--select-spinner-border, 2px solid var(--select-border));
        border-top-color: var(--select-spinner-active-color, var(--select-accent));
        border-radius: 50%;
        animation: var(--select-spinner-animation);
      }
      
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      
      .empty-state {
        padding: var(--select-empty-padding, 32px 24px);
        text-align: center;
        color: var(--select-empty-color, var(--select-text-muted));
        font-size: var(--select-empty-font-size, 0.9333em);
        background: var(--select-empty-bg, transparent);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--select-empty-gap);
      }
      
      .searching-state {
        padding: var(--select-loader-padding, var(--select-searching-padding, 32px 24px));
        text-align: var(--select-loader-text-align, center);
        color: var(--select-loader-color, var(--select-searching-color, var(--select-accent)));
        font-size: var(--select-loader-font-size, var(--select-searching-font-size, 0.9333em));
        background: var(--select-loader-bg, var(--select-searching-bg, transparent));
        display: flex;
        flex-direction: column;
        align-items: var(--select-loader-align-items, center);
        justify-content: var(--select-loader-justify-content, center);
        gap: var(--select-loader-gap, var(--select-searching-gap, 8px));
      }
      
      .searching-spinner {
        display: inline-block;
        width: var(--select-searching-spinner-size);
        height: var(--select-searching-spinner-size);
        border: var(--select-searching-spinner-border);
        border-top-color: var(--select-searching-spinner-active-color);
        border-radius: 50%;
        animation: var(--select-searching-spinner-animation);
        flex: 0 0 auto;
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Error States — Clear visual feedback
       ───────────────────────────────────────────────────────────────────────── */
      
      .select-input[aria-invalid="true"] {
        border-color: var(--select-error-border, #e94560);
      }
      
      .select-input[aria-invalid="true"]:focus {
        border-color: var(--select-error-border, #e94560);
        box-shadow: 0 0 0 3px var(--select-error-shadow, rgba(233, 69, 96, 0.15));
      }
      
      /* ──────────────────────────────────────────────────��──────────────────────
         Accessibility — Reduced motion & High contrast
       ───────────────────────────────────────────────────────────────────────── */
      
      @media (prefers-reduced-motion: reduce) {
        *,
        *::before,
        *::after {
          animation-duration: var(--select-reduced-motion-duration) !important;
          animation-iteration-count: var(--select-reduced-motion-iteration-count) !important;
          transition-duration: var(--select-reduced-motion-duration) !important;
        }
        
        .dropdown-arrow.open {
          transform: var(--select-arrow-open-transform);
        }
      }
      
      @media (prefers-contrast: more) {
        .input-container:focus-within {
          outline: var(--select-high-contrast-focus-outline-width) solid var(--select-high-contrast-focus-outline-color);
          outline-offset: 2px;
        }
        
        .option.selected::before {
          width: var(--select-high-contrast-indicator-width);
        }
      }
      
      /* Touch targets (WCAG 2.5.5) */
      .load-more-button,
      select-option {
        min-height: var(--select-touch-target-min-height);
      }
      
      /* ─────────────────────────────────────────────────────────────────────────
         Dark Mode — Elegant dark theme
       ───────────────────────────────────────────────────────────────────────── */
      
      :host(.dark-mode),
      :host([dark-mode]),
      :host([darkmode]),
      :host([data-theme="dark"]),
      :host([theme="dark"]),
      :host-context(.dark-mode),
      :host-context(.dark),
      :host-context([dark-mode]),
      :host-context([darkmode]),
      :host-context([data-theme="dark"]),
      :host-context([theme="dark"]) {
        --select-primary: #e5e5e5;
        --select-primary-light: #2a2a3e;
        --select-accent: #6366f1;
        --select-accent-hover: #f43f5e;
        --select-surface: var(--select-dark-bg, #1a1a2e);
        --select-surface-elevated: #252540;
        --select-border: var(--select-dark-border, #3f3f5a);
        --select-border-focus: #6366f1;
        --select-text: var(--select-dark-text, #f5f5f5);
        --select-text-muted: #9ca3af;
        --select-text-placeholder: #6b7280;
        --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.2);
        --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.3);
        --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.4);
        --select-shadow-focus: 0 0 0 3px rgba(99, 102, 241, 0.25);

        --select-dropdown-bg: var(--select-dark-dropdown-bg, var(--select-surface));
        
        --select-arrow-color: var(--select-dark-arrow-color, #9ca3af);
        --select-arrow-hover-color: var(--select-dark-arrow-hover-color, #f5f5f5);
        --select-arrow-bg: var(--select-dark-arrow-bg, transparent);
        --select-arrow-hover-bg: var(--select-dark-arrow-hover-bg, rgba(156, 163, 175, 0.15));
        
        --select-separator-bg: var(--select-dark-separator-bg, var(--select-separator-dark-bg));
        --select-separator-width: var(--select-dark-separator-width, 1px);
        
        --select-badge-bg: var(--select-dark-badge-bg, rgba(99, 102, 241, 0.2));
        --select-badge-color: var(--select-dark-badge-color, #e0e7ff);
        --select-badge-border: var(--select-dark-badge-border, var(--select-badge-border, none));
        --select-badge-hover-border: var(--select-dark-badge-hover-border, var(--select-badge-hover-border, var(--select-badge-border, none)));
        --select-badge-active-border: var(--select-dark-badge-active-border, var(--select-badge-active-border, var(--select-badge-hover-border, var(--select-badge-border, none))));
        
        --select-group-header-bg: var(--select-group-header-dark-bg, #1a1a2e);
        --select-group-header-color: var(--select-group-header-dark-color, #9ca3af);
        
        --select-empty-color: var(--select-dark-empty-color, #9ca3af);
        
        --select-option-bg: var(--select-dark-option-bg, transparent);
        --select-option-color: var(--select-dark-option-color, var(--select-text));
        --select-option-border: var(--select-dark-option-border, none);
        --select-option-hover-bg: var(--select-dark-option-hover-bg, var(--select-surface-elevated));
        --select-option-hover-color: var(--select-dark-option-hover-color, var(--select-text));
        --select-option-hover-border: var(--select-dark-option-hover-border, var(--select-option-border, none));
        --select-option-selected-bg: var(--select-dark-option-selected-bg, linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(99, 102, 241, 0.08) 100%));
        --select-option-selected-color: var(--select-dark-option-selected-color, #a5b4fc);
        --select-option-selected-border: var(--select-dark-option-selected-border, var(--select-option-border, none));
        --select-option-selected-hover-bg: var(--select-dark-option-selected-hover-bg, var(--select-option-selected-bg));
        --select-option-selected-hover-color: var(--select-dark-option-selected-hover-color, var(--select-option-selected-color));
        --select-option-selected-hover-border: var(--select-dark-option-selected-hover-border, var(--select-option-selected-border, var(--select-option-hover-border, var(--select-option-border, none))));
      }

      :host(.dark-mode) .input-container,
      :host([dark-mode]) .input-container,
      :host([darkmode]) .input-container,
      :host([data-theme="dark"]) .input-container,
      :host([theme="dark"]) .input-container,
      :host-context(.dark-mode) .input-container,
      :host-context(.dark) .input-container,
      :host-context([dark-mode]) .input-container,
      :host-context([darkmode]) .input-container,
      :host-context([data-theme="dark"]) .input-container,
      :host-context([theme="dark"]) .input-container {
        background: var(--select-surface);
      }

      :host(.dark-mode) .input-container:hover,
      :host([dark-mode]) .input-container:hover,
      :host([darkmode]) .input-container:hover,
      :host([data-theme="dark"]) .input-container:hover,
      :host([theme="dark"]) .input-container:hover,
      :host-context(.dark-mode) .input-container:hover,
      :host-context(.dark) .input-container:hover,
      :host-context([dark-mode]) .input-container:hover,
      :host-context([darkmode]) .input-container:hover,
      :host-context([data-theme="dark"]) .input-container:hover,
      :host-context([theme="dark"]) .input-container:hover {
        border-color: var(--select-dark-input-hover-border, var(--select-input-hover-border, var(--select-dark-border-focus, var(--select-border-focus, #6366f1))));
        box-shadow: var(--select-dark-input-hover-shadow, var(--select-input-hover-shadow, var(--select-shadow-sm), 0 0 0 1px rgba(99, 102, 241, 0.12)));
      }

      :host(.dark-mode) .input-container:focus-within,
      :host([dark-mode]) .input-container:focus-within,
      :host([darkmode]) .input-container:focus-within,
      :host([data-theme="dark"]) .input-container:focus-within,
      :host([theme="dark"]) .input-container:focus-within,
      :host-context(.dark-mode) .input-container:focus-within,
      :host-context(.dark) .input-container:focus-within,
      :host-context([dark-mode]) .input-container:focus-within,
      :host-context([darkmode]) .input-container:focus-within,
      :host-context([data-theme="dark"]) .input-container:focus-within,
      :host-context([theme="dark"]) .input-container:focus-within {
        border-color: var(--select-dark-border-focus, var(--select-input-focus-border, var(--select-border-focus, #6366f1)));
        box-shadow: var(--select-dark-shadow-focus, var(--select-shadow-focus, 0 0 0 3px rgba(99, 102, 241, 0.25))), var(--select-shadow-sm);
      }

      :host(.dark-mode) .input-container::after,
      :host([dark-mode]) .input-container::after,
      :host([darkmode]) .input-container::after,
      :host([data-theme="dark"]) .input-container::after,
      :host([theme="dark"]) .input-container::after,
      :host-context(.dark-mode) .input-container::after,
      :host-context(.dark) .input-container::after,
      :host-context([dark-mode]) .input-container::after,
      :host-context([darkmode]) .input-container::after,
      :host-context([data-theme="dark"]) .input-container::after,
      :host-context([theme="dark"]) .input-container::after {
        background: var(--select-separator-dark-bg);
      }

      :host(.dark-mode) .select-dropdown,
      :host([dark-mode]) .select-dropdown,
      :host([darkmode]) .select-dropdown,
      :host([data-theme="dark"]) .select-dropdown,
      :host([theme="dark"]) .select-dropdown,
      :host-context(.dark-mode) .select-dropdown,
      :host-context(.dark) .select-dropdown,
      :host-context([dark-mode]) .select-dropdown,
      :host-context([darkmode]) .select-dropdown,
      :host-context([data-theme="dark"]) .select-dropdown,
      :host-context([theme="dark"]) .select-dropdown {
        background: var(--select-dropdown-bg, var(--select-surface));
      }

      :host(.dark-mode) .options-container,
      :host([dark-mode]) .options-container,
      :host([darkmode]) .options-container,
      :host([data-theme="dark"]) .options-container,
      :host([theme="dark"]) .options-container,
      :host-context(.dark-mode) .options-container,
      :host-context(.dark) .options-container,
      :host-context([dark-mode]) .options-container,
      :host-context([darkmode]) .options-container,
      :host-context([data-theme="dark"]) .options-container,
      :host-context([theme="dark"]) .options-container {
        background: var(--select-dropdown-bg, var(--select-surface));
        scrollbar-color: var(--select-border) transparent;
      }

      :host(.dark-mode) .selection-badge,
      :host([dark-mode]) .selection-badge,
      :host([darkmode]) .selection-badge,
      :host([data-theme="dark"]) .selection-badge,
      :host([theme="dark"]) .selection-badge,
      :host-context(.dark-mode) .selection-badge,
      :host-context(.dark) .selection-badge,
      :host-context([dark-mode]) .selection-badge,
      :host-context([darkmode]) .selection-badge,
      :host-context([data-theme="dark"]) .selection-badge,
      :host-context([theme="dark"]) .selection-badge {
        background: var(--select-dark-badge-bg, var(--select-badge-bg, var(--select-badge-dark-bg)));
        color: var(--select-dark-badge-color, var(--select-badge-color, #e0e7ff));
      }

      :host(.dark-mode) .group-header:not(:first-child),
      :host([dark-mode]) .group-header:not(:first-child),
      :host([darkmode]) .group-header:not(:first-child),
      :host([data-theme="dark"]) .group-header:not(:first-child),
      :host([theme="dark"]) .group-header:not(:first-child),
      :host-context(.dark-mode) .group-header:not(:first-child),
      :host-context(.dark) .group-header:not(:first-child),
      :host-context([dark-mode]) .group-header:not(:first-child),
      :host-context([darkmode]) .group-header:not(:first-child),
      :host-context([data-theme="dark"]) .group-header:not(:first-child),
      :host-context([theme="dark"]) .group-header:not(:first-child) {
        border-top-color: var(--select-border);
      }

      :host(.dark-mode) .group-header,
      :host([dark-mode]) .group-header,
      :host([darkmode]) .group-header,
      :host([data-theme="dark"]) .group-header,
      :host([theme="dark"]) .group-header,
      :host-context(.dark-mode) .group-header,
      :host-context(.dark) .group-header,
      :host-context([dark-mode]) .group-header,
      :host-context([darkmode]) .group-header,
      :host-context([data-theme="dark"]) .group-header,
      :host-context([theme="dark"]) .group-header {
        color: var(--select-dark-group-header-color, var(--select-group-header-color, inherit));
        background: var(--select-dark-group-header-bg, var(--select-group-header-bg, #1a1a2e));
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(255, 255, 255, 0.08));
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.3));
      }

      :host(.dark-mode) .group-header,
      :host([dark-mode]) .group-header,
      :host([darkmode]) .group-header,
      :host([data-theme="dark"]) .group-header,
      :host([theme="dark"]) .group-header {
        color: var(--select-dark-group-header-color, var(--select-group-header-dark-color, #9ca3af));
        background: var(--select-dark-group-header-bg, var(--select-group-header-dark-bg, #1a1a2e));
        border-bottom: var(--select-group-header-border-bottom, 1px solid rgba(255, 255, 255, 0.08));
        box-shadow: var(--select-group-header-shadow, 0 1px 2px rgba(0, 0, 0, 0.3));
      }

      :host(.dark-mode) .group-header:not(:first-child),
      :host([dark-mode]) .group-header:not(:first-child),
      :host([darkmode]) .group-header:not(:first-child),
      :host([data-theme="dark"]) .group-header:not(:first-child),
      :host([theme="dark"]) .group-header:not(:first-child) {
        border-top-color: var(--select-border);
      }

      :host(.dark-mode) .option.selected::before,
      :host([dark-mode]) .option.selected::before,
      :host([darkmode]) .option.selected::before,
      :host([data-theme="dark"]) .option.selected::before,
      :host([theme="dark"]) .option.selected::before,
      :host-context(.dark-mode) .option.selected::before,
      :host-context(.dark) .option.selected::before,
      :host-context([dark-mode]) .option.selected::before,
      :host-context([darkmode]) .option.selected::before,
      :host-context([data-theme="dark"]) .option.selected::before,
      :host-context([theme="dark"]) .option.selected::before {
        background: var(--select-accent);
      }
    `;
