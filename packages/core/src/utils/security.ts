/**
 * Security utilities for CSP-compliant environments.
 * All utilities are opt-in and do not run by default.
 */

/**
 * HTML Sanitizer interface - developers must provide their own implementation
 * (e.g., DOMPurify) or use the no-op default.
 */
export interface HTMLSanitizer {
  sanitize(html: string): string;
}

/**
 * No-op sanitizer - DOES NOT sanitize HTML.
 * Used by default to avoid forcing a dependency on sanitizer libraries.
 * Developers using untrusted data MUST provide a real sanitizer.
 */
class NoOpSanitizer implements HTMLSanitizer {
  sanitize(html: string): string {
    return html;
  }
}

/**
 * Registry for custom sanitizer implementation.
 * Defaults to no-op - developers must explicitly set a sanitizer.
 */
let globalSanitizer: HTMLSanitizer = new NoOpSanitizer();

/**
 * Set a custom HTML sanitizer (e.g., DOMPurify).
 * 
 * @example
 * import DOMPurify from 'dompurify';
 * setHTMLSanitizer({
 *   sanitize: (html) => DOMPurify.sanitize(html)
 * });
 */
export function setHTMLSanitizer(sanitizer: HTMLSanitizer): void {
  globalSanitizer = sanitizer;
}

/**
 * Reset to the default no-op sanitizer.
 * Mainly for testing purposes.
 */
export function resetHTMLSanitizer(): void {
  globalSanitizer = new NoOpSanitizer();
}

/**
 * Get the current HTML sanitizer.
 */
export function getHTMLSanitizer(): HTMLSanitizer {
  return globalSanitizer;
}

/**
 * Sanitize HTML using the registered sanitizer.
 * WARNING: Default is no-op! Set a real sanitizer for untrusted content.
 * 
 * @param html - HTML string to sanitize
 * @returns Sanitized HTML string
 */
export function sanitizeHTML(html: string): string {
  return globalSanitizer.sanitize(html);
}

/**
 * Create a text node (CSP-safe alternative to innerHTML for text content).
 * 
 * @param text - Text content
 * @returns Text node
 */
export function createTextNode(text: string): Text {
  return document.createTextNode(text);
}

/**
 * Set text content safely (CSP-compliant).
 * 
 * @param element - Target element
 * @param text - Text content
 */
export function setTextContent(element: Element, text: string): void {
  element.textContent = text;
}

/**
 * Create an element with attributes (CSP-safe).
 * No inline styles or event handlers.
 * 
 * @param tagName - HTML tag name
 * @param attributes - Element attributes (excluding style and on* handlers)
 * @param textContent - Optional text content
 * @returns Created element
 */
export function createElement(
  tagName: string,
  attributes?: Record<string, string>,
  textContent?: string
): HTMLElement {
  const el = document.createElement(tagName);
  
  if (attributes) {
    for (const [key, value] of Object.entries(attributes)) {
      // Block dangerous attributes
      if (key.startsWith('on') || key === 'style') {
        console.warn(`[NativeSelect Security] Blocked attribute: ${key}`);
        continue;
      }
      el.setAttribute(key, value);
    }
  }
  
  if (textContent !== undefined) {
    el.textContent = textContent;
  }
  
  return el;
}

/**
 * Set CSS custom properties (CSP-safe way to style elements).
 * 
 * @param element - Target element
 * @param properties - CSS custom properties (e.g., { '--color': 'red' })
 */
export function setCSSProperties(element: HTMLElement, properties: Record<string, string>): void {
  for (const [key, value] of Object.entries(properties)) {
    if (!key.startsWith('--')) {
      console.warn(`[NativeSelect Security] CSS property must start with --: ${key}`);
      continue;
    }
    element.style.setProperty(key, value);
  }
}

/**
 * Feature detection utilities for CSP-restricted environments.
 *
 * Detection is intentionally NON-EVALUATING: no default predicate compiles or
 * executes string code (`eval`, `new Function`, string `setTimeout`). Active
 * probes for dynamic-evaluation permissions trigger `SecurityPolicyViolation`
 * reports under a strict CSP, so they are opt-in only.
 *
 * Capability distinctions:
 *   - inline-script authorization  → `hasInlineScripts` / `detectEnvironment().canUseInlineScripts`
 *   - dynamic-evaluation authorization → `hasEval` / `detectEnvironment().canUseEval`
 *   - Worker global availability   → `hasWorkers` / `detectEnvironment().canUseWorkers`
 *   - Worker creation permission   → `canCreateWorkers` (policy pre-check, not a guarantee)
 *   - runtime execution success    → observed by the caller (e.g. WorkerManager)
 */
export const CSPFeatures = {
  /**
   * Whether inline script execution is authorized.
   *
   * This is determined from declarative CSP information only (meta tags in
   * `document`). Response-header policies are not observable from script, so
   * when no policy source is available this conservatively reports `false`
   * rather than optimistically probing (`new Function`), which would emit a
   * CSP violation report under strict policies.
   */
  hasInlineScripts(): boolean {
    return policyGrantsKeyword(getCSPDirectiveSources('script-src'), "'unsafe-inline'");
  },

  /**
   * Whether dynamic code evaluation (`eval`, `new Function`) is authorized.
   *
   * Non-evaluating and conservative: reports `true` only when a declarative
   * policy source explicitly grants `'unsafe-eval'`. Unknown sources report
   * `false`. Use `CSPFeatures.probeEval()` for an opt-in active probe.
   */
  hasEval(): boolean {
    return policyGrantsKeyword(getCSPDirectiveSources('script-src'), "'unsafe-eval'");
  },

  /**
   * Opt-in active probe: attempts `eval('true')` and reports whether dynamic
   * evaluation (`eval` / `new Function`) is permitted at runtime.
   *
   * Contract: this tests **dynamic evaluation** authorization only — it does
   * not and cannot test inline-script authorization. Use `hasEval()` for a
   * non-evaluating conservative query.
   *
   * WARNING: under a restrictive CSP this necessarily emits a
   * `SecurityPolicyViolationEvent` (and browser console report). The default
   * detection paths never call this.
   */
  probeEval(): boolean {
    try {
      // eslint-disable-next-line no-eval
      eval('true');
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Check if SharedArrayBuffer is available.
   * Required for some Worker features, blocked without COOP/COEP headers.
   */
  hasSharedArrayBuffer(): boolean {
    return typeof SharedArrayBuffer !== 'undefined';
  },

  /**
   * Check if the Worker global is available (availability only — not a
   * guarantee that worker creation is permitted by policy).
   */
  hasWorkers(): boolean {
    try {
      return typeof Worker !== 'undefined';
    } catch {
      return false;
    }
  },

  /**
   * Policy pre-check for Worker creation: `true` when the Worker global exists
   * and every declarative policy that constrains workers permits creation.
   *
   * Multiple `<meta>` CSP policies are enforced by the browser as their
   * **intersection** (a request must satisfy every applicable policy), so a
   * restrictive policy cannot be overridden by another permissive one: e.g.
   * `worker-src 'none'` plus `worker-src 'self'` reports `false`.
   *
   * Per-policy directive fallback follows CSP3: `worker-src` → `child-src` →
   * `script-src` → `default-src`. A policy that declares none of these does not
   * constrain workers and is ignored.
   *
   * Not a guarantee: response-header policies are invisible to script and a
   * policy may still block the request at runtime. When no declarative policy
   * is observable this returns `true` (the absence of declarative information
   * is not treated as a denial — the browser will still enforce any header
   * policy at runtime). Callers must treat Worker creation as fallible
   * (`new Worker` in try/catch) and observe actual execution success.
   */
  canCreateWorkers(): boolean {
    if (!CSPFeatures.hasWorkers()) return false;
    const policies = getCSPDirectiveSources('worker-src');
    if (policies.length === 0) return true; // no declarative policy observed
    // Intersection semantics: every policy that constrains workers must allow.
    return policies.every((sources) => sources.length > 0 && !sources.includes("'none'"));
  },

  /**
   * Check if we're in a sandboxed iframe.
   */
  isSandboxed(): boolean {
    try {
      // Sandboxed iframes may not have access to parent
      return window !== window.parent && !window.parent;
    } catch {
      return true;
    }
  },

  /**
   * Check CSP policy via meta tag or SecurityPolicyViolationEvent.
   */
  getCSPDirectives(): string[] {
    const metaTags = document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
    const directives: string[] = [];
    
    metaTags.forEach((meta) => {
      const content = meta.getAttribute('content');
      if (content) {
        directives.push(content);
      }
    });
    
    return directives;
  }
};

/**
 * Per-directive fallback chains per CSP3 §6.2.1 (effective directive lookup).
 * Each policy is evaluated independently: the first directive present in the
 * chain supplies that policy's source list; if none is present, that policy
 * does not constrain the request.
 */
const DIRECTIVE_FALLBACK_CHAIN: Record<string, readonly string[]> = {
  'script-src': ['script-src', 'default-src'],
  'worker-src': ['worker-src', 'child-src', 'script-src', 'default-src'],
  'child-src': ['child-src', 'default-src'],
};

/**
 * Parse declarative CSP source lists for a directive from `<meta>` tags.
 * Returns one array per policy that effectively constrains the directive,
 * applying that policy's CSP3 fallback chain (e.g. for `worker-src`:
 * `worker-src` → `child-src` → `script-src` → `default-src`).
 * Header-delivered policies are not observable from script.
 */
function getCSPDirectiveSources(directive: 'script-src' | 'worker-src' | 'child-src'): string[][] {
  const policies: string[][] = [];
  if (typeof document === 'undefined') return policies;
  const chain = DIRECTIVE_FALLBACK_CHAIN[directive];
  const metaTags = document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
  metaTags.forEach((meta) => {
    const content = meta.getAttribute('content');
    if (!content) return;
    const directives = new Map<string, string>();
    for (const part of content.split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const tokens = trimmed.split(/\s+/);
      const name = tokens[0].toLowerCase();
      if (!directives.has(name)) directives.set(name, tokens.slice(1).join(' '));
    }
    let declared: string | undefined;
    for (const candidate of chain) {
      if (directives.has(candidate)) {
        declared = directives.get(candidate);
        break;
      }
    }
    if (declared === undefined) return;
    policies.push(declared.split(/\s+/).filter(Boolean).map((s) => s.toLowerCase()));
  });
  return policies;
}

/**
 * True only when every declared policy explicitly grants the keyword to the
 * evaluated source list. With no declarative policy observed, returns `false`
 * (conservative: unknown is not permission).
 */
function policyGrantsKeyword(policies: string[][], keyword: string): boolean {
  if (policies.length === 0) return false;
  return policies.every((sources) => sources.includes(keyword));
}

/**
 * Runtime environment checks for degraded features.
 *
 * `canUseInlineScripts` / `canUseEval` are conservative: `true` only when a
 * declarative meta-tag policy explicitly grants the keyword, otherwise `false`.
 * They are not active probes and never trigger CSP violation reports.
 */
export interface EnvironmentCapabilities {
  canUseWorkers: boolean;
  canUseSharedArrayBuffer: boolean;
  canUseInlineScripts: boolean;
  canUseEval: boolean;
  isSandboxed: boolean;
  cspDirectives: string[];
}

/**
 * Detect environment capabilities once at initialization.
 */
export function detectEnvironment(): EnvironmentCapabilities {
  return {
    canUseWorkers: CSPFeatures.hasWorkers(),
    canUseSharedArrayBuffer: CSPFeatures.hasSharedArrayBuffer(),
    canUseInlineScripts: CSPFeatures.hasInlineScripts(),
    canUseEval: CSPFeatures.hasEval(),
    isSandboxed: CSPFeatures.isSandboxed(),
    cspDirectives: CSPFeatures.getCSPDirectives()
  };
}

/**
 * Validation for untrusted HTML in templates.
 * Logs warning if no sanitizer is configured.
 */
export function validateTemplate(html: string, source: string): string {
  if (globalSanitizer instanceof NoOpSanitizer) {
    console.warn(
      `[NativeSelect Security] Template from "${source}" contains HTML but no sanitizer is configured. ` +
      `This may be unsafe if the content is untrusted. ` +
      `Call setHTMLSanitizer() with a sanitizer like DOMPurify.`
    );
  }
  return sanitizeHTML(html);
}

/**
 * Check if a string looks like it might contain executable code.
 */
export function containsSuspiciousPatterns(str: string): boolean {
  const patterns = [
    /<script/i,
    /javascript:/i,
    /on\w+\s*=/i, // event handlers like onclick=
    /eval\s*\(/i,
    /Function\s*\(/i,
    /setTimeout\s*\(/i,
    /setInterval\s*\(/i
  ];
  
  return patterns.some(pattern => pattern.test(str));
}

/**
 * Escape HTML entities for text content.
 */
export function escapeHTML(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Escape attribute values.
 */
export function escapeAttribute(attr: string): string {
  return attr
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
