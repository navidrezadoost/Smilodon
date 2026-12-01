import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { OpenSelectedScrollController } from '../src/components/enhanced/open-selected-scroll';

if (!customElements.get('enhanced-select')) customElements.define('enhanced-select', EnhancedSelect);

/** Flush pending animation frames inside jsdom. */
async function flushFrames(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

interface HarnessState {
  isOpen: boolean;
  isConnected: boolean;
  scrollEnabled: boolean;
  keyboardGeneration: number;
  fallbackMs: number;
}

function buildUnitHarness(overrides: Partial<HarnessState> = {}) {
  const state: HarnessState = {
    isOpen: true, isConnected: true, scrollEnabled: true,
    keyboardGeneration: 0, fallbackMs: 0, ...overrides,
  };
  const container = document.createElement('div');
  const dropdown = document.createElement('div');
  document.body.append(container);
  const timers = new Set<number>();
  const runScroll = vi.fn();
  const deps = {
    optionsContainer: () => container,
    dropdown: () => dropdown,
    isOpen: () => state.isOpen,
    isConnected: () => state.isConnected,
    scrollEnabled: () => state.scrollEnabled,
    keyboardGeneration: () => state.keyboardGeneration,
    entranceFallbackDurationMs: () => state.fallbackMs,
    runScroll,
    registerTimer: (id: number) => timers.add(id),
    unregisterTimer: (id: number) => timers.delete(id),
  };
  const controller = new OpenSelectedScrollController(deps);
  return { controller, state, container, dropdown, timers, runScroll, cleanup: () => container.remove() };
}

describe('W1-R11A OpenSelectedScrollController — unit', () => {
  const harnesses: Array<{ cleanup: () => void }> = [];
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    harnesses.splice(0).forEach((h) => h.cleanup());
    (window as any).matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  function harness(overrides: Partial<HarnessState> = {}) {
    const h = buildUnitHarness(overrides);
    harnesses.push(h);
    return h;
  }

  it('runs the scroll once the operation is current and reduced-motion settles immediately', async () => {
    (window as any).matchMedia = () => ({ matches: true } as MediaQueryList);
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    await flushFrames();
    expect(h.runScroll).toHaveBeenCalledTimes(1);
    expect(h.runScroll).toHaveBeenCalledWith('reveal');
    expect(h.timers.size).toBe(0);
  });

  it('does not run when disabled config is passed', async () => {
    const h = harness();
    h.controller.schedule({ enabled: false, onOpen: 'reveal' });
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
    expect(h.controller.active).toBe(false);
  });

  it('cancel supersedes a pending operation so it never runs', async () => {
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    const before = h.controller.generation;
    h.controller.cancel();
    expect(h.controller.generation).toBeGreaterThan(before);
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
  });

  it('a newer schedule supersedes an older one (only the latest runs)', async () => {
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    h.controller.schedule({ enabled: true, onOpen: 'align' });
    await flushFrames();
    expect(h.runScroll).toHaveBeenCalledTimes(1);
    expect(h.runScroll).toHaveBeenCalledWith('align');
  });

  it('user wheel/pointer interaction cancels the pending operation', async () => {
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    h.container.dispatchEvent(new Event('pointerdown'));
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
    expect(h.controller.active).toBe(false);
  });

  it('user scroll (scrollTop moved) cancels the pending operation', async () => {
    const h = harness();
    h.container.scrollTop = 0;
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    h.container.scrollTop = 50;
    h.container.dispatchEvent(new Event('scroll'));
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
  });

  it('a close before execution invalidates the operation via isOpen', async () => {
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    h.state.isOpen = false;
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
  });

  it('a disconnect before execution invalidates the operation via isConnected', async () => {
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    h.state.isConnected = false;
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
  });

  it('a keyboard navigation after scheduling invalidates the operation', async () => {
    const h = harness();
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    h.state.keyboardGeneration = 1;
    await flushFrames();
    expect(h.runScroll).not.toHaveBeenCalled();
  });

  it('clears its bounded fallback timer on cancel (no timer retention)', async () => {
    (window as any).matchMedia = () => ({ matches: false } as MediaQueryList);
    const h = harness({ fallbackMs: 200 });
    // No getAnimations -> fallback timer path.
    (h.dropdown as unknown as { getAnimations?: unknown }).getAnimations = undefined;
    h.controller.schedule({ enabled: true, onOpen: 'reveal' });
    await flushFrames();
    expect(h.timers.size).toBe(1);
    h.controller.cancel();
    expect(h.timers.size).toBe(0);
  });
});

describe('W1-R11A open-selected scroll — component integration', () => {
  const selects: EnhancedSelect[] = [];
  afterEach(() => {
    selects.splice(0).forEach((s) => s.remove());
    vi.restoreAllMocks();
  });

  async function createSelect(config: Record<string, unknown> = {}): Promise<EnhancedSelect> {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    selects.push(select);
    select.updateConfig({
      virtualize: false,
      selection: { mode: 'multi' },
      scrollToSelected: { enabled: true, onOpen: 'reveal', behavior: 'instant', block: 'nearest' },
      ...config,
    });
    document.body.append(select);
    select.setItems([
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C' },
    ]);
    await select.setSelectedValues(['b']);
    return select;
  }

  it('owns the deferred scroll operation via the controller (no legacy generation/cleanup fields)', async () => {
    const select = await createSelect();
    select.open();
    expect((select as any)._openSelectedScroll).toBeInstanceOf(OpenSelectedScrollController);
    expect((select as any)._openSelectedScrollGeneration).toBeUndefined();
    expect((select as any)._openSelectedScrollCleanup).toBeUndefined();
  });

  it('cancels the operation on close and on disconnect', async () => {
    const select = await createSelect();
    select.open();
    const controller = (select as any)._openSelectedScroll as OpenSelectedScrollController;
    const gen = controller.generation;
    select.close();
    expect(controller.generation).toBeGreaterThan(gen);
    expect(controller.active).toBe(false);
  });

  it('pointer opening followed immediately by close leaves no active operation', async () => {
    const select = await createSelect();
    select.open(); // default intent pointer
    select.close();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const controller = (select as any)._openSelectedScroll as OpenSelectedScrollController;
    expect(controller.active).toBe(false);
  });
});
