import type { Browser, BrowserType } from '@playwright/test';

/**
 * W1-P1.3 certification identity validation (R18E).
 *
 * The historical keyboard certification (Task 2 / Task 3) is only valid on the
 * EXACT recorded Chromium build. This module makes the certification identity
 * FAIL CLOSED:
 *
 *   - the running engine MUST be Chromium,
 *   - the running engine version MUST equal CERTIFIED_CHROMIUM exactly,
 *   - when an explicit exploratory override (SMILODON_T2_CHROMIUM) is in effect
 *     the run is classified as NON-CERTIFIED and the requested version is
 *     reported, never silently promoted to a certified verdict.
 *
 * This replaces the previous permissive `version.startsWith('1')` check, which
 * did not establish exact browser identity and could not distinguish a
 * Chromium-family build from the certified build (or from Firefox/WebKit).
 */

/** Exact Chromium build the historical certification was recorded against. */
export const CERTIFIED_CHROMIUM = '156.0.8078.4';

/**
 * Environment variable that selects the browser BINARY for a CERTIFIED run
 * (used by CI to point at a downloaded + checksum-verified Chrome for Testing
 * build). Selecting a certified binary path does NOT change the run's mode: the
 * run remains a certified run and the identity gate still requires the exact
 * recorded engine+version. This is intentionally distinct from
 * `CERTIFICATION_OVERRIDE_ENV` below, which is the explicit EXPLORATORY override.
 */
export const CERTIFICATION_PATH_ENV = 'SMILODON_CERTIFIED_CHROMIUM_PATH';

/**
 * Environment variable that pins both T2 and T3 to an explicit browser path as
 * an EXPLORATORY OVERRIDE. When set, the run is classified as non-certified and
 * can never satisfy the historical certification gate.
 */
export const CERTIFICATION_OVERRIDE_ENV = 'SMILODON_T2_CHROMIUM';

/** Environment variable that pins the expected Chromium version for an override run. */
export const CERTIFICATION_EXPECTED_VERSION_ENV = 'SMILODON_CERTIFIED_CHROMIUM_VERSION';

/**
 * Resolve the browser executable to launch for the certification suites.
 *
 * Precedence:
 *   1. `CERTIFICATION_PATH_ENV`  — certified binary selector (CI); mode stays certified.
 *   2. `CERTIFICATION_OVERRIDE_ENV` — explicit exploratory override (local dev).
 *   3. `defaultPath` (if it exists) — the cached Chrome-for-Testing 156 build.
 *
 * @returns the executable path to pin, or undefined to let Playwright choose.
 */
export function resolveCertificationExecutable(
  defaultPath: string,
  exists: (path: string) => boolean,
): string | undefined {
  const certifiedPath = process.env[CERTIFICATION_PATH_ENV];
  if (certifiedPath) return certifiedPath;
  const overridePath = process.env[CERTIFICATION_OVERRIDE_ENV];
  if (overridePath) return overridePath;
  return exists(defaultPath) ? defaultPath : undefined;
}

export type CertificationMode = 'certified' | 'exploratory-override';

export type CertificationIdentity = {
  /** Playwright engine name: 'chromium' | 'firefox' | 'webkit'. */
  engine: string;
  /** Full engine version reported by the running browser. */
  version: string;
  /** 'certified' when no override is set; 'exploratory-override' otherwise. */
  mode: CertificationMode;
  /** The version a certified run must match exactly. */
  expectedVersion: string;
  /** The override executable path, when one was supplied. */
  overridePath: string | null;
  /** True only when engine is Chromium AND version === expectedVersion. */
  certified: boolean;
};

function engineName(browserType: BrowserType): string {
  // Playwright's Browser object exposes its engine via `browserType.name()`.
  return browserType.name();
}

/**
 * Compute the certification identity for a running browser and fail closed when
 * the engine/version do not satisfy the requirements for the current mode.
 *
 * @param browser      the running Playwright Browser
 * @param browserType  the BrowserType that launched it (chromium/firefox/webkit)
 * @param options.modeOverride  force a mode (defaults to env-derived mode)
 * @param options.expectedVersionOverride  force an expected version (defaults to CERTIFIED_CHROMIUM)
 */
export function evaluateCertificationIdentity(
  browser: Browser,
  browserType: BrowserType,
  options: { modeOverride?: CertificationMode; expectedVersionOverride?: string } = {},
): CertificationIdentity {
  const overridePath = process.env[CERTIFICATION_OVERRIDE_ENV] ?? null;
  const mode: CertificationMode =
    options.modeOverride ?? (overridePath ? 'exploratory-override' : 'certified');
  const expectedVersion =
    options.expectedVersionOverride ??
    (mode === 'exploratory-override'
      ? process.env[CERTIFICATION_EXPECTED_VERSION_ENV] ?? CERTIFIED_CHROMIUM
      : CERTIFIED_CHROMIUM);
  const engine = engineName(browserType);
  const version = browser.version();
  // A certified identity requires BOTH the exact recorded engine+version AND
  // that no exploratory override is in effect. An override run is never
  // certified, even if it happens to point at the recorded build.
  const certified =
    mode === 'certified' && engine === 'chromium' && version === expectedVersion;
  return { engine, version, mode, expectedVersion, overridePath, certified };
}

/**
 * Fail-closed assertion: throws unless the identity is certified.
 *
 * Rules (all mandatory, no bypass):
 *   - engine MUST be 'chromium' (Firefox/WebKit rejected regardless of version),
 *   - version MUST equal the expected version exactly,
 *   - an exploratory override run NEVER produces a certified identity and so
 *     always throws here — it cannot satisfy the historical certification gate.
 */
export function requireCertifiedChromium(identity: CertificationIdentity): void {
  if (identity.engine !== 'chromium') {
    throw new Error(
      `certification requires the Chromium engine; running engine was '${identity.engine}' ` +
        `(v${identity.version}). Firefox and WebKit are rejected regardless of version string.`,
    );
  }
  if (identity.mode === 'exploratory-override') {
    throw new Error(
      `exploratory override run (${CERTIFICATION_OVERRIDE_ENV}=${identity.overridePath}) ` +
        `is classified as NON-CERTIFIED and cannot satisfy historical certification. ` +
        `Requested/expected version '${identity.expectedVersion}', actual '${identity.version}'.`,
    );
  }
  if (identity.version !== identity.expectedVersion) {
    throw new Error(
      `certification requires Chromium ${identity.expectedVersion} exactly; ` +
        `running Chromium is v${identity.version}.`,
    );
  }
  if (!identity.certified) {
    throw new Error('certification identity did not pass validation (unexpected state).');
  }
}
