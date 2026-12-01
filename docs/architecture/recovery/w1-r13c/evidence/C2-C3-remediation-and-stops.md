# W1-R13C — Bounded Remediation (C2) & Stop Conditions (C3)

## C2 — Bounded remediation decision

**Outcome: NO-OP (justified). No production source changes; no manufactured
code.**

Bounded remediation is authorized only for **reproducible, in-scope,
product-level defects**. C1 (`evidence/C1-findings-classification.md`) established:

- No P0 findings.
- No P1 findings. R13B's full cross-subsystem / concurrency / lifecycle / browser
  / perf / mutation qualification surfaced no reproducible functional defect on a
  supported path.
- The only remaining P2 items (R13A-F1 delegation bloat, R13A-F2 façade coupling)
  are advisory architecture debt with **no observable defect**; changing them
  would exceed bounded scope and risk the internal test contract.
- Remaining P3 items are pre-existing/documented (SSR entry API-075, inherited tsc)
  or already-closed test gaps (R13B-F2 M1, closed by B3-M1).

### Pre-existing E2E failures are out of scope (verified, not assumed)

The E2E failures (basic-selection `should close dropdown after selection` and
`should navigate with keyboard`; selected-options-virtualization under parallel
load; load-sensitive firefox option-hover/tooltip) are **pre-existing at the
parent build**, recorded in:

- `w1-r12a/evidence/05-e2e-baseline-vs-r12a.txt`
- `w1-r12a/IMPLEMENTATION-REPORT.md` (121–122)
- `w1-r12c/evidence/05-e2e-baseline-vs-r12c.txt`
- `w1-r12c/IMPLEMENTATION-REPORT.md` (135)

These predate all R10–R13 recovery work. Re-confirmed in R13C on the R13C build
with `--workers=1`: the two basic-selection failures reproduce deterministically
serially (6 passed / 2 failed), i.e. they are a test/fixture expectation mismatch
present at baseline, not a product regression and not a defect introduced or
masked by recovery. They are therefore **outside R13C remediation scope**.

No remediation commit is produced. This preserves the invariant that recovery
changes only touch production code when a real, reproducible defect demands it.

## C3 — Stop conditions (evaluated)

| Condition | State |
|-----------|-------|
| A P0/P1 reproducible product defect discovered | **Not triggered** — none found across R13A/R13B/R13C |
| Remediation would require public-surface change | **Not triggered** — public surface identical to `bf17387` |
| Remediation would require scaffolding/circumvention/manufactured code | **Not triggered** — no remediation performed |
| Requalification reveals a new failure vs parent | **Evaluated in C4** |
| Scope creep beyond W1-R13 (starting R14 / integration) | **Held** — R14 and integration remain unauthorized |

**No stop condition triggered at C2/C3.** Proceed to C4 requalification.
