/* eslint-env node */
/**
 * SM-200-SPARSE-PROJECTION-01-R2 §7 — shared evidence provenance.
 *
 * Every SM-200 harness stamps the SAME provenance block into its JSON evidence so a hosted run can be
 * traced back to: the candidate commit, the workflow run/attempt, the browser + executable version,
 * the Node version, the runner OS + resources, and the Playwright revision it resolved. The values are
 * sourced from the CI environment when present (GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT,
 * RUNNER_OS, …) and degrade gracefully to local values otherwise.
 *
 * This module is intentionally dependency-free (only node builtins) so it can be imported by the
 * browser harness and the small control scripts without pulling in Playwright.
 */
import { execFileSync } from 'node:child_process';
import { cpus, totalmem, arch, platform, release, freemem } from 'node:os';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '..', '..', '..', '..');

function gitShortSha() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
  } catch {
    return process.env.GITHUB_SHA || null;
  }
}

/** Resolve the Playwright revision pinned in the lockfile for a browser engine name. */
export function playwrightBrowserRevision(engine) {
  try {
    const browsers = JSON.parse(
      readFileSync(join(REPO, 'node_modules', 'playwright-core', 'browsers.json'), 'utf8'),
    );
    const hit = browsers.browsers.find((b) => b.name === engine);
    return hit ? { revision: hit.revision, browserVersion: hit.browserVersion || null } : null;
  } catch {
    return null;
  }
}

function playwrightVersion() {
  try {
    return JSON.parse(readFileSync(join(REPO, 'node_modules', 'playwright', 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

/**
 * Build the provenance block. `engine` is the browser engine name (chromium|firefox|webkit) when the
 * evidence is browser-specific, else undefined (e.g. the Node-only control).
 */
export function buildProvenance(engine) {
  const env = process.env;
  const mem = totalmem();
  const pw = playwrightBrowserRevision(engine);
  return {
    candidateSha: gitShortSha(),
    workflow: {
      provider: env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'local',
      workflow: env.GITHUB_WORKFLOW || null,
      runId: env.GITHUB_RUN_ID || null,
      runAttempt: env.GITHUB_RUN_ATTEMPT || null,
      runUrl:
        env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
          ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
          : null,
      job: env.GITHUB_JOB || null,
      matrixEngine: env.SM200_ENGINE || null,
    },
    runtime: {
      node: process.version,
      platform: platform(),
      arch: arch(),
      osRelease: release(),
      runnerImage: env.ImageOS || env.RUNNER_OS || null,
      runnerLabels: env.SM200_RUNNER_LABEL || null,
    },
    resources: {
      cpuCount: cpus().length,
      cpuModel: (cpus()[0] && cpus()[0].model) || null,
      totalMemBytes: mem,
      totalMemGb: Math.round((mem / 1024 ** 3) * 100) / 100,
      freeMemBytes: freemem(),
    },
    playwright: {
      version: playwrightVersion(),
      browser: engine || null,
      revision: pw ? pw.revision : null,
      browserVersion: pw ? pw.browserVersion : null,
    },
  };
}

/**
 * Validate that a provenance block contains every field §7 requires. Returns an array of missing field
 * paths (empty ⇒ complete). Used by the aggregator (Step 8) to fail-closed on incomplete evidence.
 */
export function provenanceGaps(prov) {
  if (!prov) return ['provenance'];
  const required = [
    ['candidateSha'],
    ['workflow', 'provider'],
    ['runtime', 'node'],
    ['runtime', 'platform'],
    ['resources', 'cpuCount'],
    ['playwright', 'version'],
  ];
  const gaps = [];
  for (const path of required) {
    let cur = prov;
    for (const k of path) cur = cur && cur[k];
    if (cur === undefined || cur === null || cur === '') gaps.push(path.join('.'));
  }
  return gaps;
}
