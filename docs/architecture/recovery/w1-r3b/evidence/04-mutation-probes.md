# W1-R3B — Step 7: Mutation probes (test-strength)

Each probe corrupts `selection-compatibility.ts`, runs the W1-R3B characterization spec
(11 tests), records failures, restores the module (verified byte-identical via `diff`).

| Probe | Injected regression | Caught by characterization |
|---|---|---|
| P1 | `reconcileAndProject` builds no indices/items (empty projection) | 7 / 11 fail |
| P2 | `projectActive` always returns `-1` | 9 / 11 fail |
| P3 | `reconcileAndProject` projects detached (cache-only) records | 1 / 11 fail (S2) |
| P4 | `reconcileAndProject` never prunes the retained cache | 1 / 11 fail (S11) |

Also confirmed: P4 is additionally caught by the W1-R3A spec (2/24 fail, group E).
P1-P3 are also caught by the W1-R3A spec. All modules restored byte-identical after
each probe (sha256 86c51f09…).

Conclusion: the reconciliation contract (projection correctness P1, active resolution P2,
detached-record exclusion P3, cache pruning P4) is genuinely detected by independent,
literal-expected tests — not tautological, not derived from the implementation.
