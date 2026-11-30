/**
 * W1-R4B — Popup presentation ownership.
 *
 * Browser-platform subsystem that owns the *visual* presentation lifecycle of a
 * single popup (dropdown) element. It is the sole owner of:
 *
 *   - the popup's DOM interactivity attributes (`inert`, `aria-hidden`),
 *   - the popup's visual display state (`display: block|none`),
 *   - the visual exit transition resource (the bounded timer + animationend
 *     listener + `data-motion="closing"` marker),
 *   - exit cancellation, stale-safe completion, and resource cleanup,
 *   - reduced-motion handling (defer to the browser's computed animations).
 *
 * It explicitly does NOT own:
 *   - authoritative popup open/closed state (the selection engine),
 *   - active/selected identity,
 *   - public event emission or callbacks,
 *   - keyboard interpretation,
 *   - rendering plans or async data requests.
 *
 * The owner passes narrow, explicit collaborators (the dropdown element and a
 * `isSemanticallyClosed` predicate). It never receives the EnhancedSelect
 * instance, so it cannot reach engine/DOM state it does not own and it retains
 * no reference back into a possibly-disconnected component.
 */

export interface PopupPresentationOptions {
  /** The popup element whose presentation this subsystem owns. */
  popup: HTMLElement;
  /**
   * Returns true only when the popup is semantically closed (engine state
   * closed). Used to make visual-exit completion stale-safe: a completion that
   * fires after a newer open must not hide the freshly opened popup.
   */
  isSemanticallyClosed: () => boolean;
  /** Upper bound (ms) for the visual exit; matches the component's historical cap. */
  maxExitDurationMs?: number;
}

const DEFAULT_MAX_EXIT_MS = 10_000;
/** Grace added to the computed exit duration before the fallback timer fires. */
const EXIT_TIMER_GRACE_MS = 34;

const CLOSING_MARKER = 'closing';

export class PopupPresentation {
  private readonly popup: HTMLElement;
  private readonly isSemanticallyClosed: () => boolean;
  private readonly maxExitDurationMs: number;
  private exitTimer: number | null = null;

  private readonly onExitAnimationEnd = (event: AnimationEvent): void => {
    if (event.target !== this.popup || !this.isSemanticallyClosed()) return;
    if (this.popup.getAttribute('data-motion') !== CLOSING_MARKER) return;
    // A composite consumer animation must finish all timelines, not just the first.
    const names = getComputedStyle(this.popup).animationName
      .split(',').map((name) => name.trim()).filter((name) => name && name !== 'none');
    if (names.length > 1) return; // bounded timeout waits for the longest timeline
    if (event.animationName && names[0] && event.animationName !== names[0]) return;
    this.finishExit();
  };

  constructor(options: PopupPresentationOptions) {
    this.popup = options.popup;
    this.isSemanticallyClosed = options.isSemanticallyClosed;
    this.maxExitDurationMs = options.maxExitDurationMs ?? DEFAULT_MAX_EXIT_MS;
  }

  /**
   * Make the popup interactive and visible. Cancels any in-flight exit so a
   * reopen during the exit animation wins, and restores interactivity.
   */
  presentOpen(): void {
    this.cancelExit();
    this.popup.removeAttribute('inert');
    this.popup.removeAttribute('aria-hidden');
    this.popup.style.display = 'block';
  }

  /**
   * Begin the visual exit for an already semantically-closed popup. Interactivity
   * (inert + aria-hidden) is applied immediately so the closed popup cannot be
   * interacted with during the animation; only the visual display waits.
   * `immediate` forces instant display:none (disconnect / reduced motion path).
   */
  beginExit(immediate: boolean): void {
    this.cancelExit();
    this.popup.setAttribute('inert', '');
    this.popup.setAttribute('aria-hidden', 'true');

    if (immediate || this.popup.style.display === 'none') {
      this.popup.style.display = 'none';
      return;
    }

    this.popup.setAttribute('data-motion', CLOSING_MARKER);
    const duration = this.getExitDurationMs();
    if (duration <= 0) {
      this.finishExit();
      return;
    }

    // animationend optimizes normal completion; timeout handles missing/cancelled events.
    this.popup.addEventListener('animationend', this.onExitAnimationEnd);
    this.exitTimer = window.setTimeout(() => this.finishExit(), duration + EXIT_TIMER_GRACE_MS);
  }

  /**
   * Force the popup hidden and release all exit resources, without consulting
   * the animation. Used by disconnect cleanup where a mounted-but-not-interactive
   * popup must not survive. Idempotent.
   */
  hideImmediately(): void {
    this.cancelExit();
    this.popup.setAttribute('inert', '');
    this.popup.setAttribute('aria-hidden', 'true');
    this.popup.style.display = 'none';
  }

  /** Release all owned resources (timer, listener, marker). Idempotent. */
  cancelExit(): void {
    if (this.exitTimer !== null) {
      window.clearTimeout(this.exitTimer);
      this.exitTimer = null;
    }
    this.popup.removeEventListener('animationend', this.onExitAnimationEnd);
    this.popup.removeAttribute('data-motion');
  }

  /** True while a visual exit is pending (timer armed or marker present). */
  isExitPending(): boolean {
    return this.exitTimer !== null || this.popup.getAttribute('data-motion') === CLOSING_MARKER;
  }

  /** True if exit cleanup currently holds no resources. */
  isClean(): boolean {
    return this.exitTimer === null && this.popup.getAttribute('data-motion') === null;
  }

  private finishExit(): void {
    // Stale-safe: if a newer open has already begun (semantically open or the
    // closing marker was cleared), do not hide the freshly opened popup.
    if (!this.isSemanticallyClosed() || this.popup.getAttribute('data-motion') !== CLOSING_MARKER) return;
    this.cancelExit();
    this.popup.style.display = 'none';
  }

  /**
   * CSS animations may be disabled or customized by consumers; never wait
   * forever. Reduced motion short-circuits to an immediate exit.
   */
  private getExitDurationMs(): number {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
    const style = getComputedStyle(this.popup);
    const names = style.animationName.split(',').map((value) => value.trim());
    if (!names.length || names.every((name) => !name || name === 'none')) return 0;
    const toMs = (value: string): number => {
      const trimmed = value.trim();
      const parsed = Number.parseFloat(trimmed);
      if (!Number.isFinite(parsed)) return 0;
      return trimmed.endsWith('ms') ? parsed : trimmed.endsWith('s') ? parsed * 1000 : 0;
    };
    const durations = style.animationDuration.split(',');
    const delays = style.animationDelay.split(',');
    const counts = style.animationIterationCount.split(',');
    const maximum = names.reduce((max, name, index) => {
      if (!name || name === 'none') return max;
      const duration = toMs(durations[index % durations.length] ?? '0s');
      const delay = toMs(delays[index % delays.length] ?? '0s');
      const count = Number.parseFloat(counts[index % counts.length] ?? '1');
      const iterations = Number.isFinite(count) ? Math.max(0, count) : 1;
      return Math.max(max, Math.max(0, duration * iterations + delay));
    }, 0);
    return Math.min(maximum, this.maxExitDurationMs);
  }
}
