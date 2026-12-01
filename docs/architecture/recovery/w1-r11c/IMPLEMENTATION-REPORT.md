# W1-R11C — Interaction-Boundary Consolidation

**Increment:** W1-R11C (third of R11A → R11B → R11C)
**Branch:** `codex/w1-r11c-interaction-boundary-consolidation`
**Parent:** `452a2806` (W1-R11B HEAD, `refactor(core): isolate navigation execution ownership`)
**Commit subject:** `docs(recovery): publish W1-R11C interaction-boundary consolidation analysis`
**Core version:** unchanged (1.23.3).
**Scope:** LOCAL ONLY (no push / merge / rebase / tag / version bump / publish).
**Outcome:** **Documented no-op on source** (permitted by the directive). This
increment delivers the ownership inventory, responsibility budget, remaining-debt
register, and façade-feasibility analysis; it introduces **no code changes**
because no additional boundary is justified without a substantive extraction that
belongs to a later increment.

---

## 1. Objective

Consolidate (C1–C6): take stock of every field/method and its owning concern,
identify residual interaction-boundary debt, and consolidate where justified — or,
where not, record a **documented no-op**. Do not force boundaries that add
indirection without reducing complexity.

## 2. Inventory (C1)

Full field and method inventories are in `evidence/01-field-inventory.txt` and
`evidence/02-method-inventory.txt`. Summary at W1-R11B HEAD (`452a280`):

- `enhanced-select.ts`: **5,845 lines**, **217 methods** (26 public API + 191 private), **80 instance fields**.
- **14 extracted subsystem owners** totalling **3,620 lines**:

| Module | Lines | Owner role |
|--------|------:|-----------|
| acknowledged-request-controller | 867 | data-request coordination |
| guarded-virtualization | 513 | bounded rendering window |
| component-structure | 405 | shadow/DOM structure |
| selected-presentation | 387 | selected chips/presentation |
| custom-option-realizer | 262 | custom option DOM |
| open-selected-scroll | 233 | deferred open-selected scroll (R11A) |
| popup-geometry | 194 | placement/stacking geometry |
| option-realizer | 159 | option DOM realization |
| render-scheduler | 136 | render-cycle generations |
| selected-value-resolver | 119 | selected resolution |
| navigation-executor | 101 | keyboard-intent dispatch (R11B) |
| connection-lifecycle | 86 | connect/disconnect resources |
| configuration-lifecycle | 85 | config reconciliation order |
| interactive-event-binding | 73 | listener acquisition/release |

## 3. Ownership map (C2)

Plain state (56 fields) clusters into coherent concerns:
config/keyboard-gen (3), DOM refs (7), **selected-label tooltip (10)**,
**busy presentation (4)**, engine-mirror `_state` (1), render/virtualization view (2),
open-time snapshots (2), empty state (1), arrow/identity (2), interaction range
anchor (1), chip presentation (3), interaction suppression/drag (3), other (11).
Detail: `evidence/01-field-inventory.txt`.

## 4. Responsibility budget & debt register (C3–C4)

See `evidence/03-responsibility-budget.md`. Largest residual clusters that are
coherent and extractable (future candidates): selected-label tooltip (10 fields /
~11 methods), pointer interaction (`_multiScrollDrag` + suppress flags + document
pointerdown), busy presentation (4 fields / ~5 methods), open-time snapshots (3
fields). 

**Spurious-boundary check (deliberately NOT extracted):**
- `_suppressBlurClose` (4 sites) and `_suppressNextOpenClick` (8 sites) each guard a
  distinct flow in 2–3 handlers; wrapping two booleans in a coordinator adds
  indirection without reducing complexity → **not a justified boundary**.
- `_rangeAnchorKey` is a single `SelectKey` read/written in two keyboard helpers →
  extraction relocates one field → **not justified**.

## 5. Façade feasibility (C5–C6)

Current 5,845 lines; target ~900. Realizing a ~900-line façade requires shedding
~4,900 lines. Remaining extractable logic plausibly accounts for well under 2,000
lines; the rest is public API (26 methods), lifecycle wiring, engine-effect
runners, config merge, and glue. **A single ~900-line façade is not feasible in one
increment.** Realistic path: staged extraction of clusters (tooltip, pointer, busy,
open-snapshots) across dedicated W1-R12+ increments, after which the component
plausibly reaches ~1,500–2,500 lines; ~900 remains a multi-phase target.

## 6. Gates (documented no-op — identical to R11B `452a280`)

| Gate | R11B 452a280 | R11C | Verdict |
|------|--------------|------|---------|
| Core unit | 100 / 1448 / 1 | 100 / 1448 / 1 | IDENTICAL |
| Root tsc | 31 | 31 (identical ids) | IDENTICAL |
| Core tsc | 53 | 53 (identical ids) | IDENTICAL |
| Lint | 0 / 6 | 0 / 6 | IDENTICAL |
| Build / data-loading / SSR / contracts / e2e | green | green | IDENTICAL |

No source changes → all gates provably unchanged. Core unit run + root/core tsc
re-verified directly on this worktree HEAD (see `evidence/00-gates.txt`).

## 7. Verdict

W1-R11C complete as a **documented no-op**: the interaction-boundary inventory,
ownership map, responsibility budget, debt register, and façade feasibility are
recorded; no additional boundary is justified without a substantive extraction
deferred to W1-R12+. The component is left exactly at the R11B state (all gates
green, real-browser behavior preserved). Local commit only.

This concludes W1-R11 (R11A → R11B → R11C). Proceeding to the consolidated
W1-R11 report and immutable review archive; then STOP.
