import { defineConfig, devices } from '@playwright/test';

/**
 * SM-DH-GA-01 · D1 — integrated multi-browser lifecycle qualification config.
 *
 * Serves the package root as a static site (so the built `dist/index.mjs` and the HTML driver are
 * reachable), then launches the requested REAL engines. By default all three engines
 * (Chromium, Firefox, WebKit) are configured as projects so a genuine cross-engine run is the norm.
 *
 * Selecting engines:
 *   - `QUALIFICATION_BROWSERS=chromium,firefox,webkit` (default: all three)
 *   - any subset, e.g. `QUALIFICATION_BROWSERS=chromium`
 *
 * Per-engine executable overrides (for locally-installed browsers that differ from the bundled
 * build) are honored via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, `PLAYWRIGHT_FIREFOX_EXECUTABLE`,
 * `PLAYWRIGHT_WEBKIT_EXECUTABLE`.
 *
 * A 100k real-IndexedDB lifecycle run is heavy; projects run serially (workers: 1) so timings are
 * not contaminated by cross-engine contention, and each stage's latency is reported for the report.
 */
const requested = (process.env.QUALIFICATION_BROWSERS || 'chromium,firefox,webkit')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

/**
 * The qualification server is a plain localhost HTTP static server. On hosts that export an ambient
 * proxy (`HTTP_PROXY` / `HTTPS_PROXY`, often set to a corporate or dev proxy), Playwright launches
 * the browsers WITH that proxy, and Firefox refuses to fetch any `use.proxy`-less localhost content
 * through it — every `page.goto('http://127.0.0.1:5178/...')` fails with `NS_ERROR_NET_ERROR_RESPONSE`
 * even though Chromium (which bypasses loopback by default) succeeds on the exact same server. Strip
 * proxy-related variables from the child browser env so all three engines talk to localhost directly.
 */
const PROXY_ENV_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy'];
const browserEnv: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) {
  if (v !== undefined && !PROXY_ENV_KEYS.includes(k)) browserEnv[k] = v;
}

const allProjects = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] }, envExe: 'PLAYWRIGHT_CHROMIUM_EXECUTABLE' },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] }, envExe: 'PLAYWRIGHT_FIREFOX_EXECUTABLE' },
  { name: 'webkit', use: { ...devices['Desktop Safari'] }, envExe: 'PLAYWRIGHT_WEBKIT_EXECUTABLE' },
] as const;

const projects = allProjects
  .filter((p) => requested.includes(p.name))
  .map((p) => {
    const exe = process.env[p.envExe];
    return {
      name: p.name,
      use: {
        ...p.use,
        launchOptions: {
          ...(exe ? { executablePath: exe } : {}),
          env: browserEnv,
        },
      },
    };
  });

export default defineConfig({
  testDir: '.',
  // Three focused scenarios share one config:
  //   - integrated-browser.spec.ts       — N=100k integrated lifecycle (D1);
  //   - runtime-evidence.spec.ts         — SM-DH-GA-01-R3 §3 idle-GC liveness / integrated sync / raw
  //                                        retained-storage accounting (small datasets, injected clock);
  //   - idle-gc-timer-ownership.spec.ts  — SM-199 native-default IdleGcScheduler timer ownership.
  testMatch: ['integrated-browser.spec.ts', 'runtime-evidence.spec.ts', 'idle-gc-timer-ownership.spec.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 15 * 60 * 1000,
  expect: { timeout: 30_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/qualification.json' }]],
  use: {
    headless: true,
    baseURL: 'http://127.0.0.1:5178',
  },
  projects,
  // NOTE: the static server is started (and stopped) by `run.mjs`, which launches Playwright after
  // binding the port, so Playwright's own webServer probing is not used here.
});
