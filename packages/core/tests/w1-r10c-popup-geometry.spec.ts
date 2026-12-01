import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import {
  PopupGeometryCoordinator,
  createsStackingContext,
  resolveDropdownPlacement,
} from '../src/components/enhanced/popup-geometry';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

describe('W1-R10C popup geometry — pure predicates', () => {
  describe('createsStackingContext', () => {
    it('treats a plain static auto element as not a stacking context', () => {
      expect(createsStackingContext({
        position: 'static', zIndex: 'auto', opacity: '1', transform: 'none',
        filter: 'none', perspective: 'none', mixBlendMode: 'normal',
        isolation: 'auto', contain: 'none', willChange: 'auto',
      })).toBe(false);
    });

    it('detects positioned z-indexed, opacity, transform, filter stacking contexts', () => {
      expect(createsStackingContext({ position: 'relative', zIndex: '5' })).toBe(true);
      expect(createsStackingContext({ position: 'static', opacity: '0.5' })).toBe(true);
      expect(createsStackingContext({ position: 'static', transform: 'scale(1)' })).toBe(true);
      expect(createsStackingContext({ position: 'static', filter: 'blur(1px)' })).toBe(true);
    });

    it('detects fixed/sticky, backdrop-filter, perspective, isolation, contain, will-change', () => {
      expect(createsStackingContext({ position: 'fixed' })).toBe(true);
      expect(createsStackingContext({ position: 'sticky' })).toBe(true);
      expect(createsStackingContext({ position: 'static', backdropFilter: 'blur(1px)' })).toBe(true);
      expect(createsStackingContext({ position: 'static', perspective: '100px' })).toBe(true);
      expect(createsStackingContext({ position: 'static', isolation: 'isolate' })).toBe(true);
      expect(createsStackingContext({ position: 'static', contain: 'paint' })).toBe(true);
      expect(createsStackingContext({ position: 'static', willChange: 'transform' })).toBe(true);
    });

    it('does not treat static auto z-index as a stacking context', () => {
      expect(createsStackingContext({ position: 'static', zIndex: '3' })).toBe(false);
    });
  });

  describe('resolveDropdownPlacement', () => {
    function geo(availBelow: number, scrollHeight: number, maxHeight = '0') {
      const container = { getBoundingClientRect: () => ({ bottom: window.innerHeight - availBelow }) } as unknown as HTMLElement;
      const dropdown = { scrollHeight, getBoundingClientRect: () => ({}) } as unknown as HTMLElement;
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ maxHeight } as unknown as CSSStyleDeclaration);
      return { container, dropdown };
    }

    it('honours explicit bottom/top modes without measuring', () => {
      expect(resolveDropdownPlacement('bottom', { container: {} as HTMLElement, dropdown: {} as HTMLElement })).toBe('bottom');
      expect(resolveDropdownPlacement('top', { container: {} as HTMLElement, dropdown: {} as HTMLElement })).toBe('top');
    });

    it('auto: bottom when enough room below, top when not', () => {
      expect(resolveDropdownPlacement('auto', geo(500, 200))).toBe('bottom');
      expect(resolveDropdownPlacement('auto', geo(50, 200))).toBe('top');
    });

    it('auto: clamps desired height by computed max-height', () => {
      // 200px room, scrollHeight 500 but maxHeight 100 -> fits (bottom).
      expect(resolveDropdownPlacement('auto', geo(200, 500, '100px'))).toBe('bottom');
    });

    afterEach(() => vi.restoreAllMocks());
  });
});

describe('W1-R10C popup geometry — PopupGeometryCoordinator unit', () => {
  const roots: HTMLElement[] = [];
  afterEach(() => roots.splice(0).forEach((r) => r.remove()));

  function buildStack() {
    // body > outer (creates context via transform) > inner (creates via zIndex) > host
    const outer = document.createElement('div');
    outer.style.transform = 'translateZ(0)';
    const inner = document.createElement('div');
    inner.style.position = 'relative';
    inner.style.zIndex = '3';
    const host = document.createElement('div');
    const dropdown = document.createElement('div');
    host.appendChild(dropdown);
    inner.appendChild(host);
    outer.appendChild(inner);
    document.body.appendChild(outer);
    roots.push(outer);
    return { outer, inner, host, dropdown };
  }

  it('lifts stacking-context ancestors and restores their original inline styles', () => {
    const { outer, inner, host, dropdown } = buildStack();
    const coord = new PopupGeometryCoordinator({
      host: () => host, dropdown: () => dropdown, container: () => host,
      placementMode: () => 'bottom',
    });
    coord.liftStackingAncestors();
    expect(coord.liftedCount).toBeGreaterThanOrEqual(2);
    expect(outer.hasAttribute('data-smilodon-open-ancestor')).toBe(true);
    expect(inner.hasAttribute('data-smilodon-open-ancestor')).toBe(true);
    // z-index promotion is unconditional; position promotion depends on the
    // browser-computed position (jsdom does not compute inline->computed).
    expect(outer.style.zIndex).toContain('var(--select-ancestor-open-z-index');
    expect(inner.style.position).toBe('relative'); // pre-existing inline retained
    expect(inner.style.zIndex).toContain('var(--select-ancestor-open-z-index');

    coord.restore();
    expect(coord.liftedCount).toBe(0);
    expect(outer.hasAttribute('data-smilodon-open-ancestor')).toBe(false);
    expect(outer.style.position).toBe('');
    expect(inner.style.zIndex).toBe('3');
  });

  it('promotes a static stacking-context ancestor to relative and restores it to static', () => {
    // Outer triggers a stacking context (transform) while its inline position is
    // explicitly "static". Lifting must promote it to "relative" so z-index can
    // take effect, then faithfully restore the original "static".
    const outer = document.createElement('div');
    outer.style.transform = 'translateZ(0)';
    outer.style.position = 'static';
    const host = document.createElement('div');
    const dropdown = document.createElement('div');
    host.appendChild(dropdown);
    outer.appendChild(host);
    document.body.appendChild(outer);
    roots.push(outer);

    // Confirm the environment reports the ancestor as a static stacking context.
    expect(getComputedStyle(outer).position).toBe('static');
    expect(createsStackingContext(getComputedStyle(outer))).toBe(true);

    const coord = new PopupGeometryCoordinator({
      host: () => host, dropdown: () => dropdown, container: () => host,
      placementMode: () => 'bottom',
    });
    coord.liftStackingAncestors();
    expect(coord.liftedCount).toBeGreaterThanOrEqual(1);
    expect(outer.style.position).toBe('relative');
    // Restoration returns the exact original inline position.
    coord.restore();
    expect(outer.style.position).toBe('static');
  });

  it('syncPlacement resolves and reflects data-placement on the dropdown', () => {
    const { host, dropdown } = buildStack();
    const coord = new PopupGeometryCoordinator({
      host: () => host, dropdown: () => dropdown, container: () => host,
      placementMode: () => 'top',
    });
    expect(coord.syncPlacement()).toBe('top');
    expect(dropdown.getAttribute('data-placement')).toBe('top');
    expect(coord.placement).toBe('top');
    // applyPlacementAttribute re-asserts the stored placement (used on close).
    dropdown.setAttribute('data-placement', 'stale');
    coord.applyPlacementAttribute();
    expect(dropdown.getAttribute('data-placement')).toBe('top');
  });
});

describe('W1-R10C popup geometry — component integration', () => {
  const selects: EnhancedSelect[] = [];
  afterEach(() => selects.splice(0).forEach((s) => s.remove()));

  async function createSelect(placement?: 'bottom' | 'top' | 'auto'): Promise<EnhancedSelect> {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    selects.push(select);
    select.updateConfig({ dropdownPlacement: placement ? { mode: placement } : undefined });
    select.setItems([{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]);
    document.body.appendChild(select);
    return select;
  }

  it('owns dropdown placement via the coordinator and reflects data-placement when open', async () => {
    const select = await createSelect('top');
    select.open();
    await Promise.resolve();
    const dropdown = (select as any)._dropdown as HTMLElement;
    expect(dropdown.getAttribute('data-placement')).toBe('top');
    expect((select as any)._popupGeometry).toBeInstanceOf(PopupGeometryCoordinator);
    // Placement state no longer lives as a component field.
    expect((select as any)._resolvedDropdownPlacement).toBeUndefined();
    expect((select as any)._liftedAncestors).toBeUndefined();
  });

  it('lifts stacking ancestors while open and restores them on close', async () => {
    const outer = document.createElement('div');
    outer.style.transform = 'translateZ(0)';
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    outer.appendChild(select);
    document.body.appendChild(outer);
    selects.push(select);
    select.updateConfig({});
    select.setItems([{ value: 'a', label: 'Alpha' }]);

    select.open();
    await Promise.resolve();
    expect((select as any)._popupGeometry.liftedCount).toBeGreaterThanOrEqual(1);
    expect(outer.hasAttribute('data-smilodon-open-ancestor')).toBe(true);

    select.close();
    await Promise.resolve();
    expect((select as any)._popupGeometry.liftedCount).toBe(0);
    expect(outer.hasAttribute('data-smilodon-open-ancestor')).toBe(false);
    outer.remove();
  });
});
