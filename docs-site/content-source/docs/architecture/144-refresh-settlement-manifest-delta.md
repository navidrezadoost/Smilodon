# Issue #144 — Refresh-Settlement Correction (R4): Acceptance-Manifest Delta Report

This report documents the acceptance-manifest impact of the **SM-144-FINAL-ACCEPTANCE-R4**
corrective commit on branch `fix/144-refresh-settlement` (base `main` @ `4fd5049138f4`,
accepted baseline implementation `a6b6317`). It is a **proposal only**; the frozen
manifest at `docs/architecture/h2g16/historical-acceptance-manifest.json` is **NOT**
modified by this commit (governance: never auto-expands from observed candidate output).

## 1. Current frozen manifest (unchanged)

- Path: `docs/architecture/h2g16/historical-acceptance-manifest.json`
- recordCount: **929**
- authorizedIdentitySetDigest: `f0d549c2863d26f4b8f35c3e36901e04b308b4f3b192e1803fe597afa2492ad6`
  (recomputed and verified to match the stored digest using the declared
  algorithm: sha256(sorted identities, LF-joined, trailing LF, UTF-8)).
- None of the #144 spec identities (past or present) are present in the frozen
  manifest — the a6b6317 additions were merged under the fast-track evidence
  process, and this manifest has not yet been expanded to include them.

## 2. Prior state — a6b6317 admissible additions (already merged, accepted)

The merged PR #170 (`a6b6317`) introduced **31** new passing #144 spec identities
seen in its `comparison.json` (`baseline: missing -> candidate: passed`):

- 28 in `packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts`
- 3 in `packages/core/tests/w1-p1-6-presentation-refresh-perf.spec.ts`

These 31 are **accepted** and are the reference set for this delta.

## 3. This corrective commit — identity delta vs a6b6317

Measured empirically by running the two #144 spec files
(`--config packages/core/vitest.config.ts --reporter=json`): **38 total, 38 passed**
(35 item-presentation + 3 perf lightweight).

### 3.1 Added identities (8)

  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: M11 (deterministic): overlapping refresh revisions settle and the newest valid (different) locale wins`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: a relabel preserves group membership and rejects a group-changing replacement`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: detached selected-record resolver error rejects the refresh as invalid with NO partial commit`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: refreshItemPresentation is unsupported for non-local-page modes and performs no mutation`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: settles a pending refresh as stale when the component disconnects while it is pending`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: settles a pending refresh as stale when the dataset is replaced while it is pending`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: settles a refresh queued during an ordinary pagination projection`
  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: settles a refresh queued while a previously queued refresh is being drained`

### 3.2 Removed / superseded identities (1)

  - `core-unit :: packages/core/tests/w1-p1-6-item-presentation-refresh.spec.ts :: W1-P1.6 Issue #144 — item presentation refresh :: mandated corrective cases (#144 review) :: M11: rapid FA/EN/FA locale changes converge to the newest valid revision`

> The single removed identity is the **old M11 test title**, replaced by the
> deterministic rewrite with a new title (`M11 (deterministic): overlapping refresh
> revisions settle and the newest valid (different) locale wins`). This is a
> **supersede (rename + rewrite)**, not a semantic deletion — the coverage was
> strengthened to be deterministic. It appears as exactly one removed and one
> added identity.

### 3.3 Retained identities

30 retained (unchanged identities from the merged a6b6317 #144 addition)

### 3.4 Net delta

| metric | value |
|---|---|
| added | +8 |
| removed (superseded) | -1 |
| **net** | **+7** |
| prior admissible (a6b6317) | 31 |
| **proposed admissible total** | **38** |

## 4. Accepted manifest extension (SM-144-FINAL-ACCEPTANCE-R5)

If the Technical Lead approves folding all present #144 spec identities into the
historical acceptance manifest (the 31 merged in a6b6317 plus this commit's net +7):

- proposed `recordCount`: **967** (929 + 38)
- proposed `authorizedIdentitySetDigest`: `3b186209760e098be86d3a6d782d48b80beffec9007695610833bef5f2d8dda3`
  (sha256 over the sorted union of the 929 frozen identities and the 38
  current #144 spec identities, LF-joined, trailing LF, UTF-8).

Applied in the manifest-governance commit on this branch. Verified: 929 existing
records preserved verbatim, 38 appended, 51 legacy changes and existing contract
transitions unchanged, digest recomputed and equal to the approved proposal
(`3b186209…dda3`), expected candidate change count 1018 (51 + 967).

## 5. Command failures

The reference `comparison.json` reported `commandFailures: []`. This corrective
commit's focused runs completed with **0 failures** across the #144 item,
perf, and data-loading suites; full core unit suite (1545 pass / 1 skip / 0 fail);
typecheck (core src+test, root) clean; all 9 workspaces build clean; and the
focused browser matrix (Chromium 8/8, Firefox 8/8) passes. No new manifest change
is required for those results beyond the #144 spec identities documented above.
