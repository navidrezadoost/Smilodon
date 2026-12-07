# P05 — Synchronization Performance Results (P05-PERFORMANCE-RESULTS)

**Workstream:** P05-W08.5 (performance benchmarks).
**Status:** characterization evidence. **Reported measurements + proposed thresholds only — no PASS/FAIL is declared here.** A PASS/FAIL against a budget is the Technical Lead's decision at `V2-P05 — SYNCHRONIZATION_ACCEPTANCE`.
**Related:** `P05-CONFORMANCE-MATRIX.md` (§4 maps SYNC-24/§5 to this evidence), `ADR-013-SYNC-COORDINATOR.md`, `P05-SYNC-PROTOCOL.md`.
**Raw evidence:** `docs/v2/p05/evidence/w08-sync-perf/{entry.ts,run.mjs,result.json,result.txt}`.

---

## 1. What is measured

Every sync policy converges on the **same** atomic persist path — `SnapshotInstaller.install` /
`applyDelta` → the single `publish`/`publishDelta` transaction — so measuring the installer measures
the durability cost shared by all five policies. The benchmark drives the **real** `SnapshotInstaller`
against **Chromium's native IndexedDB** (not fake-indexeddb), from source, bundled by esbuild.

Three operation shapes are timed **separately** (they are different IO/durability profiles):

| Op | Definition |
|---|---|
| **COLD** | First full-snapshot `install` into an empty database. |
| **WARM** | Full-snapshot `install` replacing an existing active revision (one prior revision seeded, untimed). |
| **DELTA** | `applyDelta` of a small change set (`1%` upserts + up to `10` deletes) onto the active revision (base seeded, untimed). |

**Timing semantics.** Each measurement is wall-clock around the `await` of the installer call. Per the
**D12 ack rule** the promise resolves only *after the publish transaction commits* (`withTransaction`
resolves on `oncomplete`), so the figures include transaction commit — not just staging. This is the
browser **transaction-durability** cost; it is explicitly *not* an fsync-of-storage-hardware claim.

**Isolation.** The installer has **no old-revision GC**: every full install leaves the prior published
revision behind. To keep each sample storage/memory-bounded and independent, the runner opens a
**fresh browser context (fresh database) per `(size, op, sample)`** (see `run.mjs`). This was also the
cause of an earlier apparent "crash": accumulating un-GC'd prior revisions across 3 samples in one
long-lived page exhausted the renderer at 50k. That is a *characteristic of the current installer*, not
a measurement artifact, and is called out in §4.

**Statistics.** Per `(size, op)`: median, p95, max, min, mean over N samples; raw per-sample values are
kept in `result.json`/`result.txt`. Sizes: 5 000, 50 000, 100 000 records.

---

## 2. Environment

| | |
|---|---|
| Browser | Chromium **147.0.7727.15** (Playwright headless shell), native IndexedDB |
| Node | v24.13.1 |
| Launch flags | `--no-sandbox --enable-precise-memory-info --js-flags=--max-old-space-size=4096 --disable-dev-shm-usage` |
| Command | `NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 SP5W08_SIZES=<sizes> SP5W08_SAMPLES=<n> node docs/v2/p05/evidence/w08-sync-perf/run.mjs` |
| Samples | 3 for 5k/50k; 1 for 100k (see §3 rationale) |

---

## 3. Results

### 3.1 Measured (median / p95 / max, ms; N samples)

| size | op | median | p95 | max | records after | revision |
|---|---|---|---|---|---|---|
| 5 000 | cold | 673 | 673 | 783 | 5 000 | 1 |
| 5 000 | warm | 767 | 767 | 780 | 5 000 | 2 |
| 5 000 | delta | 694 | 694 | 701 | 4 990 | 2 |
| 50 000 | cold | 33 713 | 33 713 | 34 787 | 50 000 | 1 |
| 50 000 | warm | 49 328 | 49 328 | 71 304 | 50 000 | 2 |
| 50 000 | delta | 55 547 | 55 547 | 56 672 | 49 990 | 2 |

These are the values in the committed `result.txt`/`result.json` (N = 3). An earlier repeat run of the
same configuration produced 5k cold/warm/delta ≈ 577/762/619 ms and 50k cold ≈ 33 s / warm ≈ 44 s /
delta ≈ 66 s; the two runs agree to within normal CI variance and both show the same shape (delta ≈
warm at 50k). Raw per-sample arrays are in `result.json`.

`records after` / `revision` confirm **both** the returned result **and** committed persistent state:
per sample, `getActiveManifest(...).datasetRevision` and `countRecords(...)` were read back from the
DB after the ack. Delta `records after = size − 10` (deletes applied; upserts replace in place), exactly
as expected.

### 3.2 100 000 records — feasibility (measured limit, not a suppressed failure)

100 000 records is measured but is at the **edge of feasibility** under the current installer memory
profile, and full multi-op runs are **not reliably reproducible** in the headless renderer. Findings:

- **COLD 100k**: completes reliably. Two independent single-sample runs measured **91 535 ms** and
  **98 411 ms** (≈ 95 s). The first install writes 100 000 staged rows and publishes them.
- **WARM 100k**: a single sample completed once at **156 843 ms**; on a subsequent isolated run the warm
  step **stalled** (>4 min, renderer CPU idle) rather than completing. Warm must read back *and*
  rewrite/delete the prior 100 000-row revision inside the single publish transaction — at 100k this is
  at the boundary of what the headless Chromium IDB backend completes without effectively hanging.
- **DELTA 100k**: not separately captured — every multi-op 100k run was terminated (time cap / hang)
  before a clean delta sample, because warm at 100k is already non-deterministic. Given §4.1 (delta is
  O(N) and ≥ warm at smaller sizes), 100k delta is expected to be ≥ warm and shares warm's problem.

**Conclusion for 100k.** Durability performance at 100k is **not a supported operating point** for this
implementation in this environment; the evidence is a **scalability limit**, reported as such. Figures
use **N = 1** (a single 100k warm approaches/exceeds a two-minute budget and the combined 3-op run
exceeds one interactive command window). This is not a hidden or retried pass.

The `result.json`/`result.txt` next to `run.mjs` hold the fully-completed **5k and 50k** runs (N = 3).
The 100k figures are transcribed from the per-sample console logs of isolated single-sample runs and are
reproduced by `SP5W08_SIZES=100000 SP5W08_SAMPLES=1 node docs/v2/p05/evidence/w08-sync-perf/run.mjs`
(cold completes; warm completes once then may stall on repeat).

---

## 4. Findings (characterization, not remediation)

These are **observations** about the current implementation, surfaced honestly by the measurements.
None are fixed under W08 (W08 characterizes; it does not redesign). Recommended follow-ups are for the
TL to schedule, not changes made here.

1. **Delta cost is O(N), not O(changes).** `applyDelta` materializes the *entire* active revision into a
   `Map` (`streamOrdered`), applies the ops, then re-stages and re-publishes **every** record under a new
   revision. So a 1% change set on 50k costs roughly a full warm install (≈56 s delta vs ≈49 s warm at
   50k; both dwarf the ≈0.7 s delta at 5k). This is a **correct-but-linear** design that preserves
   invariant #1 (single atomic publish) and #3 (delete tombstones) at the cost of write amplification.
   *Follow-up candidate:* an incremental staging path that copies unchanged rows (or reuses the prior
   revision in place) with a bounded publish, keeping the same atomic-visibility guarantee.

2. **No old-revision GC → storage grows per full install.** Every `install`/`applyDelta` leaves the
   prior published revision on disk. A long-lived client that re-syncs repeatedly accumulates
   revisions until a GC/compaction step removes superseded ones. At 50k this accumulation is enough to
   exhaust a renderer's storage/memory across a handful of revisions (the source of the earlier
   multi-sample crash). *Follow-up candidate:* delete a superseded revision's `records` rows inside the
   publish transaction once no live reader is pinned to it (interacts with revision consistency).

3. **Warm > cold at large N.** At 50k, warm median (≈49 s) exceeds cold (≈34 s). A full re-install must both
   read back and delete/overwrite the prior revision's staged/published rows in addition to writing the
   new revision, whereas cold writes into an empty store. Expected given (2); another argument for
   bounded-publish + GC.

4. **100k durability is heavy / non-deterministic.** See §3.2 for the 100k limit.

---

## 5. Proposed thresholds (for TL ratification — NOT asserted as PASS here)

No ratified performance budget exists for P05 sync durability, so the following are **proposals** for the
TL to accept, adjust, or reject at the gate. They are expressed against the observed medians and leave
headroom for CI variance; the "current" column shows where the implementation stands today.

| Scenario | Proposed budget (median, D12 ack) | Current measured | Within proposed? |
|---|---|---|---|
| 5k cold install | ≤ 1 500 ms | 673 ms | yes |
| 5k warm install | ≤ 1 500 ms | 767 ms | yes |
| 5k delta (1%+10) | ≤ 1 000 ms | 694 ms | yes |
| 50k cold install | ≤ 45 000 ms | 33 713 ms | yes |
| 50k warm install | ≤ 75 000 ms | 49 328 ms | yes |
| 50k delta (1%+10) | ≤ 90 000 ms | 55 547 ms | yes |

**Proposed 100k stance.** Given findings §4.1–§4.3, a 100k *durability* budget is **not recommended
for ratification** as a hard gate until the O(N)-delta / no-GC items are addressed; the measurements
should be treated as a scalability datapoint (see §3.2), not a pass/fail line. The TL may instead
choose to gate 100k correctness only (already covered by W08.1–W08.4) and defer 100k *performance* to a
follow-up workstream.

> **These numbers are measurements, not a verdict.** Promoting any row to a PASS/FAIL gate is the TL's
> decision at `V2-P05 — SYNCHRONIZATION_ACCEPTANCE`.

---

## 6. Reproduce

```sh
# 5k + 50k, 3 samples each (≈ 15 min wall-clock; 50k delta ≈ 65 s/sample)
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
  SP5W08_SIZES=5000,50000 SP5W08_SAMPLES=3 \
  node docs/v2/p05/evidence/w08-sync-perf/run.mjs

# 100k, 1 sample (single op per fresh context; long)
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
  SP5W08_SIZES=100000 SP5W08_SAMPLES=1 \
  node docs/v2/p05/evidence/w08-sync-perf/run.mjs
```

Outputs are written next to `run.mjs` as `result.json` and `result.txt`.
