/**
 * Resolve the URL of the packaged Data Hub module worker (`dist/worker.mjs`).
 *
 * Consumers that want off-thread work (worker-scan, off-thread nav build, WorkerBridge) pass a
 * worker URL to `createModuleScanWorkerFactory` / `createModuleNavWorkerFactory` / `new
 * WorkerBridge(...)`. This helper returns the URL of the worker that ships alongside the built
 * library, so hosts don't have to hard-code a path or copy the worker by hand.
 *
 * Two supported ways to obtain the worker URL:
 *
 *  1. Package export subpath (RECOMMENDED, bundler-friendly):
 *
 *       new URL('@smilodon/data-hub/worker', import.meta.url)
 *
 *  2. This helper (ESM only; falls back gracefully):
 *
 *       import { dataHubWorkerUrl } from '@smilodon/data-hub';
 *       const url = dataHubWorkerUrl();   // e.g. new URL('worker.mjs', import.meta.url)
 *
 * In a CommonJS build (`require`) or where `import.meta.url` is unavailable, the helper returns
 * `null`; use the `./worker` export subpath instead. The worker is a CSP-safe ES module (loaded by
 * URL, not Blob, no eval / new Function).
 */
export function dataHubWorkerUrl(): URL | null {
  // `import.meta.url` is defined in ESM and in the browser. In the CJS build it is undefined.
  // Captured defensively so this module type-checks under both module systems.
  let metaUrl: string | undefined;
  try {
    const meta = (import.meta as { url?: string } | undefined);
    metaUrl = meta?.url;
  } catch {
    metaUrl = undefined;
  }
  if (!metaUrl) return null;
  try {
    return new URL('./worker.mjs', metaUrl);
  } catch {
    return null;
  }
}
