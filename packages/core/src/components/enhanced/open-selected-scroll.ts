/**
 * W1-R11A — Open-selected scroll orchestration ownership.
 *
 * Owns the *deferred one-shot selected-option positioning operation* that runs
 * when the popup opens: the operation generation, the entrance-settling
 * scheduling (animation finish/cancel listeners, bounded fallback timer,
 * animation frames), user-interaction and user-scroll cancellation, and the
 * bounded cleanup of every scroll-specific resource.
 *
 * It does NOT own:
 *   - logical popup state (engine `POPUP_OPEN_REQUEST`/`CLOSE`) — the controller
 *     reads an `isOpen` predicate supplied by the component;
 *   - selected / active identity (engine + registry) — the controller never
 *     resolves or mutates identity; it invokes an injected `runScroll` effect;
 *   - render-cycle identity (RenderScheduler) — the controller is scheduled by
 *     the component after options render;
 *   - the virtualization window (`GuardedVirtualizationController`);
 *   - popup geometry (`PopupGeometryCoordinator`);
 *   - connection identity — it reads an injected `isConnected` predicate; it
 *     does not create a connection signal.
 *
 * Deterministic scroll-target decisions live in `resolveSelectedTargetKey`
 * (utils) and in the injected scroll effects. This module owns only the
 * *temporal* orchestration: when the deferred operation is allowed to run, and
 * how to supersede/cancel it safely.
 *
 * Generation authority: this controller owns a single monotonic
 * `openSelectedScrollGeneration`, matching the component's historical
 * `_openSelectedScrollGeneration`. It additionally consults the component's
 * existing keyboard-active-change generation (a predicate) so a keyboard
 * navigation that occurred after the open still supersedes the scheduled
 * scroll — but it does not own or advance that generation.
 */

export type OpenSelectedOnOpen = 'reveal' | 'preserve' | 'align';

export interface OpenSelectedScrollConfig {
  enabled: boolean;
  onOpen: OpenSelectedOnOpen;
}

export interface OpenSelectedScrollDeps {
  /** The scroll container whose scrollTop/overflow events gate user cancellation. */
  optionsContainer: () => HTMLElement;
  /** The popup element whose entrance animations are awaited. */
  dropdown: () => HTMLElement;
  /** Engine-open predicate. */
  isOpen: () => boolean;
  /** Connection predicate. */
  isConnected: () => boolean;
  /** Current live scroll-to-selected enabled flag (read on demand). */
  scrollEnabled: () => boolean;
  /** The keyboard-active-change generation captured at schedule time is valid while unchanged. */
  keyboardGeneration: () => number;
  /** Bounded fallback wait (ms) when Element.getAnimations() is unavailable. */
  entranceFallbackDurationMs: () => number;
  /** Execute the resolved scroll (or preserved-viewport restore) in the current operation. */
  runScroll: (onOpen: OpenSelectedOnOpen) => void;
  /** Register/unregister a scroll timer in the host's lifecycle-timer set (disconnect cleanup). */
  registerTimer: (id: number) => void;
  /** Remove a scroll timer from the host's lifecycle-timer set. */
  unregisterTimer: (id: number) => void;
}

const MAX_LISTENER_BOUND_MS = 10_000;
const FALLBACK_SETTLE_SLACK_MS = 34;
const ANIMATION_SETTLE_SLACK_MS = 50;

/**
 * Owns the deferred open-selected scroll operation. One operation is live at a
 * time; scheduling a new one supersedes the previous.
 */
export class OpenSelectedScrollController {
  private generationId = 0;
  private cleanup: (() => void) | null = null;

  constructor(private readonly deps: OpenSelectedScrollDeps) {}

  /** Number of resources currently retained by the live operation (tests/diagnostics). */
  get active(): boolean {
    return this.cleanup !== null;
  }

  /** Monotonic operation generation (tests/diagnostics). Advanced on every cancel/schedule. */
  get generation(): number {
    return this.generationId;
  }

  /** Invalidate any scheduled operation and release its resources. */
  cancel(): void {
    this.generationId += 1;
    this.cleanup?.();
    this.cleanup = null;
  }

  /**
   * Schedule the deferred open-selected positioning. Always supersedes the
   * previous operation first. No-op when the config disables scrolling.
   */
  schedule(config: OpenSelectedScrollConfig): void {
    this.cancel();
    if (!config.enabled) return;

    const { deps } = this;
    const generation = this.generationId;
    const keyboardGeneration = deps.keyboardGeneration();
    const container = deps.optionsContainer();
    const initialScrollTop = container.scrollTop;
    const animations: Animation[] = [];
    const frameIds = new Set<number>();
    let timerId: number | null = null;
    let completed = false;

    const isCurrent = (): boolean =>
      generation === this.generationId
      && deps.isOpen()
      && deps.isConnected()
      && deps.scrollEnabled()
      && keyboardGeneration === deps.keyboardGeneration();

    const removeListeners = (): void => {
      container.removeEventListener('wheel', cancelForUserInput);
      container.removeEventListener('touchstart', cancelForUserInput);
      container.removeEventListener('pointerdown', cancelForUserInput);
      container.removeEventListener('scroll', cancelForUserScroll);
      for (const animation of animations) {
        animation.removeEventListener('finish', onAnimationStateChange);
        animation.removeEventListener('cancel', onAnimationStateChange);
      }
    };

    const cleanup = (): void => {
      removeListeners();
      for (const id of frameIds) cancelAnimationFrame(id);
      frameIds.clear();
      if (timerId !== null) {
        window.clearTimeout(timerId);
        deps.unregisterTimer(timerId);
        timerId = null;
      }
      if (this.cleanup === cleanup) {
        this.cleanup = null;
      }
    };

    const cancelForUserInput = (): void => this.cancel();
    const cancelForUserScroll = (): void => {
      if (Math.abs(container.scrollTop - initialScrollTop) > 1) {
        this.cancel();
      }
    };

    const finish = (): void => {
      if (completed) return;
      completed = true;
      cleanup();
      if (!isCurrent()) return;
      const frameId = requestAnimationFrame(() => {
        frameIds.delete(frameId);
        cleanup();
        if (!isCurrent()) return;
        deps.runScroll(config.onOpen);
      });
      frameIds.add(frameId);
      this.cleanup = cleanup;
    };

    const onAnimationStateChange = (): void => {
      if (animations.every((animation) =>
        animation.playState === 'finished' || animation.playState === 'idle'
      )) finish();
    };

    const begin = (): void => {
      if (!isCurrent()) {
        cleanup();
        return;
      }

      const dropdown = deps.dropdown();
      const getAnimations = dropdown.getAnimations;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (!reducedMotion && typeof getAnimations === 'function') {
        for (const animation of getAnimations.call(dropdown)) {
          const timing = animation.effect?.getComputedTiming();
          if (!timing || timing.iterations === Infinity || animation.playState === 'finished'
            || animation.playState === 'idle') continue;
          animations.push(animation);
        }
      }

      if (animations.length === 0) {
        if (!reducedMotion && typeof getAnimations !== 'function') {
          const fallbackWait = deps.entranceFallbackDurationMs();
          if (fallbackWait > 0) {
            timerId = window.setTimeout(finish, fallbackWait + FALLBACK_SETTLE_SLACK_MS);
            deps.registerTimer(timerId);
            return;
          }
        }
        finish();
        return;
      }

      for (const animation of animations) {
        animation.addEventListener('finish', onAnimationStateChange);
        animation.addEventListener('cancel', onAnimationStateChange);
      }

      const remainingMs = Math.max(...animations.map((animation) => {
        const timing = animation.effect?.getComputedTiming();
        const endTime = Number(timing?.endTime);
        const currentTime = Number(animation.currentTime ?? 0);
        return Number.isFinite(endTime) ? Math.max(0, endTime - currentTime) : 0;
      }));
      const boundedWait = Math.min(MAX_LISTENER_BOUND_MS, remainingMs + ANIMATION_SETTLE_SLACK_MS);
      timerId = window.setTimeout(finish, boundedWait);
      deps.registerTimer(timerId);
    };

    container.addEventListener('wheel', cancelForUserInput, { passive: true });
    container.addEventListener('touchstart', cancelForUserInput, { passive: true });
    container.addEventListener('pointerdown', cancelForUserInput, { passive: true });
    container.addEventListener('scroll', cancelForUserScroll, { passive: true });
    this.cleanup = cleanup;

    const frameId = requestAnimationFrame(() => {
      frameIds.delete(frameId);
      begin();
    });
    frameIds.add(frameId);
  }
}
