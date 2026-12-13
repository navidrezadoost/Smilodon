/**
 * SM-201 — Correction D: the ONE authorized execution-provenance helper.
 *
 * Naming re-exported by this module is `QualificationProvenanceV1` (see
 * scripts/sm-201/qualification-evidence.mjs, which owns the schema contract and
 * the deterministic validator). Keeping the shape here (rather than in five
 * competing global-setup sidecars) means there is exactly one provenance
 * structure in the pipeline.
 *
 * Responsibilities (config-time ONLY — synchronous, node-core):
 *
 *   1. Independently OBSERVE the actual checked-out Git identity. This is derived
 *      from Git object ids (`git rev-parse HEAD`, `git rev-parse HEAD^{tree}`,
 *      `git show -s --format=%P HEAD`) — it is NEVER a copy of a caller-supplied
 *      environment variable. The caller-supplied expected identity lives in the
 *      workflow context that the CLI separately derives (see
 *      validate-qualification-evidence.mjs); the validator checks that the two
 *      independent observations agree.
 *
 *   2. BUILD the `QualificationProvenanceV1` block that the Playwright config
 *      writes into `config.metadata.provenance`.
 *
 * Browser versions are deliberately NOT captured here: they are only knowable at
 * runtime and are recorded through per-execution test annotations
 * (`sm201-browser-version`) which the validator reads from the report. See the
 * mandatory spec's `beforeEach` hook.
 *
 * This module is node-core only so the config can import it synchronously and it
 * can be unit-tested with `node --test`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Full 40-char Git object id. */
const FULL_SHA_RE = /^[0-9a-f]{40}$/;

/**
 * Observe the actual, currently checked-out Git identity.
 *
 * @param {object} [opts]
 * @param {string} [opts.cwd]    repository directory (default process.cwd()).
 * @param {(cmd:string,args:string[],opts:object)=>string} [opts.git]
 *        injectable git runner for tests (returns trimmed stdout, throws on error).
 * @returns {{commitSha:string, treeSha:string, parentShas:string[]}}
 */
export function observeCheckout(opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const run =
    opts.git ??
    ((cmd, args, o) =>
      execFileSync(cmd, args, {
        cwd: o.cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim());

  const commitSha = run('git', ['rev-parse', 'HEAD'], { cwd });
  const treeSha = run('git', ['rev-parse', 'HEAD^{tree}'], { cwd });
  const parentRaw = run('git', ['show', '-s', '--format=%P', 'HEAD'], { cwd });
  const parentShas = parentRaw.length === 0 ? [] : parentRaw.split(/\s+/).filter(Boolean);
  return { commitSha, treeSha, parentShas };
}

/**
 * Determine the checkout policy from the actual parent structure and caller hints.
 * A synthetic PR merge commit has exactly two parents; a main-commit checkout has
 * zero or one. Local runs (no CI identity) are always 'local-diagnostic'.
 *
 * @param {{parentShas:string[]}} checkout
 * @param {{hosted:boolean}} [env]
 * @returns {'synthetic-pr-merge'|'main-commit'|'local-diagnostic'}
 */
export function inferCheckoutPolicy(checkout, env = {}) {
  if (!env.hosted) return 'local-diagnostic';
  return checkout.parentShas.length === 2 ? 'synthetic-pr-merge' : 'main-commit';
}

/**
 * Build a `QualificationProvenanceV1` object from independently observed inputs.
 *
 * @param {object} input
 * @param {{commitSha:string,treeSha:string,parentShas:string[]}} input.checkout
 * @param {'synthetic-pr-merge'|'main-commit'|'local-diagnostic'} input.checkoutPolicy
 * @param {string|null} input.prHeadSha
 * @param {string|null} input.prBaseSha
 * @param {string|null} input.workflowRunId
 * @param {number|null} input.workflowRunAttempt
 * @param {string} input.playwrightVersion
 * @param {string} input.nodeVersion
 * @param {{platform:string,architecture:string,hosted:boolean}} input.environment
 * @returns {object} QualificationProvenanceV1
 */
export function buildProvenance(input) {
  const {
    checkout,
    checkoutPolicy,
    prHeadSha = null,
    prBaseSha = null,
    workflowRunId = null,
    workflowRunAttempt = null,
    playwrightVersion,
    nodeVersion,
    environment,
  } = input;

  return {
    schemaVersion: 1,
    checkoutPolicy,
    checkoutCommitSha: checkout.commitSha,
    checkoutTreeSha: checkout.treeSha,
    checkoutParentShas: [...checkout.parentShas],
    prHeadSha: prHeadSha ?? null,
    prBaseSha: prBaseSha ?? null,
    workflowRunId: workflowRunId ?? null,
    workflowRunAttempt: workflowRunAttempt ?? null,
    playwrightVersion,
    nodeVersion,
    environment: {
      platform: environment.platform,
      architecture: environment.architecture,
      hosted: Boolean(environment.hosted),
    },
  };
}

/**
 * Read the ACTUAL installed @playwright/test version.
 *
 * Prefers the installed package's own `version` (e.g.
 * node_modules/@playwright/test/package.json -> "1.59.1") over the root
 * `package.json` dependency RANGE (e.g. "^1.46.0"), so the recorded provenance
 * reflects the version that actually executed rather than a declared range.
 *
 * @param {string} installedPackageJson  path to node_modules/@playwright/test/package.json
 * @param {string} [rootPackageJson]      optional root package.json fallback (range)
 * @returns {string|null}
 */
export function readPlaywrightVersion(installedPackageJson, rootPackageJson) {
  try {
    const installed = JSON.parse(readFileSync(installedPackageJson, 'utf8'));
    if (typeof installed?.version === 'string' && installed.version.trim() !== '') {
      return installed.version;
    }
  } catch {
    /* fall through to the range fallback */
  }
  if (rootPackageJson) {
    try {
      const pkg = JSON.parse(readFileSync(rootPackageJson, 'utf8'));
      return pkg?.devDependencies?.['@playwright/test'] ?? pkg?.dependencies?.['@playwright/test'] ?? null;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** Is this a full 40-char git object id? */
export function isFullSha(value) {
  return typeof value === 'string' && FULL_SHA_RE.test(value);
}

/**
 * Observe checkout INTEGRITY (§3.2): whether the tracked source is clean relative
 * to the recorded checkout, i.e. no tracked working-tree modifications and no
 * staged modifications. Untracked files are reported separately (they do not by
 * themselves alter tracked provenance, but an unexpected source override could).
 *
 * Certification requires `trackedClean === true` and `stagedClean === true`.
 *
 * @param {object} [opts]
 * @param {string} [opts.cwd]
 * @param {(cmd:string,args:string[],opts:object)=>string} [opts.git]
 * @returns {{trackedClean:boolean, stagedClean:boolean, untracked:number, dirtyPaths:string[]}}
 */
export function observeCheckoutIntegrity(opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const run =
    opts.git ??
    ((cmd, args, o) =>
      execFileSync(cmd, args, {
        cwd: o.cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }));

  // Tracked working-tree changes (unstaged) — porcelain v1 line 2 is a space.
  const unstaged = run('git', ['diff', '--name-only'], { cwd })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  // Staged changes (index vs HEAD).
  const staged = run('git', ['diff', '--cached', '--name-only'], { cwd })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  // Untracked (excluding ignored).
  const untracked = run('git', ['ls-files', '--others', '--exclude-standard'], { cwd })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return {
    trackedClean: unstaged.length === 0,
    stagedClean: staged.length === 0,
    untracked: untracked.length,
    dirtyPaths: [...unstaged, ...staged],
  };
}
