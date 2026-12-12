/**
 * W1-R6C — Selected-Value Resolution Lifecycle.
 *
 * Single explicit owner of the asynchronous selected-value resolution lifecycle
 * shared by two host flows: loading the initial selected values on connect
 * (`serverSide.initialSelectedValues`) and loading selected items by value via
 * the public `setSelectedValues(values)` API.
 *
 * This collaborator sequences the lookup lifecycle only:
 *   busy-on → generation capture → fetch settlement → stale guard →
 *   materialize + selection replacement (retention ordering) → post-fetch
 *   effects → error handling → busy settle.
 *
 * It is a *sequencer*, not a selection authority. It owns NO selection
 * identity, NO retained-record cache, and NO async-generation counter — those
 * remain the authorities of the selection engine, `SelectedRecordCache`
 * (W1-R3A) and the component's shared `_asyncGeneration` field respectively.
 * The resolver only reads/increments the generation through injected accessors
 * and implements the guard once, preserving single-owner guarantees.
 *
 * The component injects every effect (registry construction, engine mutation,
 * render/emit/scroll, error, busy). Post-fetch effects are grouped into a
 * `mode` so the resolver decides ordering and the component decides what each
 * effect does — initial load is display-only, `setSelectedValues` also renders
 * and emits.
 */

import type { SelectionReason } from '../../engine/selection-policy.js';

/** Post-fetch effect profile. */
export interface ResolveEffects {
  /** Label forwarded to the selection-replacement path (diagnostics). */
  context: string;
  /** Re-render the options list after replacement. */
  render: boolean;
  /** Update the input/display label after replacement. */
  updateInputDisplay: boolean;
  /** Emit the change event after replacement. */
  emitChange: boolean;
  /** Scroll to the selected option after replacement (only when configured). */
  scrollToSelected: boolean;
  /**
   * SM-201 provenance attached to the emitted `change`. The resolver stages it
   * on the host immediately before invoking `emitChange`, so the continuation
   * that follows the awaited lookup carries the operation identity.
   */
  changeProvenance?: { reason?: SelectionReason; operationId?: string };
}

/**
 * Effects the resolver invokes but does not own. The component supplies every
 * implementation; the resolver only decides sequencing and staleness guards.
 */
export interface SelectedValueResolverDeps {
  /** Capture a fresh async operation generation (`++this._asyncGeneration`). */
  nextGeneration: () => number;
  /** Current async operation generation (`this._asyncGeneration`). */
  currentGeneration: () => number;
  /** Whether the host is still connected (disconnect invalidation). */
  isConnected: () => boolean;
  /** The configured server-side selected-items fetcher. */
  fetchSelectedItems: (values: readonly unknown[]) => Promise<unknown[]>;
  /** Materialize fetched items into the registry and request selection replacement (incl. retention). */
  buildRegistryAndReplace: (items: unknown[], context: string) => void;
  /** Toggle the host busy state (both entry and settle). */
  setBusy: (busy: boolean) => void;
  /** Re-render the options list. */
  renderOptions: () => void;
  /** Update the input/display label. */
  updateInputDisplay: () => void;
  /** Emit the change event. */
  emitChange: () => void;
  /** Stage provenance (reason/operationId) for the host's next `emitChange` call. */
  stageChangeProvenance?: (provenance: { reason?: SelectionReason; operationId?: string }) => void;
  /** Scroll to the selected option (respects the caller's enabled gate). */
  scrollToSelected: () => void;
  /** Report an error (only for the current generation). */
  handleError: (error: Error) => void;
}

/**
 * Owns the selected-value resolution sequence. Holds no per-instance selection
 * state: each `resolve()` call keeps its own local generation value and guards
 * exclusively through the injected generation accessors.
 */
export class SelectedValueResolver {
  constructor(private readonly deps: SelectedValueResolverDeps) {}

  /**
   * Resolve the given values against the server-side fetcher and apply the
   * resulting selection. Guards:
   *   - a resolved lookup whose generation is superseded before settle is
   *     silently dropped (no replacement, effects, error or busy clear);
   *   - disconnect bumps the generation, invalidating in-flight lookups.
   *
   * `scrollToSelected` is only invoked when both `effects.scrollToSelected` is
   * true and the host's own enabled gate (injected `scrollToSelected`) passes.
   */
  async resolve(values: readonly unknown[], effects: ResolveEffects): Promise<void> {
    const { deps } = this;

    deps.setBusy(true);
    const generation = deps.nextGeneration();

    try {
      const items = await deps.fetchSelectedItems(values);
      if (!this.isCurrent(generation)) return;

      deps.buildRegistryAndReplace(items, effects.context);

      if (effects.render) deps.renderOptions();
      if (effects.updateInputDisplay) deps.updateInputDisplay();
      if (effects.emitChange) {
        // Stage provenance only for the current generation so a superseded
        // operation's identity can never leak onto a later emission.
        if (effects.changeProvenance && deps.stageChangeProvenance) {
          deps.stageChangeProvenance(effects.changeProvenance);
        }
        deps.emitChange();
      }
      if (effects.scrollToSelected) deps.scrollToSelected();
    } catch (error) {
      if (!this.isCurrent(generation)) return;
      deps.handleError(error as Error);
    } finally {
      if (this.isCurrent(generation)) {
        deps.setBusy(false);
      }
    }
  }

  /** A generation is current when it has not advanced and the host is connected. */
  private isCurrent(generation: number): boolean {
    return generation === this.deps.currentGeneration() && this.deps.isConnected();
  }
}
