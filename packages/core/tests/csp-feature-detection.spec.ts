/**
 * CSP feature detection — non-evaluating default contract
 * (TL-SMILODON-CORE-RELEASE-READINESS-001, Workstream B).
 *
 * The default detection surface (`CSPFeatures.*` except the opt-in `probe*`
 * methods, and `detectEnvironment()`) must:
 *   1. never compile or execute string code (no `eval`, no `new Function`);
 *   2. never report an optimistic `true` for an undeterminable capability;
 *   3. derive authorization only from declarative CSP information (meta tags).
 *
 * The only active probe is the opt-in `probeEval()` (tests dynamic-evaluation
 * authorization only). It is NOT exercised here (it would intentionally
 * evaluate code). There is no inline-script execution probe in the public API
 * (TL-SMILODON-CORE-RC-002, Task B): `probeInlineScripts()` was removed.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { CSPFeatures, detectEnvironment } from '../src/utils/security';

function clearCspMeta(): void {
  document.head
    .querySelectorAll('meta[http-equiv="Content-Security-Policy"]')
    .forEach((m) => m.remove());
}

function addCspMeta(content: string): HTMLMetaElement {
  const meta = document.createElement('meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', content);
  document.head.appendChild(meta);
  return meta;
}

/** Return the first stack frame that is not test-runner or jsdom internals. */
function callerFrame(): string {
  const stack = new Error().stack ?? '';
  const frames = stack.split('\n').slice(2);
  const internal = /node_modules\/(vitest|@vitest|nwsapi|jsdom|parse5|cssstyle|whatwg-url|tough-cookie|saxes)/;
  for (const frame of frames) {
    if (!internal.test(frame)) return frame;
  }
  return '';
}

/**
 * Record every `Function` construction and `eval` call. Calls originating from
 * jsdom's selector engine (`nwsapi` compiles selectors with `Function`) are
 * expected and not attributed to product code, so the proxy only records when
 * the calling frame belongs to the core source tree.
 */
function guardDynamicEvaluation() {
  const originalFunction = globalThis.Function;
  const functionCalls: string[] = [];
  const FunctionProxy = new Proxy(originalFunction, {
    apply(target, thisArg, args) {
      const frame = callerFrame();
      if (/packages\/core\/src\//.test(frame)) functionCalls.push(String(args[0] ?? ''));
      return Reflect.apply(target as (...a: unknown[]) => unknown, thisArg, args);
    },
    construct(target, args, newTarget) {
      const frame = callerFrame();
      if (/packages\/core\/src\//.test(frame)) functionCalls.push(String(args[0] ?? ''));
      return Reflect.construct(target as new (...a: unknown[]) => unknown, args, newTarget);
    },
  });
  (globalThis as unknown as { Function: typeof Function }).Function =
    FunctionProxy as unknown as typeof Function;
  const evalCalls: string[] = [];
  const originalEval = globalThis.eval;
  const evalSpy = (source: string) => {
    const frame = callerFrame();
    if (/packages\/core\/src\//.test(frame)) evalCalls.push(String(source));
    return originalEval(source);
  };
  (globalThis as unknown as { eval: typeof eval }).eval = evalSpy as unknown as typeof eval;
  return {
    evalCalls,
    functionCalls,
    restore() {
      (globalThis as unknown as { Function: typeof Function }).Function = originalFunction;
      (globalThis as unknown as { eval: typeof eval }).eval = originalEval;
    },
  };
}

describe('CSP feature detection — non-evaluating defaults', () => {
  afterEach(() => {
    clearCspMeta();
  });

  it('default detection performs no eval and no Function construction', () => {
    const guard = guardDynamicEvaluation();
    let thrown: unknown;
    let evalCalls: string[] = [];
    let functionCalls: string[] = [];
    try {
      CSPFeatures.hasInlineScripts();
      CSPFeatures.hasEval();
      CSPFeatures.canCreateWorkers();
      CSPFeatures.hasWorkers();
      CSPFeatures.hasSharedArrayBuffer();
      CSPFeatures.isSandboxed();
      CSPFeatures.getCSPDirectives();
      detectEnvironment();
      evalCalls = [...guard.evalCalls];
      functionCalls = [...guard.functionCalls];
    } catch (error) {
      thrown = error;
    } finally {
      guard.restore();
    }
    expect(thrown).toBeUndefined();
    expect(evalCalls).toEqual([]);
    expect(functionCalls).toEqual([]);
  });

  it('reports false (never optimistic true) when no declarative policy is observed', () => {
    clearCspMeta();
    expect(CSPFeatures.hasInlineScripts()).toBe(false);
    expect(CSPFeatures.hasEval()).toBe(false);
    const env = detectEnvironment();
    expect(env.canUseInlineScripts).toBe(false);
    expect(env.canUseEval).toBe(false);
  });

  it('grants inline-script authorization only with an explicit unsafe-inline source', () => {
    clearCspMeta();
    addCspMeta("script-src 'self'");
    expect(CSPFeatures.hasInlineScripts()).toBe(false);

    clearCspMeta();
    addCspMeta("script-src 'self' 'unsafe-inline'");
    expect(CSPFeatures.hasInlineScripts()).toBe(true);
  });

  it('grants dynamic-evaluation authorization only with an explicit unsafe-eval source', () => {
    clearCspMeta();
    addCspMeta("script-src 'self' 'unsafe-inline'");
    expect(CSPFeatures.hasEval()).toBe(false);

    clearCspMeta();
    addCspMeta("script-src 'self' 'unsafe-eval'");
    expect(CSPFeatures.hasEval()).toBe(true);
  });

  it('falls back to default-src for script directives', () => {
    clearCspMeta();
    addCspMeta("default-src 'self' 'unsafe-eval'");
    expect(CSPFeatures.hasEval()).toBe(true);
    expect(CSPFeatures.hasInlineScripts()).toBe(false);
  });

  it('requires every declared meta policy to grant the keyword', () => {
    clearCspMeta();
    addCspMeta("script-src 'self' 'unsafe-eval'");
    addCspMeta("script-src 'self'");
    expect(CSPFeatures.hasEval()).toBe(false);
  });

  it('canCreateWorkers() reflects the Worker global and declarative worker-src/child-src', () => {
    clearCspMeta();
    const hasWorkerGlobal = CSPFeatures.hasWorkers();
    expect(CSPFeatures.canCreateWorkers()).toBe(hasWorkerGlobal);

    addCspMeta("worker-src 'none'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);

    clearCspMeta();
    addCspMeta("worker-src 'self'");
    expect(CSPFeatures.canCreateWorkers()).toBe(hasWorkerGlobal);

    clearCspMeta();
    addCspMeta("child-src 'none'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);
  });

  it('canCreateWorkers() intersects conflicting policies — restrictive cannot be overridden', () => {
    clearCspMeta();
    // Restrictive declared first, permissive second: must be false.
    addCspMeta("worker-src 'none'");
    addCspMeta("worker-src 'self'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);

    clearCspMeta();
    // Permissive declared first, restrictive second: must be false.
    addCspMeta("worker-src 'self'");
    addCspMeta("worker-src 'none'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);

    clearCspMeta();
    // Two permissive policies: true (when the Worker global exists).
    addCspMeta("worker-src 'self'");
    addCspMeta("worker-src 'self' https://cdn.example");
    expect(CSPFeatures.canCreateWorkers()).toBe(CSPFeatures.hasWorkers());

    clearCspMeta();
    // A policy with an unrelated directive does not constrain workers and must
    // not loosen the restrictive policy.
    addCspMeta("worker-src 'none'");
    addCspMeta("img-src *");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);
  });

  it('canCreateWorkers() follows the CSP3 fallback chain worker-src → child-src → script-src → default-src', () => {
    clearCspMeta();
    // script-src fallback restricts workers when worker-src/child-src absent.
    addCspMeta("script-src 'none'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);

    clearCspMeta();
    // default-src fallback restricts workers.
    addCspMeta("default-src 'none'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);

    clearCspMeta();
    // worker-src wins over a restrictive script-src in the same policy.
    addCspMeta("script-src 'none'; worker-src 'self'");
    expect(CSPFeatures.canCreateWorkers()).toBe(CSPFeatures.hasWorkers());

    clearCspMeta();
    // child-src wins over a restrictive script-src in the same policy.
    addCspMeta("script-src 'none'; child-src 'self'");
    expect(CSPFeatures.canCreateWorkers()).toBe(CSPFeatures.hasWorkers());

    clearCspMeta();
    // A permissive policy and a fallback-restrictive policy still intersect to false.
    addCspMeta("worker-src 'self'");
    addCspMeta("default-src 'none'");
    expect(CSPFeatures.canCreateWorkers()).toBe(false);
  });

  it('exposes probeEval() as the only opt-in active probe and no inline-script probe (RC-002 Task B)', () => {
    expect(typeof CSPFeatures.probeEval).toBe('function');
    expect((CSPFeatures as unknown as Record<string, unknown>).probeInlineScripts).toBeUndefined();
    // hasInlineScripts() remains the non-evaluating conservative query.
    clearCspMeta();
    addCspMeta("script-src 'none'");
    expect(CSPFeatures.hasInlineScripts()).toBe(false);
  });

  it('detectEnvironment() stays conservative and consistent with meta-tag policy', () => {
    clearCspMeta();
    addCspMeta("default-src 'self'; script-src 'self'");
    const env = detectEnvironment();
    expect(env.canUseEval).toBe(false);
    expect(env.canUseInlineScripts).toBe(false);
    expect(env.canUseWorkers).toBe(CSPFeatures.hasWorkers());
    expect(env.cspDirectives).toContain("default-src 'self'; script-src 'self'");
  });
});
