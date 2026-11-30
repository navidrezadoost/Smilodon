import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { ConnectionLifecycleCoordinator } from '../src/components/enhanced/connection-lifecycle';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

const items = [
  { id: 'a', value: 'a', label: 'Alpha' },
  { id: 'b', value: 'b', label: 'Beta' },
];

function lifecycleOf(select: EnhancedSelect): ConnectionLifecycleCoordinator {
  return (select as any)._connectionLifecycle as ConnectionLifecycleCoordinator;
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('W1-R9A connection lifecycle ownership', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('is a single ConnectionLifecycleCoordinator and the component no longer owns the abort controller field', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const coordinator = lifecycleOf(select);
    expect(coordinator).toBeInstanceOf(ConnectionLifecycleCoordinator);
    // The historical private field is gone from the component.
    expect(Object.prototype.hasOwnProperty.call(select, '_connectionController')).toBe(false);
    // The coordinator owns the signal, not the component.
    document.body.appendChild(select);
    expect(coordinator.isAttached).toBe(true);
    expect(coordinator.signal).toBeInstanceOf(AbortSignal);
    document.body.removeChild(select);
    expect(coordinator.isAttached).toBe(false);
    expect(coordinator.signal).toBeNull();
  });

  it('holds no selection/engine/render/registry authority', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const coordinator: any = lifecycleOf(select);
    for (const forbidden of ['engine', 'state', 'itemRegistry', 'renderPlan', '_renderScheduler', '_guarded', 'selectedKeys']) {
      expect(Object.prototype.hasOwnProperty.call(coordinator, forbidden)).toBe(false);
    }
  });
});

/** Count document pointerdown listeners that have not been aborted. */
function trackDocumentPointerListeners() {
  const original = document.addEventListener.bind(document);
  const state = { active: 0 };
  document.addEventListener = ((type: string, listener: any, options?: any) => {
    if (type === 'pointerdown') {
      state.active += 1;
      const signal = typeof options === 'object' ? options.signal : undefined;
      signal?.addEventListener('abort', () => { state.active -= 1; }, { once: true });
    }
    return original(type, listener, options);
  }) as typeof document.addEventListener;
  return {
    state,
    restore: () => { document.addEventListener = original as typeof document.addEventListener; },
  };
}

describe('W1-R9A connection listener idempotency', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('calling attach twice does not accumulate document listeners (re-attach detaches first)', () => {
    const track = trackDocumentPointerListeners();
    try {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      document.body.appendChild(select);
      expect(track.state.active).toBe(1);
      // Simulate a redundant re-attach on the same connection.
      lifecycleOf(select).attach();
      expect(track.state.active).toBe(1);
      document.body.removeChild(select);
      expect(track.state.active).toBe(0);
    } finally {
      track.restore();
    }
  });

  it('repeated connect/disconnect balances the input-content scroll listener', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const el = (select as any)._inputContent as HTMLElement;
    let active = 0;
    const origAdd = el.addEventListener.bind(el);
    const origRemove = el.removeEventListener.bind(el);
    el.addEventListener = ((type: string, l: any, o?: any) => {
      if (type === 'scroll') active += 1;
      return origAdd(type, l, o);
    }) as typeof el.addEventListener;
    el.removeEventListener = ((type: string, l: any, o?: any) => {
      if (type === 'scroll') active -= 1;
      return origRemove(type, l, o);
    }) as typeof el.removeEventListener;
    for (let i = 0; i < 20; i += 1) {
      document.body.appendChild(select);
      expect(active).toBe(1);
      document.body.removeChild(select);
      expect(active).toBe(0);
    }
  });
});

describe('W1-R9A lifecycle qualification scenarios', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('1. first connection wires document pointerdown under the connection signal', () => {
    const track = trackDocumentPointerListeners();
    try {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      expect(track.state.active).toBe(0);
      document.body.appendChild(select);
      expect(track.state.active).toBe(1);
      document.body.removeChild(select);
    } finally {
      track.restore();
    }
  });

  it('2. first disconnection releases the connection listeners', () => {
    const track = trackDocumentPointerListeners();
    try {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      document.body.appendChild(select);
      expect(track.state.active).toBe(1);
      document.body.removeChild(select);
      expect(track.state.active).toBe(0);
    } finally {
      track.restore();
    }
  });

  it('3. repeated connect/disconnect never leaks listeners (net zero)', () => {
    const track = trackDocumentPointerListeners();
    try {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      for (let i = 0; i < 50; i += 1) {
        document.body.appendChild(select);
        expect(track.state.active).toBe(1);
        document.body.removeChild(select);
        expect(track.state.active).toBe(0);
      }
    } finally {
      track.restore();
    }
  });

  it('4. immediate disconnect after connection leaves no listeners and no instance registration', () => {
    const track = trackDocumentPointerListeners();
    try {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      document.body.appendChild(select);
      document.body.removeChild(select);
      expect(track.state.active).toBe(0);
      expect(lifecycleOf(select).isAttached).toBe(false);
    } finally {
      track.restore();
    }
  });

  it('5. reconnect while an older async selected-value op is pending keeps only the newest connection signal', async () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    let resolveFetch!: (v: unknown[]) => void;
    select.updateConfig({
      serverSide: {
        enabled: true,
        fetchSelectedItems: () => new Promise((resolve) => { resolveFetch = resolve; }),
      },
    });
    document.body.appendChild(select);
    const firstSignal = lifecycleOf(select).signal;

    const pending = select.setSelectedValues(['late']);
    document.body.removeChild(select);
    document.body.appendChild(select);
    const secondSignal = lifecycleOf(select).signal;

    // A fresh connection signal is installed; the older one is aborted.
    expect(secondSignal).toBeInstanceOf(AbortSignal);
    expect(firstSignal).not.toBe(secondSignal);
    expect(firstSignal?.aborted).toBe(true);

    resolveFetch([{ value: 'late', label: 'Late' }]);
    await pending;
    // The stale (pre-disconnect) resolution must not mutate selection.
    expect(select.getSelectedValues()).toEqual([]);
    document.body.removeChild(select);
  });

  it('6. disconnect during rendering leaves the render cycle resolved and the element removable', async () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.setItems(items);
    select.open();
    // Render + immediately disconnect.
    select.setItems(items.slice());
    document.body.removeChild(select);
    await tick();
    // No throw, options pruned, re-connectable.
    document.body.appendChild(select);
    select.open();
    expect(select.shadowRoot!.querySelectorAll('[data-index]').length).toBeGreaterThan(0);
    document.body.removeChild(select);
  });

  it('7. disconnect during popup transition hides the popup immediately (no live timer retained)', async () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.setItems(items);
    select.open();
    expect((select as any)._state.isOpen).toBe(true);
    document.body.removeChild(select);
    // Disconnect dispatches DISCONNECT and hides the popup immediately.
    expect((select as any)._state.isOpen).toBe(false);
    const dropdown = select.shadowRoot!.querySelector<HTMLElement>('[part="dropdown"], .select-dropdown') as HTMLElement | null;
    if (dropdown) expect(dropdown.style.display === 'none' || dropdown.style.display === '').toBe(true);
  });

  it('8. disconnect during acknowledged data loading disconnects the request coordinator', async () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    select.updateConfig({
      dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 5 },
      serverSide: { enabled: true, fetchItems: () => new Promise(() => {}) } as any,
    });
    document.body.appendChild(select);
    select.startDataLoading();
    await tick();
    document.body.removeChild(select);
    // After disconnect the coordinator reports no active request.
    const state = select.getDataLoadingState();
    expect(state.activeRequest ?? null).toBeNull();
  });

  it('9. disconnect during selected-value resolution drops the in-flight result', async () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    let resolveFetch!: (v: unknown[]) => void;
    select.updateConfig({
      serverSide: {
        enabled: true,
        fetchSelectedItems: () => new Promise((resolve) => { resolveFetch = resolve; }),
      },
    });
    document.body.appendChild(select);
    const pending = select.setSelectedValues(['x']);
    document.body.removeChild(select);
    resolveFetch([{ value: 'x', label: 'X' }]);
    await expect(pending).resolves.toBeUndefined();
    expect(select.getSelectedValues()).toEqual([]);
  });

  it('10. multiple component instances own independent connection signals and listeners', () => {
    const track = trackDocumentPointerListeners();
    try {
      const a = document.createElement('enhanced-select') as EnhancedSelect;
      const b = document.createElement('enhanced-select') as EnhancedSelect;
      document.body.appendChild(a);
      document.body.appendChild(b);
      expect(track.state.active).toBe(2);
      const sa = lifecycleOf(a).signal;
      const sb = lifecycleOf(b).signal;
      expect(sa).not.toBe(sb);
      document.body.removeChild(a);
      expect(track.state.active).toBe(1);
      expect(sa?.aborted).toBe(true);
      expect(sb?.aborted).toBe(false);
      document.body.removeChild(b);
      expect(track.state.active).toBe(0);
    } finally {
      track.restore();
    }
  });

  it('11. reconnection restores connection behavior after a full teardown (re-render + direction)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    select.updateConfig({ direction: 'rtl' });
    select.setItems(items);
    document.body.appendChild(select);
    expect(select.getAttribute('dir')).toBe('rtl');
    document.body.removeChild(select);
    document.body.appendChild(select);
    expect(select.getAttribute('dir')).toBe('rtl');
    select.open();
    expect(select.shadowRoot!.querySelectorAll('[data-index]').length).toBe(2);
    document.body.removeChild(select);
  });

  it('12. constructing without connecting does not acquire connection listeners', () => {
    const track = trackDocumentPointerListeners();
    try {
      const select = new EnhancedSelect();
      expect(track.state.active).toBe(0);
      expect(lifecycleOf(select).isAttached).toBe(false);
    } finally {
      track.restore();
    }
  });
});
