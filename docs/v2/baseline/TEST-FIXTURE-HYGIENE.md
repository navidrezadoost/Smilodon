# P00 — Test Fixture / Worktree Hygiene

**Captured:** 2026-12-06 · **Baseline SHA:** `9c43739`

## 1. Primary worktree state

- The developer's primary worktree (`.../Github/Smilodon`) was on branch
  `fix/single-select-arrow-reopen` with a **clean** working tree when P00 started.
  P00 performed **no** writes, resets, cleans, or checkouts there.
- P00 executes exclusively in the isolated worktree `/tmp/smilodon-p00`
  (new branch `v2/p00-baseline` @ `9c43739`).

## 2. Pre-existing worktrees preserved

Nine stale/prunable worktrees from prior issues existed and were **left untouched**
(no `git worktree prune`, no deletion):

```
smilodon-r18d      ci/w1-r18d-assertion-integrity
smilodon-144-final fix/144-final-data-contract
smilodon-144-settle fix/144-refresh-settlement
smilodon-arrow-1233 (detached)
smilodon-arrow-reopen-01 (detached)
smilodon-cert       docs/r5-release-closure
smilodon-gate       (detached)
smilodon-pkg-b      fix/143-169-browser-stability
smilodon-release    release/web-1.24.0
```

No Issue #117 (or other) uncommitted diagnostics were present in the baseline tree; the
dirty test files referenced by the directive were not in this checkout.

## 3. Files added by P00 (isolated worktree only)

| Path | Type | Purpose |
|---|---|---|
| `docs/v2/baseline/SOURCE-PROVENANCE.md` | doc | provenance + SHA + toolchain + blockers |
| `docs/v2/baseline/PACKAGE-MATRIX.md` | doc | package/registry reconciliation |
| `docs/v2/baseline/PUBLIC-CONTRACT-LEDGER.md` | doc | frozen observable contracts L01–L25 |
| `docs/v2/baseline/TEST-BASELINE.md` | doc | exact command results |
| `docs/v2/baseline/VIRTUALIZATION-BASELINE.md` | doc | geometry/Fenwick audit |
| `docs/v2/baseline/TEST-FIXTURE-HYGIENE.md` | doc | this file |
| `docs/v2/baseline/PHASE-REPORT.md` | doc | phase closure report |
| `packages/core/tests/p00-fenwick-resize.spec.ts` | test-only | focused Fenwick resize observation |

No production source, package manifest, dependency, version, or build script was
modified. `packages/react-native/src/generated/coreBundle.ts` was transiently rewritten by
`npm run build` and **restored** (`git checkout --`) before closure.

## 4. Generated/vendored directories present (not committed, ignored)

`dist/`, `node_modules/`, `playwright-report/`, `test-results/`, `evidence/`,
`.cert-browsers/`, `.venv-certification/` are git-ignored worktree artifacts. They were
created/populated by running tests; they are not part of the P00 changeset.
