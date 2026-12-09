# W1-R6C — Step C5: Tests + Mutation Probes

## Tests

New spec: `packages/core/tests/w1-r6c-selected-value-resolver.spec.ts` (11 tests).

Integration-level (through the public `setSelectedValues` / controlled fetcher):
1. single owner — resolver is a `SelectedValueResolver` instance, owns no selection/retention/generation state, `Object.keys === ['deps']`.
2. engine + SelectedRecordCache remain selection authority (differential-pinned to parent `b4a909d` output).
3. stale success (older resolves last) is dropped; only newest applied; one change.
4. stale failure after newer success is swallowed (no error, selection is newer).
5. disconnect mid-flight (disconnect bumps generation) drops result, no events, no selection.
6. current-generation fetch failure surfaces exactly once, no partial selection.
7. selection replaced only after lookup settles.
8. selected record retained / resolvable after replacement.

Unit-level against `SelectedValueResolver` directly (hand-built deps):
9. `isConnected` guard fires independently of generation (disconnect without generation bump → no effects, busy not cleared).
10. busy settles after success (`busy: [true,false]`, effects ordered `replace,render,input,emit,scroll`).
11. busy settles after current-generation error (`busy: [true,false]`, `calls: ['error']`).

Contract suites re-run through the resolver (green): `w1-p1-5-t3-lifecycle-stale-async-guard`,
`w1-p1-2-set-selected-values-ordering`, `enhanced-select-selection-parity`,
`enhanced-select-selection-engine-oracle` — 53/53.

Core unit total: **90 files / 1308 passed / 1 skipped** (+1 file, +11 tests over R6B's 89/1297/1).

## Mutation probes (bounded, restore + sha256-verified)

Harness `/tmp/r6c_mutation.sh`. Each probe edits `selected-value-resolver.ts`,
runs the R6C spec under `timeout --signal=KILL 30` (rc 124/137 classified as
TIMEOUT, reported separately), then restores from a backup copy and verifies the
sha256 returns to the pristine value. The resolver is a new/untracked file, so
restore uses `cp` (not `git checkout`).

| Probe | Mutation | Result |
|-------|----------|--------|
| M1 | success-path stale guard disabled (`if (false) return`) | ASSERTION_FAILURE (3 failed) |
| M2 | `isCurrent` drops `&& isConnected()` | ASSERTION_FAILURE (1 failed) |
| M3 | error-path guard disabled (`if (true) return`) | ASSERTION_FAILURE (2 failed) |
| M4 | busy never settled (finally body removed) | ASSERTION_FAILURE (2 failed) |
| M5 | post-fetch effects skipped (early `return`) | ASSERTION_FAILURE (2 failed) |

- All 5 mutations are CAUGHT deterministically as assertion failures.
- **Timeouts: none** (no probe hung; no 124/137 classification occurred).
- Every probe `restore_ok`; final resolver sha256 == pristine
  `eb1f100ed594f772e3ce715fa32db89d103499a43302b7c2b734921ce7e5411d`.

(Initial harness iteration mis-restored an untracked file via `git checkout` and
misexposed M2/M4 because the integration path could not isolate `isConnected`
or busy-settle. The unit-level probes #9–#11 were added specifically to make M2
and M4 detectable; the harness was fixed to back up/restore by copy. Final run
above reflects the corrected harness and final spec `c26bd0b1…`.)
