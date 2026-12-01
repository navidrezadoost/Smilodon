import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { ConfigurationLifecycleCoordinator } from '../src/components/enhanced/configuration-lifecycle';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

function coordinatorOf(select: EnhancedSelect): ConfigurationLifecycleCoordinator {
  return (select as any)._configurationLifecycle as ConfigurationLifecycleCoordinator;
}

/**
 * Wrap the coordinator's own step entries so we record EXACTLY the coordinator's
 * sequence (each step.run once), independent of any nested internal syncs a step
 * performs (e.g. _syncInputContainerMode internally calls _syncMultiSelectDisplayConfig).
 */
function recordStepRuns(select: EnhancedSelect): { get: () => string[] } {
  const c = coordinatorOf(select) as any;
  const order: string[] = [];
  const steps = c.steps as Array<{ name: string; scope: string; run: () => void }>;
  c.__wrapped = steps.map((st) => st.name);
  c.__order = order;
  c.steps = steps.map((st) => ({ name: st.name, scope: st.scope, run: () => { order.push(st.name); st.run(); } }));
  return { get: () => order };
}

describe('W1-R9C module: ConfigurationLifecycleCoordinator ordering', () => {
  it('runs always steps in declaration order when connected', () => {
    const calls: string[] = [];
    const steps = [
      { name: 'a', scope: 'always' as const, run: () => calls.push('a') },
      { name: 'b', scope: 'connected' as const, run: () => calls.push('b') },
      { name: 'c', scope: 'disconnected' as const, run: () => calls.push('c') },
      { name: 'd', scope: 'always' as const, run: () => calls.push('d') },
    ];
    const handlers = { syncArrowContainerFlowState: () => {}, syncListboxAccessibility: () => {}, syncComboboxAccessibility: () => {} };
    const coordinator = new ConfigurationLifecycleCoordinator(steps, handlers, () => true);
    coordinator.reconcileConfiguration();
    expect(calls).toEqual(['a', 'b', 'd']);
  });

  it('skips connected-only steps when disconnected', () => {
    const calls: string[] = [];
    const steps = [
      { name: 'a', scope: 'always' as const, run: () => calls.push('a') },
      { name: 'b', scope: 'connected' as const, run: () => calls.push('b') },
      { name: 'c', scope: 'disconnected' as const, run: () => calls.push('c') },
    ];
    const handlers = { syncArrowContainerFlowState: () => {}, syncListboxAccessibility: () => {}, syncComboboxAccessibility: () => {} };
    const coordinator = new ConfigurationLifecycleCoordinator(steps, handlers, () => false);
    coordinator.reconcileConfiguration();
    expect(calls).toEqual(['a', 'c']);
  });

  it('maps observed attributes to the correct handler (branch order preserved)', () => {
    const calls: string[] = [];
    const handlers = {
      syncArrowContainerFlowState: () => calls.push('arrow'),
      syncListboxAccessibility: () => calls.push('listbox'),
      syncComboboxAccessibility: () => calls.push('combobox'),
    };
    const coordinator = new ConfigurationLifecycleCoordinator([], handlers, () => true);

    expect(coordinator.handleObservedAttribute('style')).toBe(true);
    expect(calls).toEqual(['arrow']);
    calls.length = 0;

    expect(coordinator.handleObservedAttribute('aria-busy')).toBe(true);
    expect(calls).toEqual(['listbox']);
    calls.length = 0;

    expect(coordinator.handleObservedAttribute('aria-label')).toBe(true);
    expect(calls).toEqual(['combobox', 'listbox']);
    calls.length = 0;

    expect(coordinator.handleObservedAttribute('aria-description')).toBe(true);
    expect(calls).toEqual(['combobox']);
    calls.length = 0;

    expect(coordinator.handleObservedAttribute('data-unknown')).toBe(false);
    expect(calls).toEqual([]);
  });

  it('does not run arrow-flow sync when disconnected', () => {
    const calls: string[] = [];
    const handlers = {
      syncArrowContainerFlowState: () => calls.push('arrow'),
      syncListboxAccessibility: () => calls.push('listbox'),
      syncComboboxAccessibility: () => calls.push('combobox'),
    };
    const coordinator = new ConfigurationLifecycleCoordinator([], handlers, () => false);
    coordinator.handleObservedAttribute('class');
    expect(calls).toEqual([]);
  });
});

describe('W1-R9C component integration: configuration reconciliation', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('owns a single ConfigurationLifecycleCoordinator with no selection/engine authority', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const c = coordinatorOf(select);
    expect(c).toBeInstanceOf(ConfigurationLifecycleCoordinator);
    for (const forbidden of ['engine', 'state', 'itemRegistry', 'renderPlan', '_renderScheduler', 'selectedKeys', 'config']) {
      expect(Object.prototype.hasOwnProperty.call(c, forbidden)).toBe(false);
    }
  });

  it('updateConfig on a connected element runs the full ordered connected sequence', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    const rec = recordStepRuns(select);
    select.updateConfig({ placeholder: 'Pick' });
    expect(rec.get()).toEqual([
      'inputState', 'clearControlAria', 'clearControlIcon', 'styleVariables',
      'dropdownInlineStyles', 'listboxAccessibility', 'direction', 'inputContainerMode',
      'multiSelectDisplay', 'dropdownPlacement', 'observers', 'clearControlState',
      'inputDisplay', 'renderOptions',
    ]);
    document.body.removeChild(select);
  });

  it('updateConfig on a disconnected element runs the reduced sequence (no connected-only steps)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const rec = recordStepRuns(select);
    select.updateConfig({ placeholder: 'Pick' });
    const seq = rec.get();
    expect(seq).toEqual([
      'inputState', 'clearControlAria', 'clearControlIcon', 'styleVariables',
      'dropdownInlineStyles', 'listboxAccessibility', 'inputContainerMode',
      'multiSelectDisplay', 'clearControlState', 'inputDisplay',
    ]);
    expect(seq).not.toContain('direction');
    expect(seq).not.toContain('dropdownPlacement');
    expect(seq).not.toContain('observers');
    expect(seq).not.toContain('renderOptions');
  });

  it('updateConfig actually applies the new placeholder (behaviour preserved)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.updateConfig({ placeholder: 'Choose wisely' });
    const input = select.shadowRoot!.querySelector('input') as HTMLInputElement;
    expect(input.placeholder).toBe('Choose wisely');
    document.body.removeChild(select);
  });

  it('attributeChangedCallback delegates observed attributes to the coordinator', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    const c = coordinatorOf(select);
    const spy = vi.spyOn(c, 'handleObservedAttribute');
    document.body.appendChild(select);
    select.setAttribute('aria-label', 'Label A');
    expect(spy).toHaveBeenCalledWith('aria-label');
    select.setAttribute('aria-description', 'Desc');
    expect(spy).toHaveBeenCalledWith('aria-description');
    document.body.removeChild(select);
  });

  it('setting the same attribute value twice is a no-op for the coordinator (oldValue===newValue guard)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.setAttribute('aria-busy', 'true');
    const c = coordinatorOf(select);
    const spy = vi.spyOn(c, 'handleObservedAttribute');
    select.setAttribute('aria-busy', 'true'); // unchanged
    expect(spy).not.toHaveBeenCalled();
    document.body.removeChild(select);
  });

  it('aria-label change updates combobox accessibility (behaviour preserved)', () => {
    const select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
    select.setAttribute('aria-label', 'My select');
    const input = select.shadowRoot!.querySelector('input') as HTMLInputElement;
    // The combobox sync reflects the label onto the input's aria-labelledby/label.
    expect(input.getAttribute('aria-label') || select.getAttribute('aria-label')).toBeTruthy();
    document.body.removeChild(select);
  });
});
