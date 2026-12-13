# React — SM-201 Controlled Selection Ownership Handoff

> **FINAL SETTLEMENT — TL-SM201-FINAL-SETTLEMENT-001 (SM-201-CLOSEOUT-01).**
> Production implementation: **ACCEPTED AND FROZEN**. Scoped main certification:
> **ACCEPTED**. Release authorization: **HOLD**. See §18 for the authoritative
> settlement record.

Product verdict: **`SM-201 — CONTROLLED OWNERSHIP CORRECTED, INTEGRATED AND HOSTED-QUALIFIED`**
Infrastructure verdict (PR-event qualification): **`SM-201 — PR-EVENT QUALIFICATION INFRASTRUCTURE SETTLED`**
(the two verdicts are distinct and must not be conflated).

- Issue: #201 — *[React] Controlled Select retains rejected native selection when the controlled value prop remains unchanged*
- Package: `@smilodon/react` (minimal, additive provenance added to `@smilodon/core`)
- Branch: `fix/react-sm201-r1-controlled-ownership` (opened from `origin/main` @ `b412b3b`)
- Base commit: `b412b3b4cac43a59bdc73e906545ade1be3d02c0` (merge of PR #212, value-correlation fix only)
- R1 commit stack: `11351ac` (Core provenance + React op-identity) → `0421d60` (counterexamples) → `d133bdd` (three-engine qualification + pagination)
- Versions: `@smilodon/react@1.16.0`, `@smilodon/core@1.25.2`

> **PR lineage reconciliation (2026-12-13).** PR #212 merged the earlier value-correlation fix. PR #213 subsequently integrated the operation-identity R1 implementation into `main` at `054469511b4e3c4c52412ae5bc91407e9cd4928f`. PR #214 is the parallel R1 lineage and retains the expanded regression suite, packed-consumer harness, acknowledged-pagination fixture and mandatory three-engine CI. The two trees were compared at `0544695` and `4b3d61c`; production source contents were identical and only eight qualification/documentation/build-script files differed. PR #214 reconciles that lineage without replacing the integrated production implementation. Prior test results below describe their original tested revisions; the reconciled candidate requires fresh verification. H2G.16 ratification remains a separate reviewed change. Issue #201 remains open.

---

## 1. Scope

Fix the React adapter so that, in controlled mode (`value` supplied), the native
`enhanced-select` selection always reflects the last **committed** React
`value`, even when the parent rejects or defers a native proposal and the
`value` prop itself does not change. Correct the bug in the adapter itself
(no consumer workaround required). Preserve event semantics, async ownership,
value/data contracts, accessibility, and native identity.

Authorized Core work (per this round's directive): **minimal selection-event
provenance** — an additive, backwards-compatible `reason` / `operationId` on the
`change` event, plus a caller-supplied `operationId` on `setSelectedValues`.
This is the only Core change; no Core refactoring and no selection-policy
redesign.

Explicitly **out of scope**: Data Hub / SM-200 / #199 / #202 / #203; tooltip /
overflow; rendering optimization; unrelated adapter changes; breaking public
API; version bumps; publishing; issue closure; self-merge; test weakening or
masking.

## 2. Baseline reproduction (fail-before evidence)

Reproduced on the base commit via jsdom and re-confirmed via a **packed
consumer matrix** (§9.3) against the published `@smilodon/react@1.16.0` /
`@smilodon/core@1.25.2`:

- **Silent-rejection, single control**: `value="alpha"`, click `beta`, parent
  ignores `onChange`. After settle, `element.getSelectedValues()` returns
  `['beta']` — the committed value is `alpha`. **Diverges.**
- **Superseded in-flight commit**: a slow `fetchSelectedItems` for `['alpha']`
  resolves *after* a newer controlled `['gamma']` has been committed; the stale
  completion leaves native diverged and/or re-forwards a spurious proposal.
- **Controlled imperative `clear()`**: the adapter wrote native directly and
  assumed authority the controlled contract does not grant (it is the parent's
  `value` that decides), producing a divergent/duplicate callback.

## 3. Root cause (audit)

The controlled synchronization effect in `packages/react/src/Select.tsx`
(labeled *"Update selected value when it changes (controlled mode)"*) only
re-ran when React inputs (`value`, `isControlled`, `isElementUsable`,
`areValuesEqual`) changed. A native proposal mutates Core's internal selection
**without** changing those dependencies. When the parent rejects/defers by
keeping `value` unchanged, the effect never re-ran, so native state remained
diverged.

### Core inspection — event ordering facts

- `_dispatchSelection` is **synchronous**: `engine.dispatch(...)` →
  `_syncLegacySelectionFromEngine()` → `_assertSelectionProjection(...)`.
- The engine (`select-machine.ts` / `selection-policy.ts`) **silently rejects**
  invalid proposals by returning unchanged `selectedKeys` and **no**
  `SELECTION_CHANGED` effect.
- `_emitChange()` fires **unconditionally** after dispatch on user paths and
  reads the **committed** selection. A rejected proposal therefore produces a
  `change` whose `selectedValues` equals the committed value — *identical* in
  payload to an internal restore.
- `setSelectedValues` (local) emits one synchronous `change`; (serverSide) awaits
  `_loadSelectedItemsByValues` → `_selectedResolver.resolve(..., emitChange)`,
  asynchronous, superseded ops dropped via `_asyncGeneration`.

### The attribution problem and why payload correlation was rejected

Because a rejected proposal and a programmatic restore both emit a `change`
carrying the *committed* values, **payload equality cannot distinguish them**.
A prior iteration correlated the adapter's own restores by target value set,
but that is unsound: when a genuine proposal carries the same value set as a
concurrently pending restore, the two are indistinguishable, and the adapter
**can** end up swallowing (hiding) a real consumer proposal. Counterexample
tests (§9.1 A/D/G) demonstrate this.

### Resolution: operation identity from Core

The correct owner of attribution is Core, which already knows the
`SelectionReason` and which operation produced a change. We add **minimal,
additive provenance**:

- `ChangeEventDetail.reason?: SelectionReason` — why the selection changed
  (`pointer | keyboard | programmatic | form-reset | external-value-sync`).
- `ChangeEventDetail.operationId?: string` — set only when the change is the
  resolution of a specific caller-issued `setSelectedValues(values, { operationId })`.
- `SetSelectedValuesOptions.operationId?: string` — correlates a caller write
  with the `change` it eventually produces (local or async).

Both fields are **optional and enumerable**, and only set when defined, so the
legacy `detail` shape is preserved for existing consumers.

## 4. Event-ordering summary

| Path | Timing | `change` payload | Provenance |
| --- | --- | --- | --- |
| Pointer/keyboard user select | synchronous | committed values | `reason` = `pointer`/`keyboard`; no `operationId` |
| `setSelectedValues` (local) | synchronous | requested values | `reason='external-value-sync'` + `operationId` (if supplied) |
| `setSelectedValues` (serverSide) | async (post-resolve) | requested values | `reason='external-value-sync'` + `operationId` (if supplied) |
| superseded async op | never emitted | — | dropped by `_asyncGeneration` |

Adapter-relevant ordering: native proposal → Core `change` (committed values,
`reason`) → consumer `onChange`. On rejection the parent keeps `value`; the
adapter observes divergence and restores. Only the restore's own `change`
(correlated by `operationId`) is swallowed.

## 5. Implementation

### 5.1 Attribution by operation identity (replaces value correlation)

The adapter **never** attributes a `change` by payload. It attributes only by
`operationId`:

- `inflightOperationsRef: Map<string, { operationId, kind: 'commit' | 'restore' }>`
  — every controlled write the adapter issues to native is registered here with
  a unique, monotonically-increasing `operationId` (`sm-201:<kind>:<seq>`).
- In `handleChange`, if the incoming `detail.operationId` is present **and** in
  `inflightOperationsRef`, the entry is consumed and the change is attributed to
  the adapter's own write (not forwarded). Otherwise the change is a genuine
  consumer proposal and is forwarded exactly once.

This is exact and **cannot hide a real proposal**: a genuine proposal carries
*no* `operationId` (Core never stamps user proposals), so it can never collide
with an adapter write even when the value sets are identical.

### 5.2 Issuing identified writes

- `issueOperationId(kind)` → unique id; registers it in `inflightOperationsRef`.
- `restoreSelection` / the controlled commitment effect / imperative `clear`
  all issue identified `setSelectedValues(values, { operationId })`. Because the
  id is explicit, the resulting `change` (local or async, in order or
  out-of-order) is unambiguously correlated.
- `invalidateInflightOperations()` bumps the generation and clears the map when a
  new controlled `value` supersedes pending work.

### 5.3 Reconciliation — `reconcileControlledSelection(element)`

Given the committed `value` and native `getSelectedValues()`:

- If **set-equal** (membership, order-independent) → nothing to do.
- Otherwise issue an identified restore toward committed; if the write returned a
  Promise (serverSide), re-check after settle under `mountedRef` +
  `pendingRestoreTokenRef`, bounded to `RECONCILE_ATTEMPTS = 2` (no loop).

### 5.4 Normalised value comparison

- `normalizeCommittedValues(value)`: single `""` sentinel → `[]`.
- `areValueSetsEqual(a, b)`: **membership** equality used only to decide "is a
  restore needed" — **never** for attribution.

### 5.5 The Core `change` handler

```
handleChange(event):
  if uncontrolled:                       # unchanged behaviour
    setInternalValue(...); onChange(...); return
  const { operationId } = event.detail
  if (operationId !== undefined && inflightOperationsRef.has(operationId)):
    inflightOperationsRef.delete(operationId)   # OUR write -> swallow
    return
  onChange(...)                          # genuine proposal: forward once
  queueMicrotask: if mounted & same element: reconcileControlledSelection(element)
```

### 5.6 Controlled commitment effect

Compares normalized sets and drives native through an **identified** write; its
`change` is swallowed by operation identity, so an external `value` change
updates native with **zero** extra consumer callbacks. The uncontrolled default
effect uses a plain `setSelectedValues` (no provenance needed).

### 5.7 Imperative `clear()`

- Controlled: **proposal only** — `onChange(multiple ? [] : "")`, then
  `queueMicrotask(reconcile)`. The adapter **does not** write native directly; if
  the parent rejects, native is restored to committed; if it accepts, the
  commitment effect writes native. No assumed authority, no duplicate callback.
- Uncontrolled: unchanged.

### 5.8 Lifecycle

A mount effect sets `mountedRef = true`; unmount sets it false, bumps
`pendingRestoreTokenRef`, and clears `inflightOperationsRef`, so an in-flight
async restore can never take ownership after unmount and never forwards a
correlated change.

## 6. Event semantics

- **Exactly one consumer proposal per genuine native selection.**
- **No duplicate proposal** for the adapter's own write (correlated by
  `operationId`, never by payload).
- **No unsolicited callback** during external controlled synchronisation.
- **No reconciliation loop**: identified restore → change consumed → native
  committed-equal → stops.
- Uncontrolled mode semantics are untouched.

## 7. Async ownership

- serverSide writes are awaited and re-checked under mount + token guard.
- A newer controlled `value` **supersedes** in-flight operations
  (`invalidateInflightOperations`) — a slow `fetchSelectedItems` resolution can
  never re-assert stale ownership.
- A rejected restore is **recoverable** on the next proposal.
- Unmount during pending work does not throw and takes no ownership.
- Superseded async ops are dropped in Core via `_asyncGeneration` and thus never
  emit a `change` at all.

## 8. Value / data contracts

- `getSelectedValues()` (native truth), rendered selection, and displayed label
  agree after every scenario.
- Single `value` (`string`) and multiple `value` (`string[]`) both honoured;
  single `""` sentinel maps to "no selection".
- Set-order equivalence never causes spurious writes.
- `maxSelections` remains enforced by Core; the adapter preserves ownership.
- Core `ChangeEventDetail` remains additive-compatible (§3).

## 9. Regression matrix

### 9.1 Operation-identity regression suite (jsdom)
`packages/react/tests/sm201-operation-identity.spec.tsx` — **13 tests**:
A equal-payload genuine proposal forwarded once; B rapid rejected; C deferred
multi; D superseded server commit no-op; E failed restore recovers; F sync
accept; G out-of-order completion; H clear rejected; I clear accepted; J unmount;
K StrictMode; L native identity; M Core provenance `reason`, user proposal has
no `operationId`.

**Fail-before proof:** with `Select.tsx` reverted to the base version, **A, D, G
fail** (the counterexamples that value-correlation masking would hide). The
prior claim that value-correlation "cannot hide a real proposal" is therefore
**retracted** — §14.

### 9.2 R1 correlation-ledger counterexample & lifecycle suite (jsdom)
`packages/react/tests/sm201-r1-correlation-counterexamples.spec.tsx` — **14 tests**.
This is the *adversarial* suite specifically designed to fail if attribution ever
regresses to value/set correlation or drops an operation-identity guarantee:

- Sequence 2–7 (deferred multi accept/reject; repeated multi rejection; external
  multi clear; imperative clear rejected; StrictMode; acknowledged pagination;
  source replacement during hydration).
- Each drives a **gate/barrier** (`makeGate()`) so an operation is genuinely
  in-flight when a competing write arrives — no timing sleeps.

**Fail-before proof (R1 base `b412b3b`, value-correlation `Select.tsx`):** 4 of
14 **fail**; 10 pass. The failures are the genuine discriminators:

- restoration event → `expected 0 to be greater than 0`
- cancelled restoration → `expected ['alpha'] to deeply equal []`
- restoration rejection then equal-target → `expected ['beta'] to deeply equal ['alpha']`
- controlled imperative clear rejection → `expected [] to deeply equal ['alpha','beta']`

This independently reproduces the §14 retraction: value correlation cannot
preserve ownership under these interleavings.

### 9.2b Existing controlled-selection suite (jsdom)
`packages/react/tests/sm201-controlled-selection.spec.tsx` — **35 tests**, all
pass (single/multiple accept/reject/defer, event semantics, async + lifecycle,
interaction/a11y, compatibility).

### 9.3 Packed-consumer matrix (behavioral, on published vs candidate archives)
Reproducible driver: `scripts/sm201-packed/run.mjs` (`npm run test:sm201:packed:candidate`
/ `npm run test:sm201:packed:published`). It builds an isolated consumer, installs
either the **packed** candidate Core+React or the **registry** archives (never
aliased to the workspace), and runs
`scripts/sm201-packed/sm201-packed-consumer.spec.tsx` — the eight Issue #201
scenarios (silent-rejection restore; equal-payload proposal forwarded once;
superseded commit; controlled clear rejected; controlled clear accepted; multiple
rejected addition; multiple accepted addition; multiple rejected chip removal)
through the public API under vitest + jsdom:

- **Published baseline** (`@smilodon/react@1.16.0` + `@smilodon/core@1.25.2`):
  **3 pass / 5 fail** — the divergence signatures (silent rejection, controlled
  clear reject, controlled clear accept, multi rejected addition, chip removal).
- **Candidate archives** (`smilodon-core-1.25.2.tgz` +
  `smilodon-react-1.16.0.tgz`, packed from this branch): **8/8 pass**, isolated
  install resolving the candidate Core dist (driver asserts the packed
  `dist/index.js` contains the `external-value-sync` provenance marker).

## 10. Native browser qualification (`tests/e2e/sm-201`)

Real controlled `Select` driven through each engine, reading independent
sources of truth (`getSelectedValues()`, rendered selection, consumer
`onChange` log, element identity, focus, direction, hydration).

- **Chromium: 19/19 pass (local).**
- **Firefox: 19/19 pass (local).**
- **WebKit: not runnable on this host** — missing system libs (`libicu74`,
  `libxml2`, `libflite1`; sudo blocked). Deferred to hosted CI, which installs
  the WebKit deps via `npx playwright install --with-deps webkit`.

Scenarios (19): silent rejection restores; immediate acceptance; deferred
acceptance; deferred rejection; external replacement (no onChange); multi
rejected addition; multi accepted addition; focus preserved; keyboard ownership
on rejection; **multi rejected chip removal**; **multi deferred acceptance**;
**controlled imperative clear rejection (restores, one empty proposal)**;
**controlled imperative clear acceptance**; **native identity (no remount)**;
**external sync (no duplicate callbacks)**; **LTR restoration**; **RTL
restoration**; **hydration (server-side resolve, no onChange)**; **acknowledged
pagination (PAGE_1→PAGE_2 load-more, controlled selection preserved across
async acknowledged pages)**.

The fixture bundles from `dist/`, so both Core and React must be rebuilt before
building the fixture (CI does this explicitly). The CI job enforces all three
engines executed via a fail-closed JSON walk (no engine may report <1 test).

## 11. Regression protection

- **React unit suite:** 124/124 pass (8 files), including the 35 controlled-selection,
  13 operation-identity, and 14 R1 counterexample tests.
- **Core suite:** 116 files / 1656 pass, 1 expected-fail, 1 skipped.
- **Data-loading:** 48 pass. **Contracts:** 73 pass, 6 skipped.
- **React typecheck:** clean. **Changed-file ESLint:** clean.
- **Builds:** Core + React + root workspace builds succeed.
- **Fail-before:** new tests A/D/G fail without the fix (§9.1); 4/14 R1
  counterexamples fail without the fix (§9.2); packed matrix 5/8 fail on
  published baseline (§9.3).

## 12. Evidence summary

| Check | Result |
| --- | --- |
| SM-201 operation-identity suite | 13/13 pass |
| SM-201 R1 counterexample suite | 14/14 pass (4/14 fail-before at base) |
| SM-201 controlled-selection suite | 35/35 pass |
| Full React suite | 124/124 pass |
| Fail-before (Select.tsx at base) | A/D/G + 4/14 counterexamples fail |
| Packed matrix (published baseline) | 3 pass / 5 fail |
| Packed matrix (candidate) | 8/8 pass |
| React typecheck | clean |
| Changed-file ESLint | clean |
| Core suite | 116 files / 1656 pass (1 expected-fail, 1 skipped — pre-existing) |
| Data-loading / Contracts | 48 / 73 pass |
| E2E Chromium | 19/19 pass |
| E2E Firefox | 19/19 pass |
| E2E WebKit | deferred to hosted CI (host missing system libs) |
| react-adapter full suite (Chromium) | 19/19 pass (incl. `:837`) |
| H2G.16 gate (local) | differenceCount=12 (all additive), commandFailures=0 |

## 13. Files changed

**Core (additive provenance):**
- `packages/core/src/types.ts` — `ChangeEventProvenance`, `SetSelectedValuesOptions`; `ChangeEventDetail extends ChangeEventProvenance`.
- `packages/core/src/index.ts` — export the new types.
- `packages/core/src/components/enhanced-select.ts` — `_pendingChangeProvenance`, `_emitChange(provenance)`, `_stageChangeProvenance`, provenance-tagged emission sites, `setSelectedValues(values, { operationId })`.
- `packages/core/src/components/enhanced/selected-value-resolver.ts` — carry `changeProvenance` through `ResolveEffects`; stage under generation guard.
- Core tests: `tests/change-event-provenance.spec.ts` (new, 11); exact-shape updates in `enhanced-select-selection-compatibility.spec.ts`, `enhanced-select-compatibility-projection.spec.ts`, `w1-p1-2-set-selected-values-ordering.spec.ts`, `w1-p1-2-t4-interaction-events.spec.ts` (additive `reason`).

**React (operation-identity ownership):**
- `packages/react/src/Select.tsx` — `ControlledOperation`, `inflightOperationsRef`, `issueOperationId`, `invalidateInflightOperations`, `reconcileControlledSelection`, attribution-by-`operationId`, controlled `clear()` as proposal only.
- `packages/react/tests/sm201-operation-identity.spec.tsx` — new, 13 tests.
- `packages/react/tests/sm201-r1-correlation-counterexamples.spec.tsx` — new, 14 tests (adversarial interleavings; 4/14 fail-before).

**E2E / contracts / CI:**
- `tests/e2e/sm-201/react-fixture.tsx` — added `hydrated`, `setDir`, `removeChip`, probe `dir`/`hostIsEnhanced`; acknowledged-pagination harness (`paginated`/`paginate`/`loadedItemCount`, PAGE_1/PAGE_2).
- `tests/e2e/sm-201/sm-201-controlled-ownership.spec.ts` — 19 scenarios (17 + acknowledged pagination + prior).
- `tests/contracts/react.contract.spec.ts` — `clearsViaImperativeAPI` uses a stateful controlled parent (controlled clear is a proposal).
- `.github/workflows/ci.yml` — `sm-201-controlled-selection-e2e` job on PRs to `main`: installs `--with-deps chromium firefox webkit`, runs all three engines, dual `list`/`json` reporters, fail-closed "assert all three engines executed" step.
- `scripts/sm201-packed/run.mjs` + `scripts/sm201-packed/sm201-packed-consumer.spec.tsx` — Step 9 packed-candidate behavioral driver (8 Issue #201 scenarios) with `test:sm201:packed:candidate` / `test:sm201:packed:published` scripts.
- `package.json` — the two `test:sm201:packed:*` scripts.
- `docs/releases/REACT-SM-201-CONTROLLED-SELECTION-HANDOFF.md` — this document.

No version bumps, no publish, no issue closure, no self-merge.

## 14. Limitations

- WebKit native qualification could not run on this host (§10); it is enforced on
  hosted CI where `libicu74`/`libxml2`/`libflite1` are installed via
  `npx playwright install --with-deps webkit`.
- **Correction to the prior handoff:** the earlier "Path A" value-set
  correlation claim that it "cannot hide a real proposal" was **wrong** and is
  retracted. Value-set equality cannot distinguish a genuine equal-payload
  proposal from a concurrent restore; the counterexample tests A/D/G prove it.
  Attribution is now by Core `operationId`, which is exact.
- A `change` whose `operationId` names an operation that has since been
  invalidated (superseded) is dropped by Core before emission; the adapter never
  sees it.

## 15. Design decision — Core operation identity (chosen) vs value correlation (rejected)

- **(A) Core operation-identity provenance — chosen.** Minimal, additive,
  backwards-compatible `reason`/`operationId`; exact attribution; cannot hide a
  genuine proposal. This is the authorized minimal Core selection-event
  provenance.
- **(B) Adapter-side value correlation — rejected.** It was the original
  approach, but it is unsound: equal-payload genuine proposals can be masked
  (§14). Retained only as the fail-before counterexample in tests.

## 16. Verdict

**`SM-201-CONTROLLED-SELECTION-01 — CONTROLLED OWNERSHIP CORRECTED AND QUALIFIED`**

Controlled selection ownership is corrected by attributing Core selection events
by operation identity; every React (124/124), Core (1656), data-loading (48) and
contract (73) suite passes; fail-before is proven in-suite (A/D/G), by 4/14 R1
counterexamples, and on the published baseline (packed matrix); and the fix is
qualified natively on Chromium (19/19) and Firefox (19/19). WebKit runs on hosted
CI (system libraries unavailable on this host). The governed H2G.16 gate reports
exactly the 12 expected additive differences with 0 command failures.

## 17. Hosted-CI status and E2E failure classification

- Candidate `react-adapter.spec.ts` full suite (Chromium) — **19/19 pass**,
  including `:837`. Base (`dea3bde`) and candidate both pass `:837`; **no
  regression**.
- Remaining known-red E2E on `main` are **pre-existing and non-SM-201**:
  `sm192-load-more-label.spec.ts`, `option-reopen-active-state.spec.ts`
  (WebKit), `group-loading-style-customization.spec.ts`, and the WebKit
  `selected-label-tooltip.spec.ts:253` documented flake. None touch
  controlled-selection ownership.
- Local note: the host's `http_proxy` intercepts `localhost` causing `503` from
  the dev server; E2E runs use `NO_PROXY=localhost,127.0.0.1`. WebKit is
  blocked by missing system libs.
- New CI job `sm-201-controlled-selection-e2e` runs on every PR to `main`
  (Chromium, Firefox and WebKit are mandatory in hosted CI; local WebKit is environmentally blocked).

### H.2G.16 certified-baseline gate
The governed `Baseline test identity and outcome comparison` gate (pinned
baseline `c1e95d6`) was run locally against this branch — report at
`test-results/h2g16-local/assertions/comparison.json`. It reports exactly **12
differences**, all `baseline: missing → candidate: passed` — the 12 net-new
SM-201-R1 Core provenance/parity assertions (11 `change-event-provenance.spec.ts`
+ 1 `enhanced-select-selection-compatibility` H. event parity). **0 removed, 0
regressed, 0 changed-outcome, 0 command failures** (`commandFailureCount: 0`).
The 1119 accepted pre-existing manifest-covered changes match the expected count
(1119). This is a pure additive coverage delta; the fail-closed manifest requires
a Technical Lead decision to accept new identities. A bounded proposal is filed at
`docs/architecture/h2g16/H2G16-SM-201-R1-DIFFERENCES-PROPOSAL.md` (with
`H2G16-SM-201-R1-PROPOSED-RECORDS.json`; proposed digest `e8185c44…`, count
1080). The manifest itself is **not** modified by SM-201 — ratification is a
reviewed follow-up. The 14 R1 counterexample React tests are **outside** the three
gated suites (core-unit, data-loading, contracts), so they do not affect the gate.
(Note: on the prior PR state `9f0efd9` this gate was green because the 12 tests
did not yet exist.)

### React Native emulator comparison
`Controlled React Native emulator comparison (not certification)` fails with
`EMULATOR_OUTCOME: failure` (Android emulator did not start). The
`react-native-runtime-certification` workflow has failed on **every run since
2026-12-08** across many unrelated commits — **pre-existing and environmental**,
not SM-201.

---

## 18. Final Settlement Record (TL-SM201-FINAL-SETTLEMENT-001)

### 18.1 Authoritative integration identities

| Item | Value |
| --- | --- |
| Pull request | **#220** (integrated) |
| Candidate commit | `56d936f15a1aec77617c016b179ae46a7af2f334` |
| Integrated revision (main) | `b2952c4962c8f621f51592a5a36f2dbbe7444fb9` |
| Qualified tree | `3ea69ec0a484c841807c84a8181302b46b720680` (identical to candidate tree) |
| Hosted certification run | **`49123198832`** (main push) |
| Hosted certification job | `151108963891` |
| Hosted certification artifact | `16680645452` |
| H2G.16 hosted run | **`49123198761`** |

### 18.2 Accepted results — independently verified hosted evidence

The following were **independently re-verified** from downloaded hosted artifacts
(not merely reported):

- Native browser qualification (main push `49123198832`): **57/57** (chromium 19, firefox 19, webkit 19), unexpected 0, flaky 0, skipped 0, exit 0, Playwright 1.59.1 — validator `PASSED (certification)`, `checkoutPolicy=main-commit`.
- H2G.16 hosted (`49123198761`): **differences 0**, **commandFailures 0**, baseline `c1e95d6`, candidate `b2952c4`, accepted 1131/1131.
- Historical acceptance manifest: **1,080 records, unchanged** (digest `e8185c44…`; baseline reference `c1e95d6` unchanged).

### 18.3 Accepted results — locally reported supporting evidence

These were produced on the isolated candidate worktree and are preserved as
supporting (non-authoritative) evidence under `ci-diagnostics/`:

- Validator regression suite: **68/68 pass** (48 original preserved + 20 new for §3.1/§3.2).
- Packed consumer: **8/8 pass** (Core `1.25.2` + React `1.16.0`; SHA-256 core `8d547ced…`, react `2fc9a92f…`).
- Three consecutive regression executions: **PASS** (identical across runs on `56d936f`/tree `3ea69ec`: build, typecheck, core 1656 pass/1 expected-fail/1 skip, data-loading 48, react 124, contracts 73/6 skip, validator 68).
- Local native smoke: 57/57 + 12 negative controls (report digest `89b0d88…` preserved), diagnostic validator PASS.

### 18.4 Pre-merge certification failure and root cause

The original PR #220 hosted qualification executed all 57 browser scenarios
successfully but **failed certification**: `actions/checkout@v4` defaults to a
shallow (depth 1) fetch, so the synthetic `pull_request` merge commit had no
visible parents (`git show -s --format=%P HEAD` was empty). Provenance recorded
`checkoutPolicy=main-commit` with 0 parents, mismatching the event-derived
`synthetic-pr-merge` expectation; the validator correctly failed closed.

### 18.5 Infrastructure correction status

- Correction: `fetch-depth: 0` on the SM-201 job checkout (commit `06a512b`,
  recovered via provenance-preserving cherry-pick onto latest `main` as `1023d4a`).
- Delivered as infrastructure-only PR **#221** (`ci(sm-201): preserve synthetic
  merge parent provenance`). PR-event synthetic-merge run **`49128455538`**:
  SM-201 job `success`, validator `PASSED (certification)`,
  `checkoutPolicy=synthetic-pr-merge`, parents `[b2952c4, 1023d4a]` (2, correct
  order), 57/57, exit 0, Playwright 1.59.1. **PR-event qualification
  independently demonstrated** (not substituted by the main-push certification).
- Integration of #221 into `main` remains subject to authorized maintainer
  review (no self-merge).

### 18.6 Residual CI attribution (exact)

Baseline `49112307089` (`89c189d`) vs integrated main `49123198832` (`b2952c4`),
`build-and-test` → "E2E tests":

- Shared: **8** · Baseline-only: **0** · Main-only: **1**
- Main-only (classified **unresolved**): `webkit :: selected-label-tooltip.spec.ts:253:3 :: hides a hovered chip tooltip after horizontal scrolling moves its trigger fully out of view`.
- The Firefox `react-adapter.spec.ts:837` failure is **shared** with the
  immediate baseline; its relationship to the original SM-201 production
  correction remains **unproven**.
- These are preserved in the consolidated release-certification backlog. No
  unrelated production repair is authorized under this close-out directive.

### 18.7 Release restrictions

Release authorization is **HOLD**. Issue #201 remains **open** until the corrected
npm artifacts have been published and independently verified. No npm publication,
no version change, no issue closure occurred under this settlement.
