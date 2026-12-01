# W1-R6A · C5 — Tests & Bounded Mutation Probes

## New tests
`packages/core/tests/w1-r6a-request-controller.spec.ts` — 6 tests pinning the extracted ownership boundary:
1. Controller is the single owner of the coordinator handle (no component-side field; compatibility accessor delegates).
2. Coordinator remains authority for identity / query generation / pagination position.
3. Readiness + projection-pending compatibility accessors delegate to the controller.
4. Latest-wins pending-search-query coalescing across the boundary (input typed during projection → single new generation for the latest query).
5. Deterministic teardown on disconnect through the controller.
6. Double-enable rejected through the controller seam.

Result: **6 passed**.

## Bounded mutation probes
Harness: `/tmp/r6a_mutation.sh`. Each probe applies a source mutation, runs the new spec under a
**hard `timeout --signal=KILL` bound**, classifies the outcome (assertion-failure vs timeout vs pass),
restores the source, and verifies the **sha256 is byte-identical** to baseline.

| Probe | Mutation | Expected | Result |
|-------|----------|----------|--------|
| M1 | Neutralize latest-wins coalescing (`pendingSearchQuery` not stored) | deterministic assertion failure | **ASSERTION-FAILURE (1 failed)** |
| M2 | Break controller teardown ownership (`disconnect` no-op) | deterministic assertion failure | **ASSERTION-FAILURE (1 failed)** |
| M3 | Synchronous infinite loop in projection (hang) | bounded timeout, reported separately | **TIMEOUT (bounded 30s, rc=137) reported separately** |

**Timeout is reported separately from assertion failures** (per the strengthened quality requirement).
After every probe: `RESTORE OK` and final `sha256` == baseline
`e6b4b40cb64c4331a001dc54763d9f68b6dcf5abe974c9860ce91982763fb9cf`.

Post-restore re-run of the new spec + `phase-2e-acknowledged-data-loading.spec.ts`: **27 passed**.
