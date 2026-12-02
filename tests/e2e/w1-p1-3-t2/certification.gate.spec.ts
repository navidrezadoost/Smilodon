/**
 * W1-P1.3 certification identity — FAIL-CLOSED NEGATIVE CONTROLS (R18E).
 *
 * These tests prove that the certification gate CANNOT be satisfied by anything
 * other than the exact recorded Chromium build. They are deterministic and do
 * not depend on a browser launching for the negative cases: they drive the pure
 * `evaluateCertificationIdentity` / `requireCertifiedChromium` functions with a
 * synthetic Browser/BrowserType whose version/engine we control, so every
 * rejection path is exercised reliably regardless of the host environment.
 *
 * A single positive control launches the real browser via the normal Playwright
 * `page` fixture to prove the certified build PASSES the gate (so the gate is
 * not vacuously failing).
 *
 * Run via the dedicated T2 certification config (Chromium-only project):
 *   npx playwright test --config=tests/e2e/w1-p1-3-t2/playwright.config.ts \
 *     certification.gate.spec.ts
 *
 * Named with `.spec.ts` (not `.t2.spec.ts`) so it is NOT collected by the T2
 * keyboard suite proper, but IS collected by the dedicated config's broad
 * `testMatch`. It is excluded from the general cross-browser projects via the
 * root config's w1-p1-3-t[23] testIgnore.
 */
import { test, expect, chromium } from '@playwright/test';
import type { Browser, BrowserType } from '@playwright/test';
import {
  CERTIFIED_CHROMIUM,
  CERTIFICATION_OVERRIDE_ENV,
  CERTIFICATION_EXPECTED_VERSION_ENV,
  CERTIFICATION_PATH_ENV,
  evaluateCertificationIdentity,
  requireCertifiedChromium,
  resolveCertificationExecutable,
} from './certification';

/** Minimal synthetic Browser stub — only `version()` is read by the gate. */
function fakeBrowser(version: string): Browser {
  return { version: () => version } as unknown as Browser;
}

/** Minimal synthetic BrowserType stub — only `name()` is read by the gate. */
function fakeBrowserType(name: 'chromium' | 'firefox' | 'webkit'): BrowserType {
  return { name: () => name } as unknown as BrowserType;
}

function clearOverrideEnv() {
  delete process.env[CERTIFICATION_OVERRIDE_ENV];
  delete process.env[CERTIFICATION_EXPECTED_VERSION_ENV];
  delete process.env[CERTIFICATION_PATH_ENV];
}

test.describe('certification gate — fail-closed negative controls', () => {
  test.afterEach(() => {
    clearOverrideEnv();
  });

  test('POSITIVE CONTROL: the recorded Chromium build is certified', () => {
    clearOverrideEnv();
    const identity = evaluateCertificationIdentity(fakeBrowser(CERTIFIED_CHROMIUM), fakeBrowserType('chromium'));
    expect(identity.engine).toBe('chromium');
    expect(identity.version).toBe(CERTIFIED_CHROMIUM);
    expect(identity.mode).toBe('certified');
    expect(identity.certified).toBe(true);
    expect(() => requireCertifiedChromium(identity)).not.toThrow();
  });

  test('NEGATIVE: a DIFFERENT Chromium version is rejected', () => {
    clearOverrideEnv();
    const identity = evaluateCertificationIdentity(fakeBrowser('147.0.7727.15'), fakeBrowserType('chromium'));
    expect(identity.engine).toBe('chromium');
    expect(identity.certified).toBe(false);
    expect(() => requireCertifiedChromium(identity)).toThrow(/requires Chromium 156\.0\.8078\.4 exactly/);
  });

  test('NEGATIVE: a near-miss patch version is rejected (exact-match only)', () => {
    clearOverrideEnv();
    const identity = evaluateCertificationIdentity(fakeBrowser('156.0.8078.5'), fakeBrowserType('chromium'));
    expect(identity.certified).toBe(false);
    expect(() => requireCertifiedChromium(identity)).toThrow(/exactly/);
  });

  test('NEGATIVE: Firefox is rejected even if it reports the certified version string', () => {
    clearOverrideEnv();
    const identity = evaluateCertificationIdentity(fakeBrowser(CERTIFIED_CHROMIUM), fakeBrowserType('firefox'));
    expect(identity.engine).toBe('firefox');
    expect(identity.certified).toBe(false);
    expect(() => requireCertifiedChromium(identity)).toThrow(/requires the Chromium engine/);
  });

  test('NEGATIVE: WebKit is rejected regardless of version', () => {
    clearOverrideEnv();
    const identity = evaluateCertificationIdentity(fakeBrowser(CERTIFIED_CHROMIUM), fakeBrowserType('webkit'));
    expect(identity.engine).toBe('webkit');
    expect(identity.certified).toBe(false);
    expect(() => requireCertifiedChromium(identity)).toThrow(/requires the Chromium engine/);
  });

  test('NEGATIVE: an exploratory override run is NON-CERTIFIED and cannot be promoted', () => {
    // Even when the override points at the exact certified build + version, the
    // override MODE itself is non-certified and the gate must reject it.
    process.env[CERTIFICATION_OVERRIDE_ENV] = '/abs/path/to/chrome';
    process.env[CERTIFICATION_EXPECTED_VERSION_ENV] = CERTIFIED_CHROMIUM;
    const identity = evaluateCertificationIdentity(fakeBrowser(CERTIFIED_CHROMIUM), fakeBrowserType('chromium'));
    expect(identity.mode).toBe('exploratory-override');
    expect(identity.certified).toBe(false);
    expect(() => requireCertifiedChromium(identity)).toThrow(/exploratory override run .* NON-CERTIFIED/);
  });

  test('NEGATIVE: missing provenance (empty version) is rejected', () => {
    clearOverrideEnv();
    const identity = evaluateCertificationIdentity(fakeBrowser(''), fakeBrowserType('chromium'));
    expect(identity.version).toBe('');
    expect(identity.certified).toBe(false);
    expect(() => requireCertifiedChromium(identity)).toThrow(/exactly/);
  });

  test('POSITIVE: the certified binary-path selector keeps the run CERTIFIED (does not demote mode)', () => {
    // CI selects the downloaded+checksum-verified CfT 156 binary via
    // CERTIFICATION_PATH_ENV. That must NOT demote the run to an exploratory
    // override — the run stays certified and the gate is still satisfied.
    clearOverrideEnv();
    process.env[CERTIFICATION_PATH_ENV] = '/ci/chrome-for-testing/156.0.8078.4/chrome-linux64/chrome';
    const identity = evaluateCertificationIdentity(fakeBrowser(CERTIFIED_CHROMIUM), fakeBrowserType('chromium'));
    expect(identity.mode).toBe('certified');
    expect(identity.certified).toBe(true);
    expect(() => requireCertifiedChromium(identity)).not.toThrow();
  });

  test('resolveCertificationExecutable: precedence certified-path > override > default', () => {
    const defaultPath = '/cache/chrome';
    const exists = (p: string) => p === defaultPath;
    clearOverrideEnv();
    // default only
    expect(resolveCertificationExecutable(defaultPath, exists)).toBe(defaultPath);
    // override beats default
    process.env[CERTIFICATION_OVERRIDE_ENV] = '/override/chrome';
    expect(resolveCertificationExecutable(defaultPath, exists)).toBe('/override/chrome');
    // certified-path beats override
    process.env[CERTIFICATION_PATH_ENV] = '/ci/chrome';
    expect(resolveCertificationExecutable(defaultPath, exists)).toBe('/ci/chrome');
    // nothing when the default is missing and no env is set
    clearOverrideEnv();
    expect(resolveCertificationExecutable('/missing/chrome', exists)).toBeUndefined();
  });

  test('POSITIVE CONTROL (real browser): the launched build satisfies the gate', async ({ page }) => {
    // The dedicated config launches the recorded Chromium build; the real
    // browser is required to be truthy and to pass the gate, proving the
    // negative controls above are not vacuous.
    clearOverrideEnv();
    const browser = page.context().browser();
    expect(browser, 'a launched browser is required').toBeTruthy();
    const identity = evaluateCertificationIdentity(browser!, chromium);
    // eslint-disable-next-line no-console
    console.log(`[gate.real] engine=${identity.engine} version=${identity.version} certified=${identity.certified}`);
    expect(identity.certified).toBe(true);
    expect(() => requireCertifiedChromium(identity)).not.toThrow();
  });
});
