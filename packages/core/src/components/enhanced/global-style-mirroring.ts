/**
 * Global style mirroring lifecycle owner (W1-R2 extraction).
 *
 * This module owns the browser-platform responsibility of mirroring the
 * document's global stylesheets and theme context into an EnhancedSelect's
 * shadow root whenever custom rendering (option/group-header renderers or a
 * class map) is active.
 *
 * Ownership transferred here from EnhancedSelect:
 *   - global `<head>` MutationObserver
 *   - theme-context MutationObserver
 *   - the mirrored stylesheet container appended to the shadow root
 *   - the per-instance synchronization generation (stale-result guard)
 *   - external stylesheet resolution + CSS scoping/serialization
 *
 * What deliberately stays on EnhancedSelect:
 *   - the POLICY decision of *when* mirroring is required
 *     (renderer/class-map configuration)
 *   - the public diagnostics event (`globalStylesMirroringChanged`), surfaced
 *     through the injected `onChanged` callback so the public event boundary
 *     is unchanged.
 *
 * The shared bounded stylesheet-text cache is injected, not imported, so this
 * module never imports EnhancedSelect (no reverse edge, no cycle). The cache
 * stores only resolved text promises ({promise,lastUsed}); it retains no
 * component instances or DOM nodes. All DOM ownership is instance-local here.
 */

/** Scope class applied to the options container and prepended to mirrored selectors. */
export const MIRRORED_STYLES_SCOPE_CLASS = 'smilodon-mirrored-styles-scope';

/** Bounded LRU cache maximum for mirrored external stylesheet text. */
export const MIRRORED_STYLESHEET_CACHE_LIMIT = 32;

export interface MirroredStylesheetCacheEntry {
  promise: Promise<string | null>;
  lastUsed: number;
}

/**
 * Narrow host surface required by the mirroring subsystem. The concrete
 * EnhancedSelect satisfies this; passing this minimal shape keeps the
 * dependency direction one-way and avoids coupling to the selection engine.
 */
export interface GlobalStyleMirroringHost {
  /** The real host element (observed for theme-context mutations). */
  readonly hostElement: HTMLElement;
  readonly isConnected: boolean;
  readonly shadowRoot: ShadowRoot;
  matches(selectors: string): boolean;
  closest(selectors: string): Element | null;
  /** Resolved lazily because the options container is the theme projection target. */
  getOptionsContainer(): HTMLElement | null;
}

export interface GlobalStyleMirroringDeps {
  host: GlobalStyleMirroringHost;
  cache: Map<string, MirroredStylesheetCacheEntry>;
  cacheLimit: number;
  /** Bridges to the component's public diagnostics boundary. */
  onChanged: (detail: { enabled: boolean }) => void;
}

export class GlobalStyleMirroring {
  private readonly host: GlobalStyleMirroringHost;
  private readonly cache: Map<string, MirroredStylesheetCacheEntry>;
  private readonly cacheLimit: number;
  private readonly onChanged: (detail: { enabled: boolean }) => void;

  private _enabled = false;
  private _globalStylesObserver: MutationObserver | null = null;
  private _globalStylesContainer: HTMLElement | null = null;
  private _themeContextObserver: MutationObserver | null = null;
  private _globalStylesSyncToken = 0;

  constructor(deps: GlobalStyleMirroringDeps) {
    this.host = deps.host;
    this.cache = deps.cache;
    this.cacheLimit = deps.cacheLimit;
    this.onChanged = deps.onChanged;
  }

  /** Current observers/container, exposed for lifecycle verification. */
  get globalStylesObserver(): MutationObserver | null {
    return this._globalStylesObserver;
  }

  get themeContextObserver(): MutationObserver | null {
    return this._themeContextObserver;
  }

  get globalStylesContainer(): HTMLElement | null {
    return this._globalStylesContainer;
  }

  /**
   * Enable/disable policy target. Mirrors the original
   * EnhancedSelect#_setGlobalStylesMirroring semantics exactly.
   */
  setEnabled(enabled: boolean): void {
    if (this._enabled === enabled) {
      if (enabled && this.host.isConnected && !this._globalStylesObserver) {
        this._setup();
      }
      return;
    }

    this._enabled = enabled;
    this.onChanged({ enabled });

    if (enabled) {
      this._setup();
    } else {
      this.teardown();
    }
  }

  /**
   * Lifecycle cleanup: disconnect observers and remove the mirrored container.
   * The enabled flag is intentionally NOT cleared so a reconnect re-arms.
   */
  teardown(): void {
    if (this._globalStylesObserver) {
      this._globalStylesObserver.disconnect();
      this._globalStylesObserver = null;
    }

    if (this._themeContextObserver) {
      this._themeContextObserver.disconnect();
      this._themeContextObserver = null;
    }

    if (this._globalStylesContainer) {
      this._globalStylesContainer.remove();
      this._globalStylesContainer = null;
    }
  }

  private _setup(): void {
    if (typeof document === 'undefined') return;
    if (!this._enabled) return;

    this._setupThemeContextMirroring();
    this._mirrorDocumentStylesIntoShadow();

    if (this._globalStylesObserver) return;

    this._globalStylesObserver = new MutationObserver(() => {
      this._mirrorDocumentStylesIntoShadow();
    });

    this._globalStylesObserver.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
  }

  private _mirrorDocumentStylesIntoShadow(): void {
    if (typeof document === 'undefined') return;
    if (!this._enabled) return;

    const shadow = this.host.shadowRoot;
    if (!shadow) return;

    if (!this._globalStylesContainer) {
      this._globalStylesContainer = document.createElement('div');
      this._globalStylesContainer.setAttribute('data-smilodon-global-styles', '');
      shadow.appendChild(this._globalStylesContainer);
    }

    const container = this._globalStylesContainer;
    const syncToken = ++this._globalStylesSyncToken;
    const styleNodes = Array.from(document.querySelectorAll('style,link[rel="stylesheet"]'));

    void Promise.all(styleNodes.map((node, index) => this._createScopedGlobalStyleNode(node, index))).then((mirroredNodes) => {
      if (!this._globalStylesContainer || syncToken !== this._globalStylesSyncToken) return;
      container.replaceChildren(...mirroredNodes.filter((node): node is Node => Boolean(node)));
      this._syncMirroredThemeContext();
    });
  }

  private _setupThemeContextMirroring(): void {
    if (typeof document === 'undefined') return;

    this._syncMirroredThemeContext();

    if (this._themeContextObserver) return;

    this._themeContextObserver = new MutationObserver(() => {
      this._syncMirroredThemeContext();
    });

    const hostEl = this.host.hostElement;
    const targets = new Set<Node>([hostEl, document.documentElement]);
    if (document.body) {
      targets.add(document.body);
    }

    let ancestor: HTMLElement | null = hostEl.parentElement;
    while (ancestor) {
      targets.add(ancestor);
      ancestor = ancestor.parentElement;
    }

    targets.forEach((target) => {
      this._themeContextObserver?.observe(target, {
        attributes: true,
        attributeFilter: ['class', 'dark-mode', 'darkmode', 'data-theme', 'theme'],
      });
    });
  }

  private _syncMirroredThemeContext(): void {
    const scopeTarget = this.host.getOptionsContainer();
    if (!scopeTarget) return;

    const darkSelectors = [
      '.dark-mode',
      '.dark',
      '[dark-mode]',
      '[darkmode]',
      '[data-theme="dark"]',
      '[theme="dark"]',
    ];

    const isDark = darkSelectors.some((selector) => this.host.matches(selector) || Boolean(this.host.closest(selector)))
      || document.documentElement.matches('.dark-mode, .dark, [dark-mode], [darkmode], [data-theme="dark"], [theme="dark"]')
      || Boolean(document.body?.matches('.dark-mode, .dark, [dark-mode], [darkmode], [data-theme="dark"], [theme="dark"]'));

    scopeTarget.classList.toggle('dark', isDark);
    scopeTarget.classList.toggle('dark-mode', isDark);

    if (isDark) {
      scopeTarget.setAttribute('dark-mode', '');
      scopeTarget.setAttribute('data-theme', 'dark');
      scopeTarget.setAttribute('theme', 'dark');
    } else {
      scopeTarget.removeAttribute('dark-mode');
      scopeTarget.removeAttribute('data-theme');
      scopeTarget.removeAttribute('theme');
    }
  }

  private async _createScopedGlobalStyleNode(node: Element, index: number): Promise<Node | null> {
    if (node instanceof HTMLStyleElement) {
      return this._buildScopedStyleElement(node.textContent || '', String(index));
    }

    if (node instanceof HTMLLinkElement && node.href) {
      const credentials: RequestCredentials = node.crossOrigin === 'use-credentials' ? 'include' : 'same-origin';
      const cacheKey = `${node.href}|${credentials}`;
      let cacheEntry = this.cache.get(cacheKey);

      if (!cacheEntry) {
        cacheEntry = {
          promise: fetch(node.href, {
            credentials,
            mode: 'cors',
          })
            .then((response) => {
              if (!response.ok) return null;
              return response.text();
            })
            .catch(() => null),
          lastUsed: Date.now(),
        };

        this.cache.set(cacheKey, cacheEntry);
        this._pruneCache();
      } else {
        cacheEntry.lastUsed = Date.now();
      }

      const cssText = await cacheEntry.promise;
      if (cssText === null) {
        this.cache.delete(cacheKey);
        return null;
      }

      return this._buildScopedStyleElement(cssText, String(index));
    }

    return null;
  }

  private _pruneCache(): void {
    while (this.cache.size > this.cacheLimit) {
      let lruKey: string | undefined;
      let oldest = Infinity;

      for (const [key, entry] of this.cache.entries()) {
        if (entry.lastUsed < oldest) {
          oldest = entry.lastUsed;
          lruKey = key;
        }
      }

      if (!lruKey) return;
      this.cache.delete(lruKey);
    }
  }

  private _buildScopedStyleElement(cssText: string, id: string): HTMLStyleElement | null {
    const scopedCss = this._scopeMirroredCssText(cssText);
    if (!scopedCss.trim()) return null;

    const style = document.createElement('style');
    style.setAttribute('data-smilodon-global-style', id);
    style.textContent = scopedCss;
    return style;
  }

  private _scopeMirroredCssText(cssText: string): string {
    if (!cssText.trim()) return '';

    try {
      if (typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        return serializeScopedCssRules(Array.from(sheet.cssRules));
      }
    } catch (_error) {
      return this._scopeMirroredCssTextFallback(cssText);
    }

    return this._scopeMirroredCssTextFallback(cssText);
  }

  /**
   * Fallback CSS parser for environments where the CSSStyleSheet API is
   * unavailable (e.g. JSDOM). Simple text-based scoping; @-rules are skipped.
   */
  private _scopeMirroredCssTextFallback(cssText: string): string {
    if (!cssText.trim()) return '';

    const result: string[] = [];

    const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
    let match;

    while ((match = ruleRegex.exec(cssText)) !== null) {
      const selectorText = match[1].trim();
      const declarations = match[2].trim();

      if (selectorText.startsWith('@')) {
        continue;
      }

      const selectors = splitSelectorList(selectorText)
        .map((selector) => scopeMirroredSelector(selector))
        .filter(Boolean);

      if (selectors.length > 0) {
        result.push(`${selectors.join(', ')} { ${declarations} }`);
      }
    }

    return result.join('\n');
  }
}

function serializeScopedCssRules(rules: CSSRule[]): string {
  return rules.map((rule) => serializeScopedCssRule(rule)).filter(Boolean).join('\n');
}

function serializeScopedCssRule(rule: CSSRule): string {
  if (rule instanceof CSSStyleRule) {
    const selectors = splitSelectorList(rule.selectorText)
      .map((selector) => scopeMirroredSelector(selector))
      .filter(Boolean);

    if (selectors.length === 0) return '';
    return `${selectors.join(', ')} { ${rule.style.cssText} }`;
  }

  if (rule instanceof CSSMediaRule) {
    const nested = serializeScopedCssRules(Array.from(rule.cssRules));
    return nested ? `@media ${rule.conditionText} { ${nested} }` : '';
  }

  if (typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule) {
    const nested = serializeScopedCssRules(Array.from(rule.cssRules));
    return nested ? `@supports ${rule.conditionText} { ${nested} }` : '';
  }

  if (rule instanceof CSSFontFaceRule || rule instanceof CSSKeyframesRule) {
    return rule.cssText;
  }

  const nestedRule = rule as CSSRule & { cssRules?: CSSRuleList; name?: string; conditionText?: string };
  if (nestedRule.cssRules) {
    const nested = serializeScopedCssRules(Array.from(nestedRule.cssRules));
    if (!nested) return '';

    const ctorName = nestedRule.constructor?.name ?? '';
    if (ctorName.includes('Layer')) {
      return `@layer ${nestedRule.name ?? ''} { ${nested} }`;
    }
    if (ctorName.includes('Container')) {
      return `@container ${nestedRule.conditionText ?? ''} { ${nested} }`;
    }
  }

  return '';
}

function splitSelectorList(selectorText: string): string[] {
  const selectors: string[] = [];
  let current = '';
  let depthRound = 0;
  let depthSquare = 0;

  for (const char of selectorText) {
    if (char === '(') depthRound += 1;
    if (char === ')') depthRound = Math.max(0, depthRound - 1);
    if (char === '[') depthSquare += 1;
    if (char === ']') depthSquare = Math.max(0, depthSquare - 1);

    if (char === ',' && depthRound === 0 && depthSquare === 0) {
      if (current.trim()) selectors.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }

  if (current.trim()) selectors.push(current.trim());
  return selectors;
}

function scopeMirroredSelector(selector: string): string {
  const scopeClass = `.${MIRRORED_STYLES_SCOPE_CLASS}`;

  let scopedSelector = selector
    .replace(/(^|\s|>|\+|~)(:root|html|body)(?=\b|\s|[.#[:>+~]|$)/g, `$1${scopeClass}`);

  const themePatterns = [
    /\.dark-mode(?![\w-]|\\:)/g,
    /\.dark(?![\w-]|\\:)/g,
    /\[dark-mode\]/g,
    /\[darkmode\]/g,
    /\[data-theme=(?:"dark"|'dark'|dark)\]/g,
    /\[theme=(?:"dark"|'dark'|dark)\]/g,
  ];

  let injectedThemeScope = false;
  themePatterns.forEach((pattern) => {
    scopedSelector = scopedSelector.replace(pattern, (match) => {
      injectedThemeScope = true;
      return `${match}${scopeClass}`;
    });
  });

  if (!scopedSelector.includes(MIRRORED_STYLES_SCOPE_CLASS) && !injectedThemeScope) {
    scopedSelector = `${scopeClass} ${scopedSelector}`;
  }

  return scopedSelector;
}
