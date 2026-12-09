# W1-R7 — Step A7: Regression Gates

Parent: `c9b2fce76e92738d5bddaf00ec41b7b7901ac2e4` (W1-R6C / core 1.23.3).

All gates re-run in `/tmp/smilodon-w1r7` after the change. Baseline values are the
W1-R6C figures.

| Gate | Baseline (c9b2fce) | W1-R7 | Status |
|------|--------------------|-------|--------|
| core unit | 90 files / 1308 passed / 1 skipped | **91 files / 1318 passed / 1 skipped** | ✓ (+1 file, +10 tests) |
| data-loading | 48 | **48** | ✓ |
| SSR | 10 | **10** | ✓ |
| contracts | 73 passed / 6 skipped | **73 passed / 6 skipped** | ✓ |
| tsc root | 31 | **31** | ✓ no new diagnostics |
| tsc core | 53 | **53** | ✓ no new diagnostics |
| lint | 0 errors / 6 warnings | **0 errors / 6 warnings** | ✓ |
| build | clean | **clean** | ✓ (RN `coreBundle.ts` restored) |

## Notes

- Core unit growth is exactly the new R7 spec (+1 file, +10 tests); no existing
  test changed behavior or was removed.
- tsc root (31) and core (53) counts are unchanged → the isolated module adds no
  type diagnostics.
- `npm run build` regenerated `packages/react-native/src/generated/coreBundle.ts`;
  it was restored via `git checkout --` and does NOT appear in the diff.
- `node_modules` is present in the worktree as an (unstaged, un-tracked) symlink
  to the shared `/tmp/smilodon-w1r2` tree; it is explicitly excluded from staging.

## Determinism

- No timeouts observed in any suite or mutation probe (timeout count: 0).
- Mutation probes ran under `timeout --signal=KILL 30`; all failures were
  deterministic assertion failures (6/6 killed).
