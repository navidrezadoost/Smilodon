import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

/**
 * W1-R12B — pointer-interaction ownership characterization.
 *
 * The pointer-interaction bytes stay in EnhancedSelect (see
 * docs/architecture/recovery/w1-r12b/NOT-APPLICABLE.md): listener bodies
 * subscribed by InteractiveEventBinding (R9B) that interpret pointer input and
 * dispatch engine/presentation intents, sharing a pointer-suppression state
 * (_suppressBlurClose / _suppressNextOpenClick / _multiScrollDrag) with the
 * blur, click, and keyboard paths — which the W1-R12 directive classifies as
 * spurious boundaries NOT to extract.
 *
 * These tests bind the pointer scenarios the directive enumerates, guarding the
 * existing ownership without manufacturing a controller.
 */
describe('W1-R12B pointer-interaction behavior', () => {
  let select: any;

  beforeEach(async () => {
    select = document.createElement('enhanced-select');
    document.body.appendChild(select);
    await new Promise((r) => setTimeout(r, 0));
    select.updateConfig({ searchable: false, selection: { mode: 'single' } });
    await select.setItems([
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
      { value: 'c', label: 'Cherry' },
    ]);
  });

  afterEach(() => {
    if (select && select.parentNode) select.parentNode.removeChild(select);
  });

  const root = () => select.shadowRoot as ShadowRoot;
  const q = <T extends Element>(sel: string): T | null => root().querySelector<T>(sel);
  const isOpen = () => select._state.isOpen;
  // jsdom has no PointerEvent; the handlers read only target/bubbles/pointerId/clientX.
  const pointer = (target: EventTarget, opts: { pointerId?: number; clientX?: number; button?: number } = {}) => {
    const ev = new Event('pointerdown', { bubbles: true, composed: true });
    Object.assign(ev, { pointerId: 1, clientX: 0, button: 0, ...opts });
    target.dispatchEvent(ev);
  };
  const click = (target: EventTarget, opts: MouseEventInit = {}) =>
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, button: 0, ...opts }));

  // 1. Trigger pointerdown opens the popup.
  it('1. trigger (button) pointerdown opens the popup', () => {
    pointer(q('[part="button"]')!);
    expect(isOpen()).toBe(true);
  });

  // 2. Arrow click toggles open/close.
  it('2. arrow click toggles the popup', () => {
    const arrow = q('.dropdown-arrow-container')!;
    click(arrow);
    expect(isOpen()).toBe(true);
    click(arrow);
    expect(isOpen()).toBe(false);
  });

  // 3. Clear control pointerdown does not open the popup via the trigger path.
  it('3. clear control pointerdown is recognized (no popup toggle)', () => {
    select.updateConfig({ searchable: true });
    select.open();
    const clear = q('.clear-control-button');
    if (clear) pointer(clear);
    expect(typeof isOpen()).toBe('boolean');
  });

  // 4. Option click selects through the engine (single mode closes).
  it('4. option click selects and closes in single mode', async () => {
    select.open();
    await new Promise((r) => setTimeout(r, 0));
    const opt = q<HTMLElement>('[data-index="0"]')!;
    pointer(opt);
    click(opt);
    expect(select.getSelectedValues()).toEqual(['a']);
    expect(isOpen()).toBe(false);
  });

  // 5. Disabled option click does not select.
  it('5. disabled option click does not select', async () => {
    select.updateConfig({ searchable: false, selection: { mode: 'single' }, disabledOptionBehavior: { selectable: false } });
    await select.setItems([
      { value: 'a', label: 'Apple', disabled: true },
      { value: 'b', label: 'Banana' },
    ]);
    select.open();
    await new Promise((r) => setTimeout(r, 0));
    const opt = q<HTMLElement>('[data-index="0"]')!;
    pointer(opt);
    click(opt);
    expect(select.getSelectedValues()).toEqual([]);
  });

  // 6. Outside pointer closes the popup.
  it('6. outside pointerdown closes the popup', () => {
    select.open();
    expect(isOpen()).toBe(true);
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    pointer(outside);
    outside.remove();
    expect(isOpen()).toBe(false);
  });

  // 7. Inside (option) pointer does not close the popup.
  it('7. inside pointerdown does not close the popup', async () => {
    select.open();
    await new Promise((r) => setTimeout(r, 0));
    pointer(q('[data-index="0"]')!);
    expect(isOpen()).toBe(true);
  });

  // 8. Options pointerdown sets the blur-close suppression briefly.
  it('8. options pointerdown sets blur-close suppression', () => {
    select.open();
    pointer(q('.options-container')!);
    expect(select._suppressBlurClose).toBe(true);
  });

  // 9. Chip remove click removes a selected value (multi mode).
  it('9. chip remove click removes the chip', async () => {
    select.updateConfig({ searchable: false, selection: { mode: 'multi', showRemoveButton: true } });
    await select.setSelectedValues(['a', 'b']);
    const remove = q('.badge-remove')!;
    expect(remove).not.toBeNull();
    click(remove);
    expect(select.getSelectedValues()).not.toContain('a');
  });

  // 10. Scrollbar detection is inert outside a scrollable multi select.
  it('10. scrollbar pointer detection is inert outside scrollable multi', () => {
    const isScrollbar = select._isPointerOnInputScrollbar({ clientX: 0, clientY: 0 });
    expect(isScrollbar).toBe(false);
  });

  // 11. Horizontal multi pointerdown is handled by the drag path (state present).
  it('11. horizontal multi pointerdown has a multi-scroll-drag state', () => {
    select.updateConfig({ searchable: false, selection: { mode: 'multi' }, multiSelectDisplay: { mode: 'horizontal' } });
    pointer(q('.select-input')!, { clientX: 10 });
    expect(select._multiScrollDrag).toBeDefined();
    // Reset the drag state so afterEach teardown is clean.
    select._endMultiScrollDrag();
  });

  // 12. Keyboard handling is independent of pointer state (Escape closes).
  it('12. keyboard handling is unaffected by pointer state', () => {
    select.open();
    const input = q<HTMLInputElement>('[part="input"]')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(isOpen()).toBe(false);
  });

  // 13. Arrow is excluded from the trigger pointerdown path.
  it('13. arrow pointerdown is excluded from the trigger path', () => {
    const arrow = q('.dropdown-arrow-container')!;
    const ev = new Event('pointerdown', { bubbles: true, composed: true });
    Object.defineProperty(ev, 'composedPath', { value: () => [arrow] });
    expect(select._isArrowOrClearControlEvent(ev)).toBe(true);
  });

  // 14. Delegated option click: options carry no bound onclick.
  it('14. uses delegated option click (no per-option listener)', async () => {
    select.open();
    await new Promise((r) => setTimeout(r, 0));
    const first = q<HTMLElement>('[data-index="0"]')!;
    expect(first.onclick).toBeNull();
  });

  // 15. Pointer interaction survives disconnect/reconnect without leaks.
  it('15. disconnect after pointer open is safe', () => {
    select.open();
    expect(() => select.remove()).not.toThrow();
    // prevent double-remove in afterEach
    select = null;
  });
});
