/**
 * W1-R4B — PopupPresentation unit tests.
 *
 * Directly exercises the extracted popup-presentation subsystem in isolation
 * (no EnhancedSelect), proving it owns the DOM presentational lifecycle,
 * interactivity attributes, the exit resource, stale-safety, and cleanup.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PopupPresentation } from '../src/platform/web/popup-presentation';

function makePopup(): HTMLElement {
  const popup = document.createElement('div');
  popup.className = 'select-dropdown';
  document.body.appendChild(popup);
  return popup;
}

describe('PopupPresentation unit', () => {
  let popup: HTMLElement;
  let semanticallyClosed: boolean;
  let presentation: PopupPresentation;

  beforeEach(() => {
    popup = makePopup();
    semanticallyClosed = true;
    presentation = new PopupPresentation({
      popup,
      isSemanticallyClosed: () => semanticallyClosed,
    });
    vi.spyOn(presentation as any, 'getExitDurationMs').mockReturnValue(100);
  });

  afterEach(() => {
    popup.remove();
    vi.restoreAllMocks();
  });

  it('presentOpen makes the popup visible and interactive', () => {
    popup.setAttribute('inert', '');
    popup.setAttribute('aria-hidden', 'true');
    presentation.presentOpen();
    expect(popup.style.display).toBe('block');
    expect(popup.hasAttribute('inert')).toBe(false);
    expect(popup.hasAttribute('aria-hidden')).toBe(false);
    expect(presentation.isClean()).toBe(true);
  });

  it('beginExit applies interactivity immediately and marks the visual exit', () => {
    popup.style.display = 'block';
    semanticallyClosed = true;
    presentation.beginExit(false);
    expect(popup.getAttribute('data-motion')).toBe('closing');
    expect(popup.hasAttribute('inert')).toBe(true);
    expect(popup.getAttribute('aria-hidden')).toBe('true');
    expect(presentation.isExitPending()).toBe(true);
  });

  it('finish via animationend hides and releases resources', () => {
    popup.style.display = 'block';
    semanticallyClosed = true;
    presentation.beginExit(false);
    popup.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(popup.style.display).toBe('none');
    expect(presentation.isClean()).toBe(true);
  });

  it('immediate exit hides without arming the animation', () => {
    popup.style.display = 'block';
    semanticallyClosed = true;
    presentation.beginExit(true);
    expect(popup.style.display).toBe('none');
    expect(popup.hasAttribute('data-motion')).toBe(false);
    expect(presentation.isClean()).toBe(true);
  });

  it('cancelExit clears a pending exit and restores callers control', () => {
    popup.style.display = 'block';
    semanticallyClosed = true;
    presentation.beginExit(false);
    presentation.cancelExit();
    expect(popup.hasAttribute('data-motion')).toBe(false);
    expect(presentation.isClean()).toBe(true);
  });

  it('stale completion never hides a semantically-reopened popup', () => {
    popup.style.display = 'block';
    semanticallyClosed = true;
    presentation.beginExit(false);
    // A newer open happens: engine is open again, interactivity restored.
    semanticallyClosed = false;
    presentation.presentOpen();
    // Late animationend from the superseded exit must be a no-op.
    popup.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(popup.style.display).toBe('block');
    expect(presentation.isClean()).toBe(true);
  });

  it('hideImmediately is idempotent and leaves the popup hidden + inert', () => {
    presentation.hideImmediately();
    presentation.hideImmediately();
    expect(popup.style.display).toBe('none');
    expect(popup.hasAttribute('inert')).toBe(true);
    expect(popup.getAttribute('aria-hidden')).toBe('true');
    expect(presentation.isClean()).toBe(true);
  });

  it('the fallback timer completes an exit whose animationend never arrives', async () => {
    vi.spyOn(presentation as any, 'getExitDurationMs').mockReturnValue(5);
    popup.style.display = 'block';
    semanticallyClosed = true;
    presentation.beginExit(false);
    await vi.waitFor(() => expect(popup.style.display).toBe('none'), { timeout: 500 });
    expect(presentation.isClean()).toBe(true);
  });
});
