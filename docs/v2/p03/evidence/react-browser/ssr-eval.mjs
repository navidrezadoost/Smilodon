// P03-S4 — RB-10 SSR-safety probe.
//
// Imports the BUILT packages in a pure-Node context (no DOM, no IndexedDB) to prove module
// evaluation does not touch browser-only resources at import time. The binding's own dist is
// checked directly; the peer @smilodon/data-hub is checked because importing the binding must
// not surface a top-level browser access from Data Hub either. A tiny React stub satisfies the
// `react` peer import so the binding module can evaluate without a full React runtime.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const REPO = resolve(new URL('.', import.meta.url).pathname, '../../../../..');

// Provide a minimal `react` shim so the binding's `import {useState,...} from 'react'` resolves.
const REACT_SHIM = `
const noop = () => {};
export const useState = (v) => [typeof v === 'function' ? v() : v, noop];
export const useEffect = noop;
export const useMemo = (f) => f();
export const useRef = (v) => ({ current: v });
export const useCallback = (f) => f;
export default {};
`;

// A tiny ESM loader hook: resolve `react` to the shim; pass everything else through.
const loaderSource = `
export async function resolve(specifier, context, next) {
  if (specifier === 'react') {
    return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(REACT_SHIM)}), shortCircuit: true };
  }
  return next(specifier, context);
}
`;
const loaderUrl = 'data:text/javascript,' + encodeURIComponent(loaderSource);
register(loaderUrl);

export default async function run() {
  const checks = {};
  // Guard: prove browser globals are ABSENT in this context.
  checks.windowAbsent = typeof globalThis.window === 'undefined';
  checks.indexedDbAbsent = typeof globalThis.indexedDB === 'undefined';
  checks.documentAbsent = typeof globalThis.document === 'undefined';

  let binding;
  try {
    binding = await import(pathToFileURL(resolve(REPO, 'packages/data-hub-react/dist/index.mjs')).href);
    checks.bindingImportOk = true;
  } catch (e) {
    checks.bindingImportOk = false;
    checks.bindingImportError = String(e && e.message);
  }
  if (binding) {
    checks.hasUseDataHubSelect = typeof binding.useDataHubSelect === 'function';
    checks.hasCreateDataHubItemSource = typeof binding.createDataHubItemSource === 'function';
  }

  // Importing Data Hub directly must also not throw at module-eval time.
  try {
    const dh = await import(pathToFileURL(resolve(REPO, 'packages/data-hub/dist/index.mjs')).href);
    checks.dataHubImportOk = true;
    checks.hasScopedHub = typeof dh.ScopedHub === 'function';
  } catch (e) {
    checks.dataHubImportOk = false;
    checks.dataHubImportError = String(e && e.message);
  }

  const ok =
    checks.windowAbsent &&
    checks.indexedDbAbsent &&
    checks.documentAbsent &&
    checks.bindingImportOk === true &&
    checks.hasUseDataHubSelect === true &&
    checks.hasCreateDataHubItemSource === true &&
    checks.dataHubImportOk === true &&
    checks.hasScopedHub === true;
  return { ok, detail: checks };
}
