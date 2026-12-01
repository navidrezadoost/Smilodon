/**
 * W1-R10C — Popup geometry coordination ownership.
 *
 * Owns the *geometric coordination* that makes the dropdown render above its
 * stacked ancestors and chooses a bottom/top placement:
 *
 *   - dropdown placement resolution (config mode + viewport fit), and the
 *     `data-placement` attribute that reflects it,
 *   - stacking-context ancestor lifting/restoring (inline position/z-index
 *     promotion for open ancestors, with faithful restoration).
 *
 * This module is a geometry/DOM-presentation coordinator, NOT a popup state
 * authority. The engine owns open/closed state; `PopupPresentation` (R4B) owns
 * the popup's visual display lifecycle; `GuardedVirtualizationController` owns
 * the virtual window/spacers. This coordinator only decides *where/how* the
 * already-decided popup is stacked and placed, and it mutates only:
 *   - the dropdown's `data-placement` attribute,
 *   - the lifted ancestors' inline `position`/`zIndex` and marker attribute.
 *
 * It does NOT own:
 *   - open-selected scroll orchestration (`_scheduleOpenSelectedScroll`) —
 *     deeply entangled with component lifecycle timers, engine state
 *     (`isOpen`, selectedKeys), the render plan, and virtualization authority;
 *   - dropdown visibility/display (PopupPresentation R4B);
 *   - multi-select horizontal drag scroll (interaction execution);
 *   - `_scrollToSelected` / option-in-container scrolling (interaction
 *     execution against the render plan + virtualization).
 */

import type { DropdownPlacementConfig } from '../../config/global-config.js';

export type DropdownPlacement = 'bottom' | 'top';

interface LiftedAncestor {
  element: HTMLElement;
  position: string;
  zIndex: string;
  hadMarker: boolean;
}

const ANCESTOR_MARKER = 'data-smilodon-open-ancestor';
export const ANCESTOR_OPEN_Z_INDEX =
  'var(--select-ancestor-open-z-index, var(--select-host-open-z-index, var(--select-dropdown-z-index, 1000)))';

/**
 * Pure predicate: does this computed style establish a stacking context?
 * Exported so the rule set can be unit-tested without a live layout.
 */
export function createsStackingContext(style: Partial<CSSStyleDeclaration> & {
  backdropFilter?: string;
  contain?: string;
  willChange?: string;
}): boolean {
  if (style.position === 'fixed' || style.position === 'sticky') return true;
  if (style.zIndex !== 'auto' && style.zIndex !== undefined && style.position !== 'static') return true;
  if (style.opacity !== undefined && style.opacity !== '1') return true;
  if (style.transform !== undefined && style.transform !== 'none') return true;
  if (style.filter !== undefined && style.filter !== 'none') return true;
  if (style.backdropFilter && style.backdropFilter !== 'none') return true;
  if (style.perspective !== undefined && style.perspective !== 'none') return true;
  if (style.mixBlendMode !== undefined && style.mixBlendMode !== 'normal') return true;
  if (style.isolation === 'isolate') return true;
  const contain = style.contain ?? '';
  if (contain.includes('paint') || contain.includes('layout')) return true;
  const willChange = style.willChange ?? '';
  if (willChange.includes('transform') || willChange.includes('opacity') || willChange.includes('filter')) return true;
  return false;
}

export interface PlacementGeometry {
  /** The host container whose bottom edge is measured. */
  container: HTMLElement;
  /** The dropdown whose scrollHeight/maxHeight is measured. */
  dropdown: HTMLElement;
}

/**
 * Pure-ish placement resolution. Reads browser geometry (viewport height, rects,
 * computed max-height/scrollHeight) but holds no state.
 */
export function resolveDropdownPlacement(
  mode: DropdownPlacementConfig['mode'] | undefined,
  geometry: PlacementGeometry,
): DropdownPlacement {
  const placementMode = mode ?? 'bottom';
  if (placementMode === 'bottom' || placementMode === 'top') {
    return placementMode;
  }

  const hostRect = geometry.container.getBoundingClientRect();
  const availableBelow = window.innerHeight - hostRect.bottom;
  const computedDropdown = window.getComputedStyle(geometry.dropdown);
  const maxHeight = Number.parseFloat(computedDropdown.maxHeight || '0');
  const desiredHeight = Number.isFinite(maxHeight) && maxHeight > 0
    ? Math.min(geometry.dropdown.scrollHeight, maxHeight)
    : geometry.dropdown.scrollHeight;

  return availableBelow >= desiredHeight ? 'bottom' : 'top';
}

export interface PopupGeometryDeps {
  /** The host element whose ancestors form the stacking chain (the <enhanced-select>). */
  host: () => HTMLElement;
  /** The dropdown element that carries `data-placement`. */
  dropdown: () => HTMLElement;
  /** The host container whose bottom edge is measured for auto placement. */
  container: () => HTMLElement;
  /** Current placement config (read on demand). */
  placementMode: () => DropdownPlacementConfig['mode'] | undefined;
}

/**
 * Owns placement state + lifted-ancestor (stacking promotion) resource lifetime.
 */
export class PopupGeometryCoordinator {
  private resolvedPlacement: DropdownPlacement = 'bottom';
  private liftedAncestors: LiftedAncestor[] = [];

  constructor(private readonly deps: PopupGeometryDeps) {}

  /** The most recently resolved placement (bottom/top). */
  get placement(): DropdownPlacement {
    return this.resolvedPlacement;
  }

  /** Number of ancestors currently lifted (observable resource invariant). */
  get liftedCount(): number {
    return this.liftedAncestors.length;
  }

  /**
   * Resolve placement from the current config + geometry and reflect it on the
   * dropdown's `data-placement`. Returns the resolved placement.
   */
  syncPlacement(): DropdownPlacement {
    const dropdown = this.deps.dropdown();
    if (!dropdown) return this.resolvedPlacement;
    this.resolvedPlacement = resolveDropdownPlacement(this.deps.placementMode(), {
      container: this.deps.container(),
      dropdown,
    });
    dropdown.setAttribute('data-placement', this.resolvedPlacement);
    return this.resolvedPlacement;
  }

  /** Re-assert the last resolved placement attribute (used on close). */
  applyPlacementAttribute(): void {
    const dropdown = this.deps.dropdown();
    if (dropdown) dropdown.setAttribute('data-placement', this.resolvedPlacement);
  }

  /**
   * Lift stacking-context ancestors so the open dropdown escapes their clipping
   * contexts. Always restores any previously lifted set first. Mutates only
   * inline position/z-index + marker attribute; records originals for restore.
   */
  liftStackingAncestors(): void {
    this.restore();
    const host = this.deps.host();
    if (!host) return;

    let ancestor = host.parentElement;
    while (ancestor && ancestor !== document.body) {
      if (createsStackingContext(getComputedStyle(ancestor))) {
        const hadMarker = ancestor.hasAttribute(ANCESTOR_MARKER);
        this.liftedAncestors.push({
          element: ancestor,
          position: ancestor.style.position,
          zIndex: ancestor.style.zIndex,
          hadMarker,
        });

        if (getComputedStyle(ancestor).position === 'static') {
          ancestor.style.position = 'relative';
        }
        ancestor.style.zIndex = ANCESTOR_OPEN_Z_INDEX;
        ancestor.setAttribute(ANCESTOR_MARKER, 'true');
      }
      ancestor = ancestor.parentElement;
    }
  }

  /** Restore all lifted ancestors to their original inline styles/marker. */
  restore(): void {
    for (const lifted of this.liftedAncestors) {
      lifted.element.style.position = lifted.position;
      lifted.element.style.zIndex = lifted.zIndex;
      if (!lifted.hadMarker) {
        lifted.element.removeAttribute(ANCESTOR_MARKER);
      }
    }
    this.liftedAncestors = [];
  }
}
