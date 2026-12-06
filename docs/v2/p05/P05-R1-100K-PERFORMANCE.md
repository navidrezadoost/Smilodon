# P05-R1 — 100k End-to-End Performance

- **Directive:** `SMILODON-V2 — P05-R1 …` (Task 4)
- **Date:** 2026-12-06
- **Harness:** `packages/data-hub/tests/sync/perf-100k.spec.ts` (`BENCH=1`)
- **Raw evidence:** `docs/v2/p05/evidence/p05-r1-perf/` (`metrics.txt`, `perf-100k-run.log`)
- **Reproduce:**
  ```bash
  cd packages/data-hub
  BENCH=1 ./node_modules/.bin/vitest run --config vitest.config.ts \
    tests/sync/perf-100k.spec.ts --testTimeout=1800000
  ```

---

## 1. What this measures — and what it does not

The prior ~5.4 s "first-page" figure was a **single-shot cold stress** measurement: one IndexedDB
query on a cold store. It is **not** a distribution and is reported here **separately**. This harness
instead measures **p50 / p95 / max** over many repetitions (a warm-up iteration precedes each
measured op) so the reported numbers are honest distributions, not best-or-worst single samples.

**Environment caveat — fake-indexeddb.** These numbers are produced against **fake-indexeddb**
(an in-JS IndexedDB emulation), not native IndexedDB. fake-indexeddb runs the entire IDB
event-loop model synchronously on the Node main thread, so **absolute** times for cursor/O(N)-scan
paths (`fullScan`, `reclaim`, `flatten`) are far slower than a real browser's native IDB. They remain
valid for **relative** comparisons and for the **cheap, bounded** read paths (firstPage, pageDeep,
pointLookup, prefixSearch), whose cost is dominated by transaction/round-trip overhead rather than raw
emulation throughput. **Real-browser** qualification (small N) is in
`docs/v2/p06/evidence/cross-browser-gc/result.txt` and measured the same safety paths in Chromium 147
and Firefox 148 with millisecond latencies.

---

## 2. Configuration

- N = 100,000 records (`r000000`…), keyed and value `{ label, n }`.
- Store: `IdbStore` over a fresh `fake-indexeddb` `IDBFactory`, schema v1.
- An overlay delta of 5,000 ops (2,500 tombstone / 2,500 edit) is applied over the base so reads
  exercise the **ADR-015 merge path** (not just a full base).
- `maxDeltasPerBase = 8` (so the auto-flatten fires within the deltaApply reps — this is intentional,
  see §4).
- Compaction + GC tail measured at `TAIL_N = 20,000` (a standalone 100k flatten/reclaim through
  fake-indexeddb takes minutes each); the 100k compaction path is still exercised inline by the
  `deltaApply` auto-flatten tail.

---

## 3. Results (N = 100,000 unless noted)

| Operation | reps | p50 (ms) | p95 (ms) | max (ms) | mean (ms) | notes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| firstPage (limit 100) | 30 | 12.4 | 14.0 | 15.2 | 12.7 | first page over overlay chain |
| pageDeep (limit 100, cursor at 75%) | 30 | 3.8 | 6.2 | 6.5 | 4.1 | deep cursor page |
| pointLookup (50 keys) | 50 | 1.3 | 1.4 | 5.1 | 1.4 | selection hydration by primary key |
| prefixSearch (limit 100, `r0001`) | 30 | 6.1 | 10.5 | 16.7 | 6.8 | prefix-filtered first page |
| fullScan (drain 97,500 live) | 2 | 108,855 | 109,168 | 109,203 | 108,855 | O(N) merge drain (fake-IDB-bound) |
| deltaApply (1,000 ops) | 10 | 14.5 | 25,652 | 46,626 | 4,675 | **heavy tail = amortized flatten** |
| flatten (TAIL_N=20k) | 3 | 0.03 | 21,850 | 24,278 | 8,093 | first sample materializes; then fast |
| reclaim (TAIL_N=20k, 4 revs / 62.5k rows) | 1 | 54,079 | — | — | 54,079 | fake-IDB-bound batched delete |

Cold install of N=100k (once, before measurements): **~16,200 ms** (fake-IDB).

---

## 4. Findings

### 4.1 Interactive read paths are well within budget

`firstPage` (p95 ≈ 14 ms), `pageDeep` (p95 ≈ 6 ms), `pointLookup50` (p95 ≈ 1.4 ms) and
`prefixSearch` (p95 ≈ 11 ms) are all comfortably interactive at 100k rows, and are **not** sensitive
to whether the active revision is a full base or a delta overlay (the merge adds only bounded
per-page work). This is the throughput that matters for list virtualization and selection hydration.

### 4.2 `deltaApply` has a heavy tail from in-line flatten (the main finding)

The `p50` of a 1k-op delta is **~15 ms** — the O(change) overlay write. But `p95 ≈ 26 s` and
`max ≈ 47 s`: every `maxDeltasPerBase` (8) deltas, `applyDelta` **flattens the entire base inline**
before publishing, so that one apply costs a full O(N) compaction. The p95/max honestly capture this
amortized cost rather than hiding it behind an average.

**Implication / options for the TL:** the cost is *correct and bounded* (it keeps INV-DEPTH), but a
~25–47 s spike on one sync apply at 100k is a UX/latency risk. Options: (a) run flatten asynchronously
after the ack instead of blocking the apply; (b) chunk the flatten further (already pageSize-bounded,
but the whole chain must still resolve); (c) widen `maxDeltasPerBase` to trade read depth for fewer
spikes. Not changed here — surfaced for decision.

### 4.3 O(N) paths (`fullScan`, `reclaim`) are fake-IDB-bound

`fullScan` (≈109 s) and `reclaim` (≈54 s for 62.5k rows / 4 revisions) look alarming but are dominated
by fake-indexeddb's synchronous cursor + per-delete emulation with `setTimeout(0)` yields between
batches (hundreds of batches). They are **not** representative of native IDB. Real-browser qualification
(`cross-browser-gc/result.txt`) shows the same paths complete in milliseconds; `r1-w01` earlier showed
native-IDB staging far faster than fake-IDB at the same sizes. The **algorithmic** property that
matters — reclamation is bounded, batched, interruptible and converges — is proven by the GC test
suite and by the browser runs, independent of these absolute fake-IDB times.

---

## 5. Reproducibility

- Full log: `docs/v2/p05/evidence/p05-r1-perf/perf-100k-run.log` (contains the per-op `[PERF100K]`
  JSON lines and the `[PERF100K SUMMARY]` table).
- Distilled metrics: `docs/v2/p05/evidence/p05-r1-perf/metrics.txt`.
- Total harness wall time: ~473 s (single `it`, 30-min test timeout).
