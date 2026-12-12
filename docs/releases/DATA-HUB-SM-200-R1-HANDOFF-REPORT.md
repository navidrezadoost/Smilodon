# Smilodon Data Hub — SM-200-R1 — Root-Cause Correction & Native Scalability Qualification

**Directive:** SM-200-SPARSE-PROJECTION-01 (root-cause correction / R1)
**Issues:** [#199](https://github.com/navidrezadoost/Smilodon/issues/199) (frozen, out of scope) ·
[#200](https://github.com/navidrezadoost/Smilodon/issues/200) (remains **open** — not closed by this work)
**Branch:** `fix/data-hub-sm200-qualification-settlement`
**Base:** `origin/main` = `727ab153af1a5711af87fe151bed976eaf908216` (merge of PR #206; `@smilodon/data-hub@1.0.0`)
**Candidate commits:** `b6c4b6a` (source + tests) · `9af2d30` (native worker test) · `f229577` (harness + evidence)
**Target verdict:** `SM-200-SPARSE-PROJECTION-01 — ROOT-CAUSE CORRECTION AND NATIVE SCALABILITY QUALIFIED.`

> **HOLD status:** No version bump. No publish. No self-merge. Issue #199/#200 not closed. WP-03 not started.
> All results are from local verification in this worktree (Node v24.13.1; real native IndexedDB in
> Chromium 147 and Firefox 148 via Playwright). WebKit is blocked by missing host system libraries
> (documented below) — not silently skipped. Remote CI is **pending** and not cited here.

---

## 1. What was wrong (recap of PR #206) and what this correction adds

PR #206 fixed the crash by chunking the flat `push(...sel, ...rest)` into bounded appends, but left
three gaps that this R1 pass closes:

1. **Unbounded construction outside a bounded step (root cause, not just the crash).** The `grouped`
   path (`flushGroup`), the per-group range emission, and the header-lookup-map construction each
   still performed dataset-sized synchronous work inside one `step` call. The crash was the loudest
   symptom; the real defect is that a single `step` could do `O(dataset)` work, defeating the
   cooperative slicing contract. **Fixed** by making the entire order phase bounded/resumable.
2. **Lifecycle invalidation during construction.** A snapshot could be released / superseded /
   revoked / aborted while its projection was still being built; the builder could finish and return
   a half-trusted result. **Fixed** in the provider.
3. **Off-thread claim not actually proven.** The scale spec used a *fake* worker running on the main
   thread. **Fixed** with a real `node:worker_threads` proof at 250k.

## 2. Source changes (rationale)

### `packages/data-hub/src/sparse/nav-build.ts` — bounded, resumable order phase

`BuildPhases.stepOrder(slice)` was rewritten to consume **at most ~`slice` units of work per call and
resume across calls**, while producing **byte-identical** `orderSourceIdx` and header metadata:

- **Flat:** the whole `[0, matched.length)` range is emitted selected-first, resuming across steps.
- **Grouped:** a bounded group scan (one budget unit per record) drives a per-group emission that
  resumes across steps — so a **single giant group** is emitted in bounded chunks, and **many small
  groups** never accumulate into a dataset-sized synchronous operation.
- **Header map** construction (previously `O(dataset)` in one shot) is folded into the bounded
  `stepAssign` pass via a `headerPtr` cursor, so no dataset-sized operation runs outside the budget.

Because the synchronous facade, the cooperative phased build, and the worker all share this one
`BuildPhases` machine, the fix covers **all execution paths**. `Order in / order out` is unchanged
(proven byte-identical in `sm200-bounded-ordering.spec.ts`).

### `packages/data-hub/src/sparse/data-hub-sparse-provider.ts` — lifecycle invalidation

- `reassertLive(entry)` checks `released` / `gone` and re-validates the active revision
  (`assertCurrent`); it is called **after** `ensureProjection` in `getRows`, `locateOption`,
  `navigationIndex`, `dataHubNavigationIndex`, and `countsFor`.
- `countsFor(entry, signal)` re-checks abort + `reassertLive` after the build; `getCounts` forwards
  the signal.
- `openQuery` passes `options.signal` to `countsFor`, re-checks abort, and on **any** throw deletes a
  half-open snapshot from the live map so a failed open never leaks a queryable entry.

`idle-gc.ts` (frozen) and the `IdleGcScheduler` were **not touched**. No scheduler changes.

## 3. Test evidence (unit / structural — fast, no IndexedDB)

All in `packages/data-hub/tests/sparse/` (full package suite: **680 passed, 15 skipped, 0 failed**):

| Spec | Proves |
| --- | --- |
| `sm200-bounded-ordering.spec.ts` (7 tests) | bounded `stepOrder` output is **byte-identical** to the pre-fix builder across flat / grouped / selected-first / disabled; resumability. Fail-before proven by reverting `stepOrder`. |
| `sm200-native-worker.spec.ts` (3 tests) | a **real** `node:worker_threads.Worker` (different `threadId`) builds a 250k projection (flat + grouped) off the main thread, exactly. Also contiguous multi-group and alternating-group shapes at 250k. |
| `sm200-lifecycle.spec.ts` (5 tests) | mutations **during construction** (revision advance → `StaleSnapshotError`, release → `StaleSnapshotError`, revoke → `AccessDeniedError`, abort → `ViewportAbortedError`) reject correctly and recover. Fail-before proven for abort by reverting only the signal plumbing. |
| `sm200-offthread-scale.spec.ts` (2 tests) | routing/cooperative compatibility at 130k. Header rewritten to state the worker is a **fake** (main-thread); the real off-thread proof is `sm200-native-worker.spec.ts`. |
| `sm200-provider-e2e.spec.ts`, `sm200-large-projection.spec.ts` | provider first/mid/final windows, revision/cancellation, 130k/250k structural correctness vs. an independent reference. |

## 4. Native IndexedDB browser qualification (real engine)

Harness: `packages/data-hub/qualification/sm200-published-projection/run-large-projection.mjs`.
Drives a real browser against **real IndexedDB**, Data Hub only (no React/Core/ERP). Every size is
run under **two scenarios** (flat, grouped) and the verdict is **per (size, scenario)**, never
aggregated. Each DB delete is verified-gone (re-open yields a fresh empty store).

**Candidate (local build) — PASS, exact windows:**

| Engine | 100k flat | 100k grouped | 250k flat | 250k grouped |
| --- | --- | --- | --- | --- |
| Chromium | PASS | PASS | PASS | PASS |
| Firefox | PASS | PASS | PASS | PASS |

**Published 1.0.0 (negative control) — reproduces the defect at the engine's floor:**

| Engine | 100k | 250k | 400k | 600k | Message |
| --- | --- | --- | --- | --- | --- |
| Chromium | ok | **RangeError** @getRows/@openQuery | — | — | `Maximum call stack size exceeded` |
| Firefox | ok | ok | ok | **RangeError** @getRows/@openQuery | `too many function arguments` |
| Node 24 | ok (60k) | **RangeError** (≈130k+) | — | — | `Maximum call stack size exceeded` |
| WebKit | — | — | — | — | **BLOCKED** (missing libicu74/libxml2/libflite1) |

The crash threshold is **engine-specific** (`PUBLISHED_CRASH_FLOORS`); the negative control requires a
`RangeError` only at/above the engine's floor. The defect is identical in every engine — only the size
at which the argument limit is crossed differs.

**Stage-separated timing (candidate, Chromium, native IDB):**

| Size | Scenario | install | openQuery | firstRows |
| --- | --- | --- | --- | --- |
| 100,000 | flat | ~11 s | ~4 ms | ~5 s |
| 100,000 | grouped | ~14 s | ~4.9 s | ~0.08 s |
| 250,000 | flat | ~32 s | ~0.4 ms | ~25 s |
| 250,000 | grouped | ~35 s | ~27 s | ~0.18 s |

Flat defers the projection build to the first `getRows` (so `firstRows` carries the build cost);
grouped builds during `openQuery`'s counts pass (so `openQuery` carries it). Numbers are in the
evidence JSON; a tmpfs browser profile made these installs 10–15× slower and caused spurious
`StorageQuotaError` — the harness now pins the profile to disk.

Evidence files: `evidence/large-projection-candidate.json`,
`evidence/large-projection-published.json`, `-candidate-firefox.json`,
`-published-firefox.json`, `-candidate-webkit.json` (BLOCKED), and `evidence/published-node-fail-before.json`.

## 5. Cross-engine notes

- `--browser chromium|firefox|webkit`.
- Files are served via Playwright request interception on a real `http://sm200.local` origin instead
  of a loopback TCP server, because sandboxed Firefox builds can refuse loopback HTTP
  (`NS_ERROR_NET_ERROR_RESPONSE`). Chromium accepts both; the switch is behavior-preserving.
- **WebKit is BLOCKED** on this host: `MiniBrowser: error while loading shared libraries:
  libicudata.so.74`. Installing `libicu74` / `libxml2` / `libflite1` requires root. Recorded as a
  `BLOCKED` verdict in evidence — not skipped silently.

## 6. Changed-file inventory (vs. base `727ab15`)

Source:
- `packages/data-hub/src/sparse/nav-build.ts` — bounded/resumable order phase + header map folded into `stepAssign`.
- `packages/data-hub/src/sparse/data-hub-sparse-provider.ts` — `reassertLive`, signal-aware `countsFor`, `openQuery` abort/cleanup.

Tests:
- `packages/data-hub/tests/sparse/sm200-bounded-ordering.spec.ts` (new)
- `packages/data-hub/tests/sparse/sm200-lifecycle.spec.ts` (new)
- `packages/data-hub/tests/sparse/sm200-native-worker.spec.ts` (new)
- `packages/data-hub/tests/sparse/sm200-offthread-scale.spec.ts` (header/claim corrected)

Qualification:
- `packages/data-hub/qualification/sm200-published-projection/run-large-projection.mjs` (per-scenario, fail-closed cleanup, cross-engine, engine-specific floor)
- `packages/data-hub/qualification/sm200-published-projection/README.md`, `.gitignore`, `evidence/*.json`

Docs:
- `docs/releases/DATA-HUB-SM-200-R1-HANDOFF-REPORT.md` (this file)

## 7. Verification performed

- `tsc --noEmit -p packages/data-hub/tsconfig.build.json` — clean.
- `eslint` on all changed source/test/harness files — clean (harness uses `/* eslint-env node */`).
  The repo-wide `eslint .` has pre-existing errors in bundled third-party JS; **none** are in files
  touched here.
- Full data-hub vitest suite — **680 passed, 15 skipped, 0 failed**.
- Browser qualification — all evidence above generated with the final harness.

## 8. Residual limitations (honest)

- **WebKit not exercised** — environment blocker (host libs, need root). Retry on a provisioned CI
  image (`npx playwright install --with-deps`) before any browser-compat sign-off.
- **Firefox negative control is at 600k**, not the 250k acceptance size — Firefox's larger
  max-arguments limit means published 1.0.0 does not overflow at 250k; the defect still exists and is
  reproduced at Firefox's own floor. This is not a mitigation of the defect.
- The harness is a **qualification artifact**, not wired into the CI `qualify:100k` job; it is run
  manually and its evidence committed. Wiring it into CI can be a follow-up.
- The 250k install dominates wall-clock (~30 s per scenario); the full 100k+250k flat+grouped run is
  minutes per engine.

## 9. Definition of done for this directive

- [x] Root cause addressed structurally: no dataset-sized synchronous work inside a single step.
- [x] Lifecycle invalidation during construction (release/supersede/revoke/abort) rejects correctly.
- [x] Real off-thread (native worker) 250k proof, flat + grouped.
- [x] Native IndexedDB acceptance at 100k and 250k, flat + grouped, exact windows — Chromium **and** Firefox.
- [x] Published 1.0.0 negative control reproduces the defect in every exercised engine.
- [x] Full suite / typecheck / lint clean on changed files.
- [ ] WebKit (blocked — needs provisioned host). **Not** claimed.
