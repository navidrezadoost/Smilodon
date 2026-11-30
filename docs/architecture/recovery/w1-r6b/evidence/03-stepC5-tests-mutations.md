# W1-R6B · C5 — Tests & Bounded Mutation Probes

## New tests
`packages/core/tests/w1-r6b-snapshot-projector.spec.ts` — 6 tests pinning the extracted projection boundary:
1. Projector is the single owner of the projection lifecycle (controller has no projection-internal fields;
   pending/attempt surfaced through the projector).
2. Projection attempt identity (attempt increments through the projector → `attempt: 1` on first projection).
3. Failure + retry through the projector (before-publish failure stays pending; retry completes with the
   originating request identity).
4. Supersession invalidation (wait resolves `false` → projection stays pending, no complete publication).
5. Coordinator remains the request authority during projection (activeRequest clears, items/next-eligible
   position committed by the coordinator).
6. No second request/selection state machine (projector exposes no coordinator/engine/registry/selection fields).

Result with new spec: **89 files / 1297 passed / 1 skipped** (baseline 88/1291/1; +1 file / +6 tests).

## Bounded mutation probes
Harness: `/tmp/r6b_mutation.sh`. Each probe applies a source mutation to the projector, runs the new spec
under a **hard `timeout --signal=KILL` bound**, classifies (assertion-failure vs timeout vs pass), restores
the source, and verifies the **sha256 is byte-identical** to baseline.

| Probe | Mutation | Expected | Result |
|-------|----------|----------|--------|
| M1 | Neutralize attempt increments (`attempt += 1`) | deterministic assertion failure | **ASSERTION-FAILURE (1 failed)** |
| M2 | Failure clears pending (breaks stays-pending) | deterministic assertion failure | **ASSERTION-FAILURE (1 failed)** |
| M3 | Ignore supersession (render `false` treated as complete) | deterministic assertion failure | **ASSERTION-FAILURE (1 failed)** |
| M4 | Synchronous infinite loop in projection (hang) | bounded timeout, reported separately | **TIMEOUT (bounded 30s, rc=137) reported separately** |

**Timeout is reported separately from assertion failures** (per the strengthened quality requirement).
After every probe: `RESTORE OK` and final `sha256` == baseline
`a17cf150cca994155a881cfd50dda610a98aec9a35d43c4d2a8c2ac05a41c37c`.
