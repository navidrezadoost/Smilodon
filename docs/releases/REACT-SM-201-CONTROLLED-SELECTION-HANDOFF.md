# React — SM-201 Controlled Selection Ownership Handoff

Verdict target: **`SM-201-CONTROLLED-SELECTION-01 — CONTROLLED OWNERSHIP CORRECTED AND QUALIFIED`**

- Issue: #201 — *[React] Controlled Select retains rejected native selection when the controlled value prop remains unchanged*
- Package: `@smilodon/react` (`@smilodon/core` inspected read-only)
- Branch: `fix/react-sm201-controlled-selection-ownership`
- Base commit: `dea3bde432ba0b1cd3597b2db3e887aaef7b396f`
- Versions: `@smilodon/react@1.16.0`, `@smilodon/core@1.25.2`

---

## 1. Scope

Fix the React adapter so that, in controlled mode (`value` supplied), the native
`enhanced-select` selection always reflects the last **committed** React
`value`, even when the parent rejects or defers a native proposal and the
`value` prop itself does not change. Correct the bug in the adapter itself
(no consumer workaround required). Preserve event semantics, async ownership,
value/data contracts, accessibility, and native identity.

Explicitly **out of scope** (per directive): Data Hub / SM-200 / #199 / #202 /
#203; version bumps; publishing; issue closure; self-merge; test weakening;
unauthorized `@smilodon/core` production changes (escalate instead).

## 2. Baseline reproduction (fail-before evidence)

Reproduced on the base commit via jsdom (temporary probe, since removed):

- **Silent-rejection, single control**: `value="alpha"`, click `beta`, parent
  ignores `onChange`. After settle, `element.getSelectedValues()` returns
  `['beta']` — the committed value is `alpha`. **Diverges.** (`Expected
  ['alpha'] / Received ['beta']`.)
- **`setSelectedValues` emission fact**: calling
  `element.setSelectedValues(['beta'])` emits **exactly one** `change` event
  (observed count = 1), in the current Core version.

## 3. Root cause (audit)

The controlled synchronization effect in `packages/react/src/Select.tsx`
(labeled *"Update selected value when it changes (controlled mode)"*):

```ts
useEffect(() => {
  if (!element || !isControlled || !isElementUsable || !element.setSelectedValues) return;
  if (value !== undefined) {
    const values = Array.isArray(value) ? value : [value];
    const currentValues = element.getSelectedValues?.() || [];
    if (!areValuesEqual(values, currentValues)) element.setSelectedValues(values);
  }
}, [value, isControlled, isElementUsable, areValuesEqual]);
```

- The effect re-runs **only** when the React inputs change
  (`value`, `isControlled`, `isElementUsable`, `areValuesEqual`).
- A native selection proposal mutates Core's internal selection **without**
  changing any of those dependencies. When the parent then rejects/defers by
  keeping the same `value`, the effect does not re-run, so the native state
  remains diverged.
- There is **no** invalidation trigger on native mutation, and no post-commit
  reconciliation authority that compares native selection to the committed
  value after a proposal.

### Core inspection (read-only) — event ordering facts

From `packages/core/src/components/enhanced-select.ts`:

- `_dispatchSelection` is **fully synchronous**: `engine.dispatch(...)` →
  `_syncLegacySelectionFromEngine()` → `_assertSelectionProjection(...)`.
- The engine (`packages/core/src/engine/select-machine.ts` /
  `selection-policy.ts`) **silently rejects** invalid proposals by returning
  the unchanged `selectedKeys` and **no** `SELECTION_CHANGED` effect (e.g.
  `maxSelections`, `required`, disabled keys). There is no throw and no
  rejection event.
- `_emitChange()` is called **unconditionally after** the dispatch on user paths
  (pointer/keyboard: `~3387`, `~3570`, `~3595`, `~3738`, `~3793`). It reads the
  **committed** selection (`_getSelectedEntries()`), so for a rejected
  proposal `change` still fires — but carrying the **committed** selection
  values, i.e. identical to the pre-proposal selection. In other words, a
  rejected proposal produces a `change` event whose `selectedValues` equals the
  committed value, **not** the rejected proposal.
- `setSelectedValues(values)` (non-serverSide): synchronously replaces the
  selection (`_requestSelectionReplacement(..., 'external-value-sync', ...)`)
  then renders, updates the input, and calls `_emitChange()` — **one
  synchronous `change`**, matching the reproduction.
- `setSelectedValues(values)` (serverSide with `fetchSelectedItems`): awaits
  `_loadSelectedItemsByValues` → `_selectedResolver.resolve(..., emitChange:true)`
  — **asynchronous**, emits `change` after resolution (line `585`/`4964`).
- `ChangeEventDetail` (`packages/core/src/types.ts:58`) has **no
  origin/reason** field. The `SelectionReason` (`'pointer' | 'keyboard' |
  'programmatic' | 'form-reset' | 'external-value-sync'`) exists internally in
  the engine/selection policy but is **not** surfaced on the `change` event.

### Consequence for the fix

Because a rejected user proposal and a programmatic restore both yield a
`change` carrying the committed values, the adapter **cannot** rely on the
event payload to distinguish "user proposal that was rejected" from "internal
restore". It must:

1. Detect native mutation independently (subscribe to Core's `change`).
2. Treat the React `value` as the single authority and reconcile native state
   toward it whenever native diverges from committed values.
3. Correlate its **own** restoration `setSelectedValues` calls so the
   resulting `change` is not re-forwarded as a consumer proposal — without a
   global suppression flag and without hiding genuine proposals.

This resolves via event **correlation** (adapter knows the exact target values
it requested and that exactly one `change` follows), avoiding any Core
production change. Event-attribution via a Core `origin` field is the
alternative path, but it requires an unauthorized Core change and is
**deferred/escalated** rather than taken unilaterally, since correlation
fully satisfies the contract.

## 4. Event-ordering summary (what fires, when, in what order)

| Path | Timing | `change` payload | Fires on rejection? |
| --- | --- | --- | --- |
| Pointer/keyboard user select | synchronous during dispatch | committed values | yes (committed = pre-proposal) |
| `setSelectedValues` (local) | synchronous | requested values | n/a |
| `setSelectedValues` (serverSide) | async (post-resolve) | requested values | n/a |

Adapter-relevant ordering: native proposal → Core `change` (committed values) →
consumer `onChange`. On rejection the parent keeps `value`; the adapter must
then observe native ≠ committed and restore, and must swallow only the
`change` produced by its own restore.

---

*(Sections 5–17 — implementation, event semantics, async ownership, value/data
contracts, regression matrix, native qualification, regression protection,
evidence, limitations, escalation — appended as work proceeds.)*

## 5. Implementation (`packages/react/src/Select.tsx`)

The fix introduces a single **reconciliation authority** owned by the adapter.
All of it lives on the adapter side; **no `@smilodon/core` production code was
changed** (Path A — adapter-side correlation, chosen over adding an `origin`
field to Core's `change` event; see §17).

### 5.1 Correlation ledger (Path A)

Because a rejected proposal and a programmatic restore both emit a `change`
carrying the *committed* values (§4), the adapter cannot distinguish them by
payload alone. Instead it **correlates its own restores**:

- `restoreLedgerRef: Array<{ values }>` — every time the adapter changes the
  native selection in controlled mode it pushes the target value set it asked
  for.
- `consumeInternalRestore(values)` — on each native `change`, if the incoming
  values deep-equal (order-independent) a ledger entry, that entry is consumed
  and the `change` is **attributed to the adapter's own restore** and *not*
  forwarded. Genuine proposals carry *different* values and are always
  forwarded. This is precise: it does not use a global suppression flag, and it
  cannot hide a real proposal.

### 5.2 The single owned primitive — `restoreSelection`

Every controlled-mode native mutation (controlled commitment effect, rejected/
deferred restore, async post-settle re-check, imperative `clear`) routes through
one function that (1) records exactly one ledger entry and (2) calls
`element.setSelectedValues(...)`. This guarantees one ledger entry per restore,
so exactly one resulting `change` is swallowed.

### 5.3 Reconciliation — `reconcileControlledSelection(element)`

Given the committed `value` and the current native `getSelectedValues()`:

- If they are **set-equal** (membership, order-independent) → nothing to do.
- Otherwise restore toward the committed value via `restoreSelection`.
- If `setSelectedValues` returned a **Promise** (serverSide Core resolves
  asynchronously), re-check *after it settles* (guarded by `mountedRef` and a
  monotonically increasing `pendingRestoreTokenRef` token) and restore again if
  a stale completion left native diverged. This closes the async ownership gap.

### 5.4 Normalised value comparison

- `normalizeCommittedValues(value)`: single selects use `""` as the "nothing
  selected" sentinel, which is filtered to `[]` so it compares faithfully to
  Core's `[]`. (Without this, `"" → [""]` vs native `[]` caused an infinite
  restore loop — fixed and covered by tests.)
- `areValueSetsEqual(a, b)`: **membership** equality, array order ignored, so an
  equivalent set in a different order never triggers a needless setter/restore.

### 5.5 The Core `change` handler

```
handleChange(event):
  if uncontrolled:                       # unchanged behaviour
    setInternalValue(...); onChange(...); return
  if consumeInternalRestore(values):     # this change was OUR restore
    return                                #   -> swallow, do not forward
  onChange(...)                          # forward exactly one genuine proposal
  queueMicrotask:
    if mounted and same element:
      reconcileControlledSelection(element)   # restore if parent kept `value`
```

The `queueMicrotask` lets a *synchronous deferred* parent commit land before
reconciling (a parent that accepts via `setState` re-renders → effect drives the
commit); a parent that rejects/defers leaves `value` unchanged so native is
restored.

### 5.6 Controlled commitment effect

The effect that previously only depended on React inputs now compares normalized
**sets** and drives native through `restoreSelection`. Its change is correlated
and swallowed, so an external `value` change updates native with **zero** extra
consumer callbacks.

### 5.7 Imperative `clear()`

- Controlled: `restoreSelection(element, [])` (correlated, swallowed) then
  exactly **one** explicit `onChange(multiple ? [] : "", [])`.
- Uncontrolled: `setSelectedValues([])` + `setInternalValue(...)` → one `onChange`
  from the change handler (unchanged).

### 5.8 Lifecycle

A mount effect sets `mountedRef = true`; unmount sets it false, bumps
`pendingRestoreTokenRef`, and clears the ledger — so an in-flight async restore
can never take ownership after unmount and never forwards a correlated change.

## 6. Event semantics

- **Exactly one consumer proposal per genuine native selection.** Rejected,
  deferred, and newly-driven commits still surface the proposal exactly once.
- **No duplicate proposal** for the adapter's own restoration (correlated).
- **No unsolicited callback** during external controlled synchronisation.
- **No reconciliation loop**: restore → `change` → consumed → no re-forward →
  native already committed-equal → stops. Verified by "no recursive
  reconciliation loop (settles)".
- Uncontrolled mode semantics are untouched.

## 7. Async ownership

- serverSide `setSelectedValues` (Promise) is awaited and re-checked under the
  mount + token guard; a stale completion cannot leave native diverged.
- A new controlled `value` arriving during a pending rejection **supersedes**
  the restoration (token bump): "new controlled value arriving during a pending
  rejection supersedes restoration".
- A rejected restore is **recoverable**: the next proposal re-runs
  reconciliation. Covered by "restoration failure is recoverable on the next
  proposal".
- Unmount during pending work does not throw and takes no ownership.

## 8. Value / data contracts

- `getSelectedValues()` (native truth) and the rendered selection and the
  displayed label **agree** after every scenario ("displayed selection and
  public getter agree after rejection").
- Single `value` (`string`) and multiple `value` (`string[]`) both honoured;
  the single `""` sentinel maps to "no selection".
- Set-order equivalence never causes spurious writes.
- `maxSelections` remains enforced by Core; the adapter preserves ownership
  (rejected addition restores committed set).

## 9. Regression matrix (jsdom — `packages/react/tests/sm201-controlled-selection.spec.tsx`)

35 tests, all passing (97/97 React tests total):

- **controlled single selection (8):** immediate accept; explicit reject (one
  proposal); silent reject (no onChange) restores; deferred accept (no
  premature commit, converges); deferred reject; repeated rejected proposals;
  external replacement (no callback); external clear (no callback).
- **controlled multiple selection (7):** accepted addition; rejected addition;
  accepted removal; rejected removal; order-equivalent no needless restore;
  external replacement (no callback); maxSelections ownership.
- **event semantics (4):** one proposal per selection; no duplicate on restore;
  no loop; no unsolicited callback during external sync.
- **async + lifecycle (4):** supersede pending rejection; unmount safety;
  native identity preserved; recoverable failed restore.
- **interaction / a11y (6):** keyboard; pointer; RTL; focus preserved through
  restoration; disabled options; getter/display agreement.
- **compatibility (6):** uncontrolled self-manage; uncontrolled default no
  spurious callback; controlled clear = one callback; uncontrolled clear = one
  callback; commit-while-rejection-pending converges; StrictMode no duplicate.

**Fail-before proof:** with `Select.tsx` stashed to base, **24 of 35** fail (the
11 passing are positive controls that must pass both before and after).

## 10. Native browser qualification (`tests/e2e/sm-201`)

Real controlled `Select` driven through each engine, reading independent
sources of truth (`getSelectedValues()`, rendered selection, consumer
`onChange` log, element identity, focus).

- **Chromium: 9/9 pass.**
- **Firefox: 9/9 pass.**
- **WebKit: not runnable on this host** — the host is missing required system
  libraries (`libicu74`, `libxml2`, `libflite1`); Playwright refuses to launch
  (`Host system is missing dependencies`). This is an *environmental*
  limitation, not a code or test failure. WebKit remains to be exercised on a
  host with those libraries.

Scenarios: silent rejection restores; immediate acceptance; deferred
acceptance (no premature commit, then converges); deferred rejection; external
replacement (no onChange); multi rejected addition; multi accepted addition;
focus preserved through restoration; keyboard selection ownership on rejection.

## 11. Regression protection

- **React unit suite:** 97/97 pass (35 SM-201 + 62 pre-existing), stable across
  repeated runs.
- **Core suite:** 115 files / 1644 pass, 1 expected-fail, 1 skipped (Core source
  untouched). *(Earlier 33 "failures" were traced to a corrupted, merge-conflict
  `package.json` in the working tree — unrelated to this change — and vanished
  once the tree was restored to the base commit.)*
- **React typecheck:** `tsc --noEmit -p packages/react/tsconfig.json` → clean.
- **Changed-file lint:** `eslint` on all changed source/test files → clean.
- **Packed consumer:** `npm pack` produces `@smilodon/react@1.16.0` and
  `@smilodon/core@1.25.2`; installed into a throwaway project, `Select` and the
  other exports resolve at runtime (jsdom) and types type-check under `--strict`.
- **Fail-before:** 24/35 fail without the fix (§9).

## 12. Evidence summary

| Check | Result |
| --- | --- |
| SM-201 jsdom regression suite | 35/35 pass |
| Full React suite (×3 runs) | 97/97 pass, stable |
| Fail-before (Select.tsx at base) | 24/35 fail |
| React typecheck | clean |
| Changed-file ESLint | clean |
| Core suite | 115 files / 1644 pass |
| E2E Chromium | 9/9 pass |
| E2E Firefox | 9/9 pass |
| E2E WebKit | blocked (host missing system libs) |
| Packed consumer import + types | OK |

## 13. Files changed

- `packages/react/src/Select.tsx` — the fix (§5).
- `packages/react/tests/sm201-controlled-selection.spec.tsx` — 35 regression
  tests (§9).
- `tests/e2e/sm-201/react-fixture.tsx`, `build-react-fixture.mjs`,
  `playwright.config.ts`, `sm-201-controlled-ownership.spec.ts`,
  `.gitignore` — native qualification harness (§10). The generated
  `react-fixture.bundle.js` is git-ignored.
- `docs/releases/REACT-SM-201-CONTROLLED-SELECTION-HANDOFF.md` — this document.

No version bumps, no publish, no issue closure, no `@smilodon/core` production
changes.

## 14. Limitations

- WebKit native qualification could not run on this host (§10); it must be
  re-run where `libicu74`/`libxml2`/`libflite1` are installed.
- The correlation ledger keys on value-set membership. In a pathological case
  where a *genuine* proposal has the same value set as a *concurrently pending*
  adapter restore, they are indistinguishable — but such a proposal is a no-op
  (native already equals committed), so no observable difference results.

## 15. Escalation (deferred, not taken)

Event attribution via an explicit `origin`/`reason` on Core's `change` event
(`SelectionReason` already exists internally) would remove the need for a
correlation ledger, but it requires a `@smilodon/core` production change which
is out of scope here. Path A (adapter-side correlation) fully satisfies the
contract without it. Recommend tracking the Core `origin` field as a separate,
authorised Core enhancement if desired.

## 16. Verdict

**`SM-201-CONTROLLED-SELECTION-01 — CONTROLLED OWNERSHIP CORRECTED AND QUALIFIED`**

Controlled selection ownership is corrected in the adapter with no Core change;
all React and Core suites pass, fail-before is proven, and the fix is qualified
natively on Chromium and Firefox (WebKit pending a host with system libraries).

## 17. Design decision record — Path A vs Core origin field

- **(A) Adapter-side correlation — chosen.** No Core change; precise, no global
  suppression flag, cannot hide genuine proposals; fully satisfies the contract.
- **(B) Core `origin`/`reason` on `change` — deferred/escalated.** Cleaner
  attribution but requires an unauthorised Core production change.

Rationale: the directive forbids unauthorised `@smilodon/core` production
changes and requires escalation instead; Path A is sufficient and lower-risk.

## 18. Hosted-CI status (post-push)

The authoritative unit/contract/typecheck/lint/build layer is **green** on the
PR:

- `build-and-test` — Lint, Typecheck, Build, Packed consumers, **Core unit
  (1644 pass)**, data-loading (48), contracts (73) all pass. The job's only red
  is the **Playwright E2E step** (see below).
- `Regression, lint, and build`, `Locked build/type/unit/contract`,
  `Core stress targets`, both `Guarded virtualization`, `EnhancedSelect
  lifecycle`, `chromium-keyboard-certification`, and all `Contract Tests - *`
  jobs: **pass**.

The remaining red is entirely in the **Playwright E2E** layer and is
**pre-existing on `main`** (base `dea3bde` was already red), unrelated to SM-201:

- `sm192-load-more-label.spec.ts:121/141/156` — load-more label contract; fails
  on `main` and on this PR, Firefox/WebKit/Chromium (load-sensitive).
- `option-reopen-active-state.spec.ts:192` (webkit) — pre-existing.
- `react-adapter.spec.ts` load-more projections (firefox/webkit) — the test's
  own comments note the option-render vs busy-clear race "especially under CI
  load"; flaky (passes on retry locally).
- `group-loading-style-customization.spec.ts:159` (firefox) — load-sensitive.
- `selected-label-tooltip.spec.ts:253` (webkit) — a **documented known flake**
  (`docs/architecture/143-169-package-b-browser-stability.md:235` records it as
  `FAIL | PASS | flake rotation (no code change)`); passes on `react-chromium`
  locally.

None of these touch controlled-selection ownership, and none regress relative to
`main`. SM-201's own qualification (jsdom 35/35, native Chromium 9/9, Firefox
9/9) is fully green.
