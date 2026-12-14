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
 * The repository whose GitHub Actions events are authoritative for this pipeline.
 * Event identity (event name, ref, repository, commit SHA) is verified against
 * this constant so a spoofed or mismatched environment cannot masquerade as a
 * trusted hosted checkout.
 */
export const TRUSTED_REPOSITORY = 'navidrezadoost/Smilodon';

/** The only branch on which a `push` event may certify a hosted checkout. */
export const TRUSTED_MAIN_REF = 'refs/heads/main';

/**
 * Derive the EXPECTED checkout policy from the GitHub Actions EVENT CONTEXT.
 *
 * This is the single classification rule (fail-closed):
 *
 *   - Not hosted (no `GITHUB_ACTIONS` / run id)        -> 'local-diagnostic'.
 *   - `pull_request` event, with a complete PR payload (head + base SHA and a
 *     full `GITHUB_SHA`)                               -> 'synthetic-pr-merge'.
 *     GitHub checks out a synthetic `refs/pull/N/merge` commit whose two parents
 *     are `[base, head]`; the validator additionally requires that exact topology.
 *   - `push` event on `refs/heads/main`, where the event payload and runtime
 *     environment agree on repository, ref and commit SHA
 *                                                      -> 'main-commit'.
 *     A main-branch checkpoint may be ANY commit that was pushed to main —
 *     including a two-parent PR merge commit produced by GitHub's "Merge pull
 *     request" button. Parent COUNT is therefore NOT a classifier input: a merge
 *     commit sitting on main IS the main commit, not a synthetic PR checkout.
 *   - Anything else (mismatched repository/ref/SHA, unsupported event name,
 *     incomplete event payload, PR payload on a push event, …) -> 'invalid'.
 *     The UI treats 'invalid' as untrusted: it is never emitted as a hosted
 *     policy and never accepted as certification.
 *
 * MANDATORY HOSTED PROVENANCE (fail-closed — BOTH environment and event payload):
 *   Every hosted qualification MUST supply, and the classifier REQUIRES, ALL of:
 *     GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REPOSITORY, GITHUB_SHA (40-hex), and
 *     the event payload's OWN repository identity (`event.repository.full_name`).
 *   A valid repository name or ref supplied ONLY through an environment variable
 *   is NOT accepted as a substitute for the missing authoritative event field:
 *   the event payload is the trust anchor, so `event.repository.full_name` MUST
 *   be present and equal to GITHUB_REPOSITORY (and to the trusted repository),
 *   and GITHUB_REF MUST be present and equal to the expected ref for the event.
 *   (This is the trust rule that was found missing in review: absent GITHUB_REF
 *   or absent event.repository previously passed as main-commit.)
 *
 * @param {object} ctx
 * @param {boolean} ctx.hosted
 * @param {string|null} [ctx.eventName]   GITHUB_EVENT_NAME
 * @param {string|null} [ctx.ref]         GITHUB_REF
 * @param {string|null} [ctx.repository]  GITHUB_REPOSITORY
 * @param {string|null} [ctx.headSha]     GITHUB_SHA (the commit the run is for)
 * @param {object} [ctx.event]            parsed GITHUB_EVENT_PATH payload
 * @returns {{policy:'synthetic-pr-merge'|'main-commit'|'local-diagnostic'|'invalid', reasons:string[]}}
 */
export function classifyCheckoutFromEventContext(ctx = {}) {
  const reasons = [];
  const hosted = Boolean(ctx.hosted);
  if (!hosted) {
    return { policy: 'local-diagnostic', reasons: ['no hosted CI identity (local diagnostic run)'] };
  }

  const eventName = typeof ctx.eventName === 'string' && ctx.eventName !== '' ? ctx.eventName : null;
  const ref = typeof ctx.ref === 'string' && ctx.ref !== '' ? ctx.ref : null;
  const repository = typeof ctx.repository === 'string' && ctx.repository !== '' ? ctx.repository : null;
  const headSha = isFullSha(ctx.headSha) ? ctx.headSha : null;
  const event = ctx.event && typeof ctx.event === 'object' ? ctx.event : {};

  if (!eventName) reasons.push('missing GITHUB_EVENT_NAME (event type cannot be verified)');
  if (!repository) reasons.push('missing GITHUB_REPOSITORY (repository identity cannot be verified)');
  else if (repository !== TRUSTED_REPOSITORY) {
    reasons.push(`repository ${JSON.stringify(repository)} != trusted ${JSON.stringify(TRUSTED_REPOSITORY)}`);
  }
  if (!ref) reasons.push('missing GITHUB_REF (checkout ref cannot be verified)');
  if (!headSha) reasons.push(`GITHUB_SHA is not a full 40-char commit SHA: ${JSON.stringify(ctx.headSha ?? null)}`);

  // The EVENT PAYLOAD must independently carry the repository identity: a valid
  // GITHUB_REPOSITORY environment variable alone may NOT silently substitute for
  // the authoritative event field. Missing event.repository is a hard failure.
  const eventRepository = event?.repository?.full_name ?? null;
  if (typeof eventRepository !== 'string' || eventRepository === '') {
    reasons.push('event payload is missing repository.full_name (event repository identity cannot be verified)');
  } else if (eventRepository !== repository) {
    reasons.push(
      `event repository ${JSON.stringify(eventRepository)} != GITHUB_REPOSITORY ${JSON.stringify(repository)}`,
    );
  }

  if (eventName === 'pull_request') {
    const prHead = event?.pull_request?.head?.sha ?? null;
    const prBase = event?.pull_request?.base?.sha ?? null;
    if (!isFullSha(prHead) || !isFullSha(prBase)) {
      reasons.push('pull_request event payload is missing a full pull_request.head.sha / pull_request.base.sha');
    }
    if (!/^refs\/pull\/\d+\/merge$/.test(ref ?? '')) {
      reasons.push(`pull_request run ref ${JSON.stringify(ref)} is not a synthetic PR merge ref`);
    }
    if (reasons.length > 0) return { policy: 'invalid', reasons };
    return { policy: 'synthetic-pr-merge', reasons: [] };
  }

  if (eventName === 'push') {
    const eventRef = event.ref ?? null;
    const eventAfter = event.after ?? null;
    if (eventRef === null) reasons.push('push event payload is missing ref');
    else if (eventRef !== TRUSTED_MAIN_REF) {
      reasons.push(`push event ref ${JSON.stringify(eventRef)} != ${JSON.stringify(TRUSTED_MAIN_REF)}`);
    }
    if (ref !== TRUSTED_MAIN_REF) {
      reasons.push(`GITHUB_REF ${JSON.stringify(ref)} != ${JSON.stringify(TRUSTED_MAIN_REF)}`);
    }
    if (eventAfter === null) reasons.push('push event payload is missing after (pushed commit SHA)');
    else if (eventAfter !== headSha) {
      reasons.push(`push event after ${JSON.stringify(eventAfter)} != GITHUB_SHA ${JSON.stringify(headSha)}`);
    }
    if (event?.pull_request) {
      reasons.push('push event unexpectedly carries a pull_request payload (ambiguous event)');
    }
    if (reasons.length > 0) return { policy: 'invalid', reasons };
    return { policy: 'main-commit', reasons: [] };
  }

  if (eventName) reasons.push(`unsupported event type for hosted qualification: ${JSON.stringify(eventName)}`);
  return { policy: 'invalid', reasons };
}

/**
 * Determine the checkout policy for the REPORT from the observed checkout and the
 * GitHub event context.
 *
 * IMPORTANT: parent topology is consulted ONLY to reject an inconsistent
 * synthetic-merge claim — it is never used to promote a two-parent main commit
 * into a synthetic PR merge. GitHub pushes the two-parent PR merge commit to
 * main; that commit is a `main-commit`. A synthetic PR checkout requires a
 * verified `pull_request` event context AND exactly two parents whose second
 * parent equals the event's PR head SHA.
 *
 * The result is fail-closed: when the context is hosted but not verifiably a
 * trusted push-to-main or pull_request context, the policy is 'invalid' (never a
 * hosted policy), so the validator cannot mistake it for a valid report.
 *
 * @param {{commitSha?:string, parentShas:string[]}} checkout
 * @param {object} env
 * @param {boolean} [env.hosted]
 * @param {string|null} [env.eventName]
 * @param {string|null} [env.ref]
 * @param {string|null} [env.repository]
 * @param {string|null} [env.headSha]
 * @param {object} [env.event]
 * @returns {'synthetic-pr-merge'|'main-commit'|'local-diagnostic'|'invalid'}
 */
export function inferCheckoutPolicy(checkout, env = {}) {
  const { policy, reasons } = classifyCheckoutFromEventContext(env);
  if (policy !== 'synthetic-pr-merge' && policy !== 'main-commit') return policy;

  const parents = Array.isArray(checkout?.parentShas) ? checkout.parentShas : [];

  if (policy === 'synthetic-pr-merge') {
    const prHead = env?.event?.pull_request?.head?.sha ?? null;
    const prBase = env?.event?.pull_request?.base?.sha ?? null;
    if (parents.length !== 2) return 'invalid';
    if (parents[0] !== prBase || parents[1] !== prHead) return 'invalid';
    if (env.headSha && checkout?.commitSha && checkout.commitSha !== env.headSha) return 'invalid';
    return 'synthetic-pr-merge';
  }

  // main-commit: a main-branch commit may have 0, 1, or 2+ parents (a PR merge
  // commit on main is still the main commit). It must be the exact commit the
  // verified push event is for.
  if (checkout?.commitSha && env.headSha && checkout.commitSha !== env.headSha) return 'invalid';
  if (reasons.length > 0) return 'invalid';
  return 'main-commit';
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
