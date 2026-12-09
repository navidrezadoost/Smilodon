# W1-R18C — Dependency Security Remediation & Supply-Chain Qualification

Date: 2026-12-02
Baseline: `2c454a1338db3490d8236680f814206c495c7df5` (`origin/main`, PRs #147 and #148 merged)
Branch: `ci/w1-r18c-dependency-security`
Worktree: isolated (`smilodon-r18c`); the primary working tree was not modified.
Status: **RB-3a dev-dependency security finding remediated. Policy gate PASS (0 critical, 0 high, 0 production). Release HOLD preserved.**

This directive investigated and remediated the critical development-dependency security finding (RB-3a) while preserving production dependencies and existing security policy. No production/runtime source was modified. No version was bumped, no tag created, nothing published or deployed, and no PR was merged.

## 1. Starting state

The branch `ci/w1-r18c-dependency-security` already contained a prior commit
(`85170ef`, "override cross-spawn to ^7.1.0 to clear critical audit finding") on top of the
baseline. That commit was preserved, not repeated:

- Added root `overrides.cross-spawn = ^7.1.0` (GHSA-ghv9-86vm-4v8m, CWE-78, Critical).
- Bumped only the `cross-spawn` lock entry `7.0.6 -> 7.1.2`.

A fresh, independent re-audit at this baseline was run before any change. It did **not**
reproduce the prior commit's recorded "0 high": a **new high-severity advisory had been
disclosed after that commit** and was present in the locked graph.

| Audit (pre-change re-validation) | critical | high | moderate |
| --- | --- | --- | --- |
| Full locked graph | 0 | **1** | 14 |
| Production (`--omit=dev`) | 0 | 0 | 0 |

The high finding was `ws` — **GHSA-37g9-w4hg-h9qr** ("Memory exhaustion DoS via unbounded
automatic pong responses", CWE-400/770, CVSS 7.5). It is RB-3a-class (development
dependency security) and in scope for this directive. Vulnerable ranges:
`>=6.0.0 <6.2.7`, `>=7.0.0 <7.5.14`, `>=8.0.0 <8.23.0`.

All five affected `ws` instances are `"dev": true` in the lock (recursive
`dev`-dependency provenance via `react-native` / `metro` / `react-devtools-core` /
`@react-native/dev-middleware` / `jsdom`). `react-native` is a **peer + dev** dependency of
`@smilodon/react-native` (not a runtime dependency), so production dependencies are
untouched.

## 2. Remediation

Added version-scoped root overrides so each `ws` line resolves to its nearest fixed patch,
preserving the major-version contracts of the parents (`react-native`/`@react-native/dev-middleware`
declare `ws ^6.2.3`; `metro`/`react-devtools-core` declare `ws ^7`; `jsdom` declares `ws ^8.18.0`):

```json
"overrides": {
  "cross-spawn": "^7.1.0",
  "ws@^6": "^6.2.7",
  "ws@^7": "^7.5.14",
  "ws@^8": "^8.23.1"
}
```

Scope discipline:
- `cross-spawn` override from the prior commit retained unchanged.
- Only the five `ws` lock entries were updated (`version`/`resolved`/`integrity`); `dev`
  flags, dependencies, and peer-dependency metadata are byte-preserved.
- The lockfile diff is 15 insertions / 15 deletions across exactly those five entries.
- A plain `npm install` in this environment re-resolves unrelated optional platform
  packages (~330-line churn, e.g. `lightningcss` platform builds) even with **no**
  dependency change. That environmental churn was deliberately excluded to keep this a
  minimal, reviewable security-scoped commit; the lockfile was edited surgically and then
  validated with a clean `npm ci` (see §4).

## 3. Resulting dependency audit

Validated with Node `v24.13.1`, npm `11.8.0`, after a clean `npm ci` (`npm ls ws --all`
reports no `invalid`/unmet entries; resolved: `ws@6.2.7`, `ws@7.5.14`, `ws@8.23.1`).

| Gate (H.2G.16 policy: zero critical, zero high, zero production) | Result |
| --- | --- |
| Full locked graph | 0 critical, **0 high**, 14 moderate, 0 low — PASS |
| Production omission audit (`--omit=dev`) | 0 findings — PASS |
| `summarize-h2g16-security-audit.mjs --gate` | **PASS** (exit 0) |
| Remaining 14 moderate | Pre-existing dev-toolchain advisories (e.g. `esbuild`, `terser`); unchanged in scope, out of RB-3a's high/critical target |

## 4. Regression qualification

| Gate | Result |
| --- | --- |
| Clean `npm ci` from patched lockfile | Passed (exit 0); all `ws` instances on fixed versions |
| `npm run build` (core-first, R18B order) | Passed; 9 workspaces built |
| `npm run test:unit` | Passed: 1507 passed / 1 skipped; data-loading 48 passed (parity with prior run) |
| `npm run test:contracts` | Passed: 73 passed / 6 skipped (parity with prior run) |
| Production/runtime source changes | None — `git diff` touches only `package.json`, `package-lock.json`, and this document |
| Build-generated artifact (`packages/react-native/src/generated/coreBundle.ts`) | Build-modified output reverted; not included |

Note: contracts require built workspace `dist/` outputs and were run after `npm run build`
(pre-existing prerequisite unrelated to this change).

## 5. Constraints honored

- No reopening or repetition of W1-R18B.
- Primary working tree not modified; all work in an isolated worktree.
- No PR merged; no push performed as part of this directive's verification.
- No production/runtime source modified.
- RB-3b and RB-4 not started.
- No version bump, tag, publish, or deploy.
- Release HOLD preserved.

## 6. Disposition

**RB-3a: REMEDIATED (critical and high = 0; production = 0).** The policy gate passes.
STOP after W1-R18C, as directed.
