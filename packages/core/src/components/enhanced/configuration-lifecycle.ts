/**
 * W1-R9C — Configuration & attribute lifecycle coordination.
 *
 * Single explicit owner of *when* the component reconciles its presentation
 * after configuration and observed-attribute changes:
 *
 *  - `reconcileConfiguration()` runs the ordered, connection-aware sequence of
 *    sync steps that follow a config merge/validation.
 *  - `handleObservedAttribute()` resolves an observed-attribute change to the
 *    reconciliation steps it requires.
 *
 * It owns the ORDER and the connected/disconnected branching — the coordination
 * — and nothing about what each step does. Every step is a narrow delegate
 * supplied by the component; the coordinator never receives the component
 * instance and never reads config, engine, registry or render state itself.
 *
 * Interaction model preserved: the step order equals the historical inline
 * order in `updateConfig`, and the attribute mapping equals the historical
 * `attributeChangedCallback` branches, so behaviour is unchanged; only the
 * orchestration is factored out of the component.
 */

/** When a reconciliation step should run relative to connection state. */
export type ConfigurationStepScope = 'always' | 'connected' | 'disconnected';

/** A named reconciliation step and its connection scope. */
export interface ConfigurationStep {
  readonly name: string;
  readonly scope: ConfigurationStepScope;
  readonly run: () => void;
}

/** Steps an observed-attribute change can require. */
export interface ObservedAttributeHandlers {
  /** `style` / `class` / `dir` → arrow-container flow state (connected only). */
  syncArrowContainerFlowState: () => void;
  /** `aria-busy` / `aria-label` → listbox accessibility. */
  syncListboxAccessibility: () => void;
  /** `aria-label` / `aria-description` → combobox accessibility. */
  syncComboboxAccessibility: () => void;
}

/**
 * Ordered reconciliation owner for configuration and observed-attribute changes.
 */
export class ConfigurationLifecycleCoordinator {
  constructor(
    private readonly steps: readonly ConfigurationStep[],
    private readonly handlers: ObservedAttributeHandlers,
    private readonly isConnected: () => boolean,
  ) {}

  /**
   * Run every step in declaration order, honouring each step's connection scope.
   * This reproduces the historical inline reconciliation sequence exactly.
   */
  reconcileConfiguration(): void {
    const connected = this.isConnected();
    for (const step of this.steps) {
      if (step.scope === 'connected' && !connected) continue;
      if (step.scope === 'disconnected' && connected) continue;
      step.run();
    }
  }

  /**
   * Apply the reconciliation required by a single observed-attribute change.
   * Returns `true` if the attribute is observed by this coordinator. Reproduces
   * the historical `attributeChangedCallback` branch order exactly.
   */
  handleObservedAttribute(name: string): boolean {
    if (name === 'style' || name === 'class' || name === 'dir') {
      if (this.isConnected()) this.handlers.syncArrowContainerFlowState();
      return true;
    }
    if (name === 'aria-busy') {
      this.handlers.syncListboxAccessibility();
      return true;
    }
    if (name !== 'aria-label' && name !== 'aria-description') return false;
    this.handlers.syncComboboxAccessibility();
    if (name === 'aria-label') this.handlers.syncListboxAccessibility();
    return true;
  }
}
