/**
 * WP E — packaged worker URL resolution.
 *
 * `dataHubWorkerUrl()` returns the URL of the shipped `dist/worker.mjs` when running as ESM
 * (where `import.meta.url` is available), and `null` under CJS / environments without
 * `import.meta.url` (the documented fallback; use the `./worker` export subpath there).
 */
import { describe, it, expect } from 'vitest';
import { dataHubWorkerUrl } from '../src/worker/worker-url';

describe('WP E — dataHubWorkerUrl', () => {
  it('resolves to the packaged worker.mjs in an ESM test environment', () => {
    const url = dataHubWorkerUrl();
    // Vitest runs the source as ESM, so import.meta.url is available.
    expect(url).toBeInstanceOf(URL);
    expect(url!.pathname.endsWith('/worker.mjs')).toBe(true);
  });
});
