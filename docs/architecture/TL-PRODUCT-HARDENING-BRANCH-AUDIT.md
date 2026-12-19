# Branch Audit — TL-SMILODON-PRODUCT-HARDENING-001

**Purpose:** record the repository state the hardening work was performed against, the branch
topology, and what must happen before the hardening branch can land. All figures were captured on
2026-12-19 from the local clone.

## 1. Working branch and base

| Item | Value |
|---|---|
| Working branch | `hardening/tl-smilodon-product-hardening-001` |
| Branch base (HEAD at start) | `77feeab` — `docs(sm-202): record EXEC-003 CI status, loadCheckpoint defect/fix, candidate tree identity` |
| `main` at audit time | `7004ec2` — `Merge pull request #245 from navidrezadoost/release/core-1.25.3` |
| Relationship | `77feeab` is an ancestor of `main`; `main` is **44 commits ahead** of the branch base |
| Branch package versions | Core `1.25.2` at base |
| `main` package version | Core `1.25.3` |
| Published npm `@smilodon/core` | `1.25.4` |

**Finding A1 — the branch is behind `main`.** `main` advanced 44 commits after the branch base
(core 1.25.3 preparation, e2e determinism fixes, H2G16 ratifications, data-hub CI pinning). The
hardening branch must merge or rebase onto current `main` before it can be proposed.

**Finding A2 — overlap is small and non-conflicting.** Of the files changed on `main` since
`77feeab`, only two overlap files touched on this branch:

- `package-lock.json` — modified on the branch (pre-existing) and on `main`. Re-generate/reconcile.
- `packages/core/package.json` — `main` bumped `version` 1.25.2 → 1.25.3; this branch changed only
  `description`. Different lines; merge cleanly, keep the `main` version, keep the new description.

No other branch-modified file was changed on `main`.

**Finding A3 — published npm is ahead of both.** The registry already serves `@smilodon/core@1.25.4`
(and aligned adapter versions), so the hardening branch does not publish anything; merging into
`main` is a source change only. No npm publication is authorized or performed by this work.

## 2. Branch inventory (local)

| Category | Count |
|---|---:|
| Local branches total | 208 |
| Merged into `main` (`git branch --merged main`) | 166 |
| Not merged into `main` (`--no-merged`) | 42 |
| Remote-tracking branches | 142 |

Of the 42 "not merged" local branches:

- **19** are **patch-equivalent** (every commit is already present in `main` by patch identity via
  `git cherry`, i.e. squash/rebase-merged). They are safe to prune.
- **23** have at least one commit not patch-equivalent to `main`. Several of these are also
  effectively merged through squash-merge or an integration branch (e.g. `hardening/post002`
  contains PR #246, `chore/h2g16-sm202-b3-aria-write-efficiency` builds on PR #247, and
  `docs/release-closeout-1.25.4` contains the PR #250 merge plus a follow-up closeout commit).

**Interpretation:** the "not merged" count overstates genuinely unmerged work. The candidates that
still need an explicit disposition are the recent release/preparation branches whose commits are
not yet reflected on `main` (e.g. the `1.25.4` train branches). Those are **not** this directive's
work and must not be deleted or force-pushed by it.

**Finding A4 — do not prune branches in this directive.** Branch cleanup is a separate, explicit
operation. This directive only *records* the inventory.

## 3. Untracked / modified working-tree state at audit

Pre-existing untracked or modified items that are **not** part of this directive's deliverables:
`package-lock.json` (modified), `ci-diagnostics/`, `q2-evidence/`, `q2-evidence-baseline.txt`,
`sm201-final-evidence/`, `sm202-ar1-exec002-evidence/`, `test-results-rootowned/`,
`docs/architecture/W1-P0-*`, `docs/architecture/baseline/w1-p0/`, `.continue/`,
`csp-probe-tmp.mjs`. They were left untouched unless a deliverable required a change.

## 4. Root documentation cleanup

Four root-level historical engineering notes were moved into `docs/archive/` and flagged as
historical so the root no longer advertises unverified optimization numbers as current:

- `OPTIMIZATION-CHANGELOG.md` → `docs/archive/OPTIMIZATION-CHANGELOG.md`
- `PERFORMANCE-OPTIMIZATION-PLAN.md` → `docs/archive/PERFORMANCE-OPTIMIZATION-PLAN.md`
- `PHASE-2-PLAN.md` → `docs/archive/PHASE-2-PLAN.md`
- `PHASE-2-RESULTS.md` → `docs/archive/PHASE-2-RESULTS.md`
- Added `docs/archive/README.md` explaining the archive and pointing at current references.

Internal relative links between the archived files remain valid (they were moved together). No
other tracked file linked to them by name, so no inbound links broke.

## 5. Required pre-merge steps

1. Merge/rebase `main` into `hardening/tl-smilodon-product-hardening-001`; resolve
   `package-lock.json` and keep `main`'s `packages/core/package.json` version with the new
   description.
2. Re-run `npm run build`, unit tests, and typecheck on the merged tree (see the CI gate audit).
3. Open a PR against `main` for review. No npm publish.

## 6. Resolution (post-rebase)

The hardening branch was rebased onto `f4da43f` (`origin/main`, Core `1.25.4`); the local `main`
seen at audit time (`7004ec2`) was older than `origin/main`.

- **A1 resolved:** the branch is now 5 commits ahead of and 0 commits behind `origin/main`.
- **A2 resolved:** the final rebase overlapped only on
  `docs-site/content-source/packages/core/SOURCE-README.md` (both edits kept). Earlier overlaps
  on root and `packages/core/package.json` were resolved by taking `origin/main`'s versions plus
  the branch's new descriptions; generated artifacts (`coreBundle.ts`, `sbom.json`,
  `bundle-sizes.json`, bundle-size figures in `PERFORMANCE.md`/`BUNDLE-SIZES.md`) were
  regenerated on the rebased tree.
- **A3 / A4 unchanged:** nothing was published and no branch was deleted or force-pushed.
- **Post-rebase verification (all green):** Core suite 122 files / 1709 passed (1 skipped),
  focused hardening specs 14 passed, CSP e2e 6/6, external-consumer harness 3/3, `npm run build`,
  `npm run typecheck`, and `npm run test:types:react-native`.
- The pre-existing unstaged `package-lock.json` modification was left uncommitted, as at audit.
