# W1-R13C — Findings Classification (C1)

**Parent chain:** R13A `2a61a72` → R13B `86f6d7f` / `2342c10` → R13C (this worktree)
**Scope:** classify every outstanding finding from R13A and R13B by severity
(P0–P3), with source, reproducibility, owner, and disposition. This is a
classification/decision record; remediation (C2) acts only on reproducible,
in-scope defects.

## Severity rubric

- **P0** — data loss, security, or crash / silent corruption on a supported path.
- **P1** — observable functional defect on a supported path (wrong output, broken
  interaction) that is reproducible and deterministic.
- **P2** — maintainability/robustness concern without observable functional defect
  on a supported path (architecture debt, load-sensitive flake, delegation bloat).
- **P3** — informational: pre-existing/documented/inherited, outside recovery
  scope, no action.

## Inventory

| ID | Sev | Source | Reproducible? | Observable defect? | Owner | Disposition (C2) |
|----|-----|--------|---------------|--------------------|-------|------------------|
| R13A-F1 | P2 | 35 delegation-only private methods in `EnhancedSelect` façade | Deterministic (source) | No | EnhancedSelect façade | **Not remediated** — advisory; removal risks internal test contract; out of bounded-fix scope |
| R13A-F2 | P2 | Façade directly couples to 14 owners + 19 engine symbols | Deterministic (dep graph) | No | EnhancedSelect façade | **Not remediated** — layering correct, advisory, monitor |
| R13A-F3 | P3 | SSR entry import throws `HTMLElement is not defined` in no-DOM Node (documented API-075 limit) | Deterministic (`node -e`) | Only outside documented contract | package entry | **Not remediated** — pre-existing/documented; out of scope |
| R13A-F4 | P3 | Root/Core tsc inherited diagnostics (31/53) | Deterministic | No (pre-existing) | whole repo | **Not remediated** — identities unchanged R13A→R13B; out of scope |
| R13B-F1 | P3 | Firefox option-hover-geometry & tooltip failures under parallel E2E load | Load-sensitive; passes serially (19/19) | No (flake, not product) | E2E harness | **Not remediated** — proven load flake; pre-existing harness flakiness |
| R13B-F2 | P3 | M1 mutation initially survived (mutation-test gap, not a defect) | Deterministic | No (test gap) | tests | **Closed in R13B** by B3-M1 discriminator; product code unchanged and correct |

## Assessment

- **No P0 findings.**
- **No P1 findings.** R13B's cross-subsystem matrix (X01–X18), concurrency,
  lifecycle, browser, perf, and mutation qualification surfaced **no
  reproducible functional defect on a supported path**. The pre-existing E2E
  failures (basic-selection close+keyboard; selected-options-virtualization) are
  unchanged from the parent and proven against the parent build in R12 — not
  introduced by recovery work and therefore not in R13C remediation scope.
- P2 items (F1, F2) are advisory architecture debt with no observable defect;
  remediating them would exceed bounded scope and risk the internal test
  contract. Disposition: logged, not remediated.
- P3 items (F3, F4, R13B-F1, R13B-F2) are pre-existing/documented/inherited or
  already-closed test gaps. No action.

**Consequence for C2:** no in-scope, reproducible, product-level defect exists
to remediate. C2 will record a no-op with justification rather than manufacture
changes. Bounded remediation remains conditional on discovering a defect in
C4 requalification; if none appears, C2 stays no-op.
