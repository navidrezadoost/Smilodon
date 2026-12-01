# W1-R2 Mutation Probes — Test Non-Self-Referentiality

Each probe mutates the NEW subsystem `global-style-mirroring.ts`, runs the new
spec, then restores via backup + `git checkout`. Final worktree: module restored.

| Probe | Mutation | Result | Interpretation |
|---|---|---|---|
| 1 | Remove stale-generation token guard (`syncToken !== _globalStylesSyncToken`) | F stale-sync FAILS | Async-generation guard is genuinely tested (G7). |
| 2 | Make `_syncMirroredThemeContext` a no-op | 3 E tests FAIL | Theme projection genuinely tested (G5). |
| 3 | Skip container `.remove()` on teardown | 5 tests FAIL (B,F,G,G,H) | Lifecycle cleanup + multi-instance isolation genuinely tested (G6/G2). |
| 4 | Skip `_globalStylesObserver.disconnect()` at teardown | (after strengthening) G observer-reactivity test FAILS | Observer disconnection genuinely tested (G6). |
| 5 | Disable cache reuse (always refetch) | I shared-fetch test FAILS | Shared-cache semantics genuinely tested (G7/I). |

Conclusion: the new suite fails under real regressions in generation guards,
theme propagation, lifecycle teardown, observer disconnection, and cache reuse.
It is effective, not tautological.
