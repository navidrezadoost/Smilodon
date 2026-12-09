# W1-R8 — Step A7: Regression Gates

Parent: `b6da56f10b1b8e85ac2b020b1e27faed110add24` (W1-R7 / core 1.23.3).

All gates re-run in `/tmp/smilodon-w1r8` after the change. Baseline values are
the W1-R7 figures.

| Gate | Baseline (b6da56f) | W1-R8 | Status |
|------|--------------------|-------|--------|
| core unit | 91 files / 1318 passed / 1 skipped | **92 files / 1327 passed / 1 skipped** | ✓ (+1 file, +9 tests) |
| data-loading | 48 | **48** | ✓ |
| SSR | 10 | **10** | ✓ |
| contracts | 73 passed / 6 skipped | **73 passed / 6 skipped** | ✓ |
| tsc root | 31 | **31** | ✓ no new diagnostics |
| tsc core | 53 | **53** | ✓ no new diagnostics |
| lint | 0 errors / 6 warnings | **0 errors / 6 warnings** | ✓ |
| build | clean | **clean** | ✓ (RN `coreBundle.ts` restored) |

## Notes

- Core unit growth is exactly the new R8 spec (+1 file, +9 tests); no existing
  test changed behavior or was removed.
- tsc root (31) and core (53) unchanged → the isolated module adds no type
  diagnostics (two intermediate errors during development — `showRemoveButton`
  `boolean | undefined` and an optional-vs-resolved disabled-behavior shape —
  were fixed before final measurement).
- `npm run build` regenerated `packages/react-native/src/generated/coreBundle.ts`;
  restored via `git checkout --` and not in the diff.
- `node_modules` (worktree symlink) is explicitly excluded from staging.

## Determinism

- No timeouts in any suite or mutation probe (timeout count: 0).
- Mutation probes ran under `timeout --signal=KILL 30`; 7/7 deterministic
  assertions, module restored byte-identically (sha verified each run).
