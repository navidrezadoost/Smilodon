import { defineConfig, devices } from "@playwright/test";

/**
 * Self-contained runner for the Issue #144 public-flow browser fixture.
 *
 * Instead of the long-lived Vite dev server used by the main configs, this
 * config serves the pre-built vanilla playground bundle through a tiny static
 * server so Playwright owns a single, short-lived process. It executes the
 * same public API surface (`updateConfig` + `completeDataRequest`) as the
 * vanilla playground, so the fixture stays representative.
 */
const PORT = Number(process.env.ISSUE144_STATIC_PORT ?? 5183);

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["json", { outputFile: "issue144-results.json" }], ["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    headless: true,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "node scripts/static-serve-issue144.mjs",
    cwd: "../..",
    url: `http://127.0.0.1:${PORT}/vanilla-demo.html`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      ISSUE144_STATIC_PORT: String(PORT),
      ISSUE144_STATIC_ROOT: "playground/dist/vanilla",
    },
  },
});
