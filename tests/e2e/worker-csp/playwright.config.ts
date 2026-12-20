import { defineConfig, devices } from '@playwright/test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

// Local Playwright web-server probes must not be sent through the developer's
// outbound HTTP proxy; proxy responses can make an unopened port look ready.
const localProxyBypass = ['localhost', '127.0.0.1', '::1'];
const existingProxyBypass = [process.env.NO_PROXY, process.env.no_proxy]
  .filter(Boolean)
  .flatMap((value) => value!.split(','));
const noProxy = [...new Set([...existingProxyBypass, ...localProxyBypass])].join(',');
process.env.NO_PROXY = noProxy;
process.env.no_proxy = noProxy;

const PORT = Number(process.env.WORKER_CSP_STATIC_PORT ?? 5191);

/**
 * Workstream B — WorkerManager strict-CSP browser verification.
 *
 * Serves the built `packages/core/dist` under two strict CSP routes (no
 * `unsafe-eval`): `/strict/` allows `worker-src 'self'`, `/blocked/` sets
 * `worker-src 'none'`. Exercises normal Core import, the static module worker
 * search path, main-thread fallback when workers are blocked, and asserts that
 * no dynamically reconstructed code executes.
 */
// Optional local override: point Chromium at a system-installed Chrome when the
// Playwright-managed browser download is unavailable (offline / restricted
// environments). CI relies on the standard Playwright-installed browsers.
const chromePath = process.env.SMILODON_CHROME_PATH;
const launchOptions = chromePath ? { executablePath: chromePath } : undefined;

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    headless: true,
    trace: 'retain-on-failure',
    ...(launchOptions ? { launchOptions } : {}),
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'node scripts/static-serve-worker-csp.mjs',
    cwd: repoRoot,
    url: `http://127.0.0.1:${PORT}/strict/index.html`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      WORKER_CSP_STATIC_PORT: String(PORT),
      WORKER_CSP_STATIC_ROOT: 'packages/core/dist',
    },
  },
});
