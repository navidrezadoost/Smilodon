import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'crypto';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { DEFAULT_ENHANCED_SELECT_STYLES } from '../src/components/enhanced/default-styles';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

/**
 * W1-R1 — Static stylesheet boundary golden parity guard.
 *
 * The digest below was captured from the pinned parent revision
 * bf1738746d1822897438a88ecd91fd3d67e1d222 (Core 1.23.3) BEFORE the
 * extraction, using both:
 *   1. Source extraction of the original `style.textContent = ...` template literal, and
 *   2. Runtime capture of `shadowRoot` default `<style>.textContent` in jsdom.
 * Both methods produced identical bytes (see docs/architecture/recovery/w1-r1/).
 *
 * This test fails if a single CSS character, whitespace byte, selector, token,
 * or rule ordering changes. Do not regenerate this digest to make a diff pass;
 * it is an immutable reference to the pre-extraction behavior.
 */
const GOLDEN = {
  sha256: '3c7670ab8fbbde414682ff161b70aeaa47cd3799733f34b57eb8fe0c928fa961',
  charLength: 71952,
  byteLength: 75786,
} as const;

const digest = (value: string) => {
  const bytes = Buffer.from(value, 'utf8');
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    charLength: value.length,
    byteLength: bytes.length,
  };
};

const defaultStyleOf = (el: EnhancedSelect): HTMLStyleElement => {
  const styles = Array.from(el.shadowRoot!.querySelectorAll('style'));
  const found = styles.find((s) => !s.hasAttribute('data-smilodon-global-style'));
  expect(found).toBeTruthy();
  return found as HTMLStyleElement;
};

describe('W1-R1 default stylesheet boundary', () => {
  let el: EnhancedSelect;

  beforeEach(async () => {
    el = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(el);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  afterEach(() => {
    el.remove();
  });

  it('module constant is byte-for-byte identical to the pinned golden baseline', () => {
    const actual = digest(DEFAULT_ENHANCED_SELECT_STYLES);
    expect(actual.sha256).toBe(GOLDEN.sha256);
    expect(actual.charLength).toBe(GOLDEN.charLength);
    expect(actual.byteLength).toBe(GOLDEN.byteLength);
  });

  it('a freshly constructed instance installs exactly the golden default stylesheet', () => {
    const css = defaultStyleOf(el).textContent ?? '';
    expect(css).toBe(DEFAULT_ENHANCED_SELECT_STYLES);
    expect(digest(css).sha256).toBe(GOLDEN.sha256);
  });

  it('installs the default stylesheet as the first child of the shadow root', () => {
    const firstElement = el.shadowRoot!.firstElementChild as HTMLElement;
    expect(firstElement).toBeTruthy();
    expect(firstElement.tagName).toBe('STYLE');
    expect(firstElement.hasAttribute('data-smilodon-global-style')).toBe(false);
    expect(firstElement).toBe(defaultStyleOf(el));
  });

  it('preserves stylesheet insertion ordering relative to subsequent DOM assembly', () => {
    // The default <style> must precede the rendered structural children.
    const children = Array.from(el.shadowRoot!.children);
    const styleIndex = children.findIndex(
      (n) => n.tagName === 'STYLE' && !n.hasAttribute('data-smilodon-global-style'),
    );
    expect(styleIndex).toBe(0);
    expect(children.length).toBeGreaterThan(1);
  });

  it('preserves independent DOM ownership across multiple instances', () => {
    const second = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(second);

    const firstStyle = defaultStyleOf(el);
    const secondStyle = defaultStyleOf(second);

    expect(firstStyle).not.toBe(secondStyle);
    expect(firstStyle.ownerDocument).toBe(document);
    expect(secondStyle.ownerDocument).toBe(document);
    expect(digest(firstStyle.textContent ?? '').sha256).toBe(GOLDEN.sha256);
    expect(digest(secondStyle.textContent ?? '').sha256).toBe(GOLDEN.sha256);

    second.remove();
  });

  it('does not duplicate the default stylesheet across disconnect/reconnect', () => {
    const before = el.shadowRoot!.querySelectorAll('style:not([data-smilodon-global-style])').length;
    expect(before).toBe(1);

    el.remove();
    document.body.appendChild(el);

    const after = el.shadowRoot!.querySelectorAll('style:not([data-smilodon-global-style])').length;
    expect(after).toBe(before);
    expect(defaultStyleOf(el).textContent).toBe(DEFAULT_ENHANCED_SELECT_STYLES);
  });

  it('retains RTL, dark-mode, reduced-motion and CSS-layer rules from the golden baseline', () => {
    const css = defaultStyleOf(el).textContent ?? '';
    // Logical / RTL properties
    expect(css).toContain('padding-inline-end');
    // Dark-mode selectors
    expect(css).toContain(':host-context([data-theme="dark"])');
    // Reduced motion
    expect(css).toMatch(/prefers-reduced-motion/);
    // CSS layers
    expect(css).toContain('@layer smilodon-input-content-fallback');
    // Representative theme token
    expect(css).toContain('--select-accent');
  });
});
