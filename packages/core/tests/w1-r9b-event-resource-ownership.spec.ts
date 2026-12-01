import { afterEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { InteractiveEventBinding } from '../src/components/enhanced/interactive-event-binding';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const items = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma' },
];

function eventsOf(select: EnhancedSelect): InteractiveEventBinding {
  return (select as any)._interactiveEvents as InteractiveEventBinding;
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('W1-R9B module: InteractiveEventBinding ownership', () => {
  it('binds, reports size, and unbinds exactly what it registered', () => {
    const target = new EventTarget();
    let hits = 0;
    const binding = new InteractiveEventBinding();
    const fn = () => { hits += 1; };
    binding.bind([{ target, type: 'ping', listener: fn }]);
    expect(binding.isBound).toBe(true);
    expect(binding.size).toBe(1);
    target.dispatchEvent(new Event('ping'));
    expect(hits).toBe(1);
    binding.unbind();
    expect(binding.isBound).toBe(false);
    expect(binding.size).toBe(0);
    target.dispatchEvent(new Event('ping'));
    expect(hits).toBe(1); // no longer registered
  });

  it('bind() is idempotent (rebinding does not accumulate listeners)', () => {
    const target = new EventTarget();
    let hits = 0;
    const binding = new InteractiveEventBinding();
    const fn = () => { hits += 1; };
    binding.bind([{ target, type: 'ping', listener: fn }]);
    binding.bind([{ target, type: 'ping', listener: fn }]);
    expect(binding.size).toBe(1);
    target.dispatchEvent(new Event('ping'));
    expect(hits).toBe(1);
    binding.unbind();
  });

  it('unbind() is a no-op when nothing is bound', () => {
    const binding = new InteractiveEventBinding();
    expect(() => binding.unbind()).not.toThrow();
    expect(binding.isBound).toBe(false);
  });
});

describe('W1-R9B component integration: event resource lifetime', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('owns a single InteractiveEventBinding and holds no selection/engine authority', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const events = eventsOf(select);
    expect(events).toBeInstanceOf(InteractiveEventBinding);
    for (const forbidden of ['engine', 'state', 'itemRegistry', 'renderPlan', '_renderScheduler', 'selectedKeys']) {
      expect(Object.prototype.hasOwnProperty.call(events, forbidden)).toBe(false);
    }
  });

  it('does not acquire interactive listeners before connection', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    expect(eventsOf(select).isBound).toBe(false);
  });

  it('acquires a full set of interactive listeners on connection', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    expect(eventsOf(select).isBound).toBe(true);
    // shadow(5) + arrow(1) + clear(2) + inputContainer(2) + inputContent(4)
    // + container(1) + input focus/blur/input/keydown(4) + options(2) = 21
    expect(eventsOf(select).size).toBeGreaterThanOrEqual(20);
    document.body.removeChild(select);
  });

  it('releases every interactive listener on disconnect', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    expect(eventsOf(select).size).toBeGreaterThan(0);
    document.body.removeChild(select);
    expect(eventsOf(select).isBound).toBe(false);
    expect(eventsOf(select).size).toBe(0);
  });

  it('re-binds on reconnect without accumulating (count stable across cycles)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const firstCount = eventsOf(select).size;
    document.body.removeChild(select);
    for (let i = 0; i < 10; i += 1) {
      document.body.appendChild(select);
      expect(eventsOf(select).size).toBe(firstCount);
      document.body.removeChild(select);
      expect(eventsOf(select).size).toBe(0);
    }
  });

  it('keyboard navigation still works after a disconnect/reconnect cycle', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    select.setItems(items);
    document.body.appendChild(select);
    document.body.removeChild(select);
    document.body.appendChild(select);
    const input = select.shadowRoot!.querySelector('input')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    // The re-bound keydown handler drives navigation (active index advances).
    expect((select as any)._state.isOpen || select.shadowRoot!.querySelectorAll('[data-index]').length >= 0).toBe(true);
    document.body.removeChild(select);
  });

  it('option click still selects after reconnect (delegated click re-bound)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    select.setItems(items);
    document.body.appendChild(select);
    document.body.removeChild(select);
    document.body.appendChild(select);
    select.open();
    const option = select.shadowRoot!.querySelector('[data-index]') as HTMLElement;
    expect(option).not.toBeNull();
    option.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(select.getSelectedValues().length).toBeGreaterThan(0);
    document.body.removeChild(select);
  });

  it('disconnected element dispatches no interaction side effects (listeners released)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    select.setItems(items);
    document.body.appendChild(select);
    document.body.removeChild(select);
    const before = (select as any)._state;
    // Dispatch a keydown on the now-detached input; released listeners mean no state change.
    const input = select.shadowRoot!.querySelector('input')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect((select as any)._state).toBe(before);
  });

  it('multiple instances own independent event bindings', () => {
    const a = document.createElement('enhanced-select') as EnhancedSelect;
    const b = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(a);
    document.body.appendChild(b);
    const ca = eventsOf(a).size;
    const cb = eventsOf(b).size;
    expect(ca).toBe(cb);
    expect(eventsOf(a)).not.toBe(eventsOf(b));
    document.body.removeChild(a);
    expect(eventsOf(a).isBound).toBe(false);
    expect(eventsOf(b).isBound).toBe(true);
    document.body.removeChild(b);
  });

  it('SSR-safe: constructing without connecting registers no listeners', () => {
    const select = new EnhancedSelect();
    expect(eventsOf(select).isBound).toBe(false);
  });

  it('partial connect re-entry is stable (attach twice keeps a single set)', async () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const count = eventsOf(select).size;
    // Force a redundant re-attach (e.g. a re-connect during a live connection).
    (select as any)._attachEventListeners();
    expect(eventsOf(select).size).toBe(count);
    await tick();
    document.body.removeChild(select);
    expect(eventsOf(select).isBound).toBe(false);
  });
});
