# P05 — W08 Report: Conformance, Performance & Cross-Engine Qualification (P05-W08-REPORT)

**Status:** W08 complete (W08.1–W08.8). **P05 is NOT accepted here** — this feeds `V2-P05 — SYNCHRONIZATION_ACCEPTANCE`, the TL gate.
**Related:** `P05-CONFORMANCE-MATRIX.md`, `P05-PERFORMANCE-RESULTS.md`, `P05-W08-FAILURE-CLASSIFICATION.md`, `ADR-013-SYNC-COORDINATOR.md`, `P05-SYNC-PROTOCOL.md`.

This report summarizes what W08 proved, what it measured, and what it surfaced — separating
**verified correctness**, **characterized performance**, and **open follow-ups**. It is deliberately
honest: findings that do not flatter the implementation are recorded, not buried.

---

## 1. Scope

W08 turns the P05 synchronization work (W01–W07) into acceptance-grade evidence along four tracks:

| Sub-phase | Purpose | Status |
|---|---|---|
| W08.1 | Conformance matrix (traceability spine) | ✅ `P05-CONFORMANCE-MATRIX.md` |
| W08.2 | `SYNC-01…24` conformance tests (result **and** persisted state) | ✅ `conformance.spec.ts` (24 tests) |
| W08.3 | Mandatory changes-vs-snapshot contract check | ✅ matrix §5 + SYNC tests |
| W08.4 | Storage integrity under fault injection | ✅ `storage-integrity.spec.ts` (5 tests) |
| W08.5 | Real-browser performance benchmarks | ✅ `P05-PERFORMANCE-RESULTS.md` |
| W08.6 | Cross-engine (Chromium/Firefox/WebKit) qualification | ✅ all 3 engines pass E1–E7 |
| W08.7 | Failure classification | ✅ `P05-W08-FAILURE-CLASSIFICATION.md` |
| W08.8 | Deliverables + this report | ✅ |

---

## 2. Conformance (W08.1–W08.4)

- **Matrix** maps the four P05 phase invariants to enforcing modules and to **24 closed criteria
  `SYNC-01…24`** (each anchored to a protocol `MUST` / ADR-013 invariant / `WP-*` row — none invented).
- **Every conformance test asserts both** the public `SyncResult` **and** the committed persistent state
  (active manifest, streamed rows, nav projections). "Returned success" alone never passes.
- **Storage integrity** (W08.4) injects quota/write failures mid-transaction via a Proxy `IDBFactory`
  and proves: prior revision intact, staging abandoned, integrity metadata consistent with rows,
  checkpoint never advances past an uncommitted page, recovery idempotent.
- **Test totals:** sync suite **151 tests / 11 files**; full data-hub suite **317 tests / 26 files** —
  all passing; `tsc` clean.

Coverage by invariant (see matrix §2 for the full table):

| Invariant | Criteria | Proof |
|---|---|---|
| #1 no partial sync becomes active | SYNC-05,07,13,14,20 + INT-01..05 | atomic publish; staged-abandon |
| #2 no mixed-revision queries | SYNC-16,17,18,21,22 | revision consistency |
| #3 no deletion disappears | SYNC-08,09,12,15 | tombstones + checkpoint ordering |
| #4 no post-revocation publish | SYNC-02,03,19,23,24 | AccessGate epoch fence |

---

## 3. Performance (W08.5) — summary (see `P05-PERFORMANCE-RESULTS.md` for tables)

- Measured the **real `SnapshotInstaller`** against **native Chromium IndexedDB**, one fresh DB per
  sample, wall-clock to publish ack (D12: resolves after commit).
- 5k / 50k fully characterized (N = 3). 100k is a **scalability limit** (cold ≈ 95 s; warm
  non-deterministic/stalls) — reported, not hidden.
- Representative medians: 5k cold/warm/delta ≈ 673/767/694 ms; 50k cold/warm/delta ≈ 33.7/49.3/55.5 s.
- **No PASS/FAIL budget is declared** — proposed thresholds go to the TL for ratification.

**Two characterized product observations (follow-up candidates, NOT fixed under W08):**
1. **Delta is O(N):** `applyDelta` materializes + re-publishes the whole revision → delta ≈ warm at 50k.
2. **No old-revision GC:** storage grows per full install; drives the 100k limit and the earlier
   multi-sample harness crash (F1).

---

## 4. Cross-engine qualification (W08.6)

A dedicated browser fixture (`docs/v2/p05/evidence/w08-engine/`) runs seven checks against each engine's
**native IndexedDB**, asserting result **and** persisted state:

| Engine | Version | E1 install | E2 delta-atomic | E3 conflict | E4 gen-fence | E5 partial | E6 recover | E7 tombstone | Result |
|---|---|---|---|---|---|---|---|---|---|
| Chromium | 147.0.7727.15 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **PASS** |
| Firefox | 148.0.2 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **PASS** |
| WebKit | 26.4 (container) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **PASS** |

WebKit required the Playwright container (host lacks its system deps — F3); within the container it
passes all seven. The sync durability contract holds across all three engines.

---

## 5. Failures (W08.7)

Five non-passes were encountered and classified — **none as an implementation defect**:

- **F1** harness accumulation crash → *test/fixture issue* (fixed: fresh context per sample).
- **F2** 100k warm stall → *environment limitation + scalability characteristic* (reported).
- **F3** WebKit host skip → *environment limitation* (passes in container).
- **F4** foreground command timeouts → *invocation issue*.
- **F5** artifact overwrite → *test/fixture issue* (preserved).

Full detail (commands, versions, expected/observed, exit codes) in `P05-W08-FAILURE-CLASSIFICATION.md`.

---

## 6. Deliverables

**Documents**
- `docs/v2/p05/P05-CONFORMANCE-MATRIX.md` — invariant→criteria→module→test spine; §5 contract check.
- `docs/v2/p05/P05-PERFORMANCE-RESULTS.md` — measurements, 100k limit, proposed thresholds.
- `docs/v2/p05/P05-W08-FAILURE-CLASSIFICATION.md` — F1–F5 classification.
- `docs/v2/p05/P05-W08-REPORT.md` — this report.

**Tests**
- `packages/data-hub/tests/sync/conformance.spec.ts` — SYNC-01…24 (24 tests).
- `packages/data-hub/tests/sync/storage-integrity.spec.ts` — INT-01…05 (5 tests).

**Browser evidence**
- `docs/v2/p05/evidence/w08-sync-perf/{entry.ts,run.mjs,result.json,result.txt}` — perf runner + results.
- `docs/v2/p05/evidence/w08-engine/{entry.ts,run.mjs,result.json,result.txt,result.webkit.json,result.webkit.txt}` — cross-engine runner + results.

---

## 7. What the TL is asked to decide at the gate

1. **Accept W08 conformance evidence** (151 sync / 317 total tests, invariant coverage complete).
2. **Ratify (or adjust) performance thresholds** in `P05-PERFORMANCE-RESULTS.md` §5, or choose to gate
   100k correctness-only and defer 100k performance.
3. **Accept or reprioritize the two follow-up candidates** (O(N) delta; no old-revision GC).
4. **Confirm cross-engine acceptance** (all three engines pass E1–E7).

No P05 acceptance is claimed by W08. The final disposition is the TL's at
`V2-P05 — SYNCHRONIZATION_ACCEPTANCE`.
