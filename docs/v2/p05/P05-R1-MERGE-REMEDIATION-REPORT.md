# P05-R1-MERGE-02 — Overlay Read-Path & Integrity Remediation

**Track:** P05-R1 (storage/sync scalability remediation), follow-up directive `P05-R1-MERGE-02`.
**Branch:** `v2/p00-baseline` (worktree `/tmp/smilodon-p00-verify`).
**Base commit:** `a8e9357` — *feat(p05-r1): ADR-015 O(change) overlay delta storage + flatten
compaction*.
**Remediation commits:**
- `1b18499` — *test(p05-r1): merge read-path regression matrix + amplification harness*
- `e9949be` — *fix(p05-r1): incremental resumable merge + real delta/flatten integrity + ETag-only
  revalidation*
**Status:** Remediation complete and qualified. **Not pushed / not merged / not published.**
`V2-GATE-014` is **NOT** ratified by this document.
**Package:** `@smilodon/data-hub` `0.0.0-v2-alpha.0`.

---

## 1. Summary

Review 2 (`P05-R1-MERGE-02`) **lifted the correctness hold** on the overlay-aware read path: the
reported tombstone-pagination defect did not reproduce (the implemented `readPage` used a
restart-and-double retry loop that *caused* MERGE-01/02 to pass). It replaced that hold with four
authorized remediation items, all completed here:

1. **Commit clean MERGE regressions** as a standalone checkpoint (`1b18499`). ✔
2. **Replace the restart-and-double retry with an incremental resumable k-way merge** that never
   re-reads rows already examined. The qualitative defect — **unbounded read amplification** on a
   deeply-tombstoned head (formerly ~104×; a 20k first page did not finish within a 120 s timeout) —
   is fixed: each physical row is now examined ~once, amplification is a flat **~1.98×** for a
   base+overlay, and a 100k-record first page completes in **≈5.4 s**. ✔
3. **Fix delta integrity + HTTP validator semantics.** Deltas no longer collapse to the FNV-empty
   constant `811c9dc5`; `flatten` publishes a real full-content manifest; bootstrap revalidates only
   with a transport-authoritative ETag, never a digest. ✔
4. **`countRecords` cleanup** (dead `undefined` guard removed; malformed rows now rejected). ✔

Full qualification: **390 passed | 4 skipped**, `tsc --noEmit` clean, `vite build` clean, opt-in
benchmark green at 2k/20k/50k/100k.

---

## 2. Findings addressed (from Review 2)

| ID | Finding | Severity | Resolution |
|----|---------|----------|------------|
| F-MERGE-01 | Restart-and-double retry loop ⇒ restart count is O(tombstones); read amplification ~104×; 20k first page > 120 s | **High (scalability)** | Replaced with incremental resumable k-way merge (`idb-store.ts`). |
| F-MERGE-02 | Delta revisions declare `aggregateDigest: '811c9dc5'` (FNV offset basis = digest of empty string) ⇒ every delta collides | **Medium (integrity)** | `digestDelta()` over base identity + canonical op set; delta manifests carry a real digest. |
| F-MERGE-03 | `flatten` publishes a "full base" with `chunkCount: 0, chunkDigests: [], aggregateDigest: digestChunks([])` | **Medium (integrity)** | `flatten` accumulates per-batch `chunkDigests`; manifest is a real full-content contract. |
| F-MERGE-04 | `bootstrap` sends `If-None-Match` = `integrityMetadata.aggregateDigest` (a local content/delta digest), and offers revalidation whenever *any* transport exists | **Medium (correctness/§ protocol)** | `authoritativeValidator()`: only an `etag` on a full base is a validator; delta revisions are never conditionally revalidated. |
| F-MERGE-05 | `countRecords` had a dead `v === undefined` guard and would silently miscount malformed rows | **Low (hygiene)** | Guard removed; malformed stream rows throw `StorageCorruptError`. |

---

## 3. Read-path remediation — incremental resumable merge

### 3.1 Before (restart-and-double)

`readPage` opened one forward cursor over each layer (full base, then each overlay delta), picked the
global minimum key, resolved the key newest→oldest, and advanced. When the *first* `limit` keys were
all tombstoned, the retry loop **restarted every layer from the top** with a doubled read budget.
Restart count therefore scaled with tombstone density at the head, giving ~104× read amplification and
a super-linear wall clock (20k head-tombstones did not finish in 120 s).

### 3.2 After (incremental resumable k-way merge)

`src/storage/idb-store.ts` now performs a single, never-restarting merge:

- **Per-layer forward cursors.** Each layer owns a forward `IDBKeyRange` cursor positioned *after* the
  last consumed key; cursors are never rewound within one page read.
- **Head-indexed buffers (no slicing).** Each layer buffer carries a `headIdx`; consuming advances the
  index instead of `Array.prototype.slice`, eliminating O(n²) buffer copying.
- **`ensureBuffer(i)` refills one layer at a time** with a `refill = limit + 1` window, in a short
  `readonly` transaction. Only the layer that actually runs dry is refilled.
- **Global-min selection:** the merge picks the current minimum key across all layer buffers,
  resolves it newest→oldest layer, emits one live record or drops a tombstone, then **advances every
  layer past that key** and refills the ones that ran dry.
- **Complexity:** `O(rawRowsExamined + depth · liveEmitted)`, where `rawRowsExamined ≳ live records`
  and grows only with *actual* tombstone density — each physical row is read at most once per page.
- **Resource control:** an optional `scanBudget` caps raw rows examined per call
  (`ScanBudgetExceededError` / `SCAN_BUDGET_EXCEEDED`) so a pathological caller cannot trigger an
  unbounded scan. Optional `onStats` reports `PageScanStats`
  (`rawRowsExamined`, `readOps`, `liveEmitted`, `bufferedMax`, `depth`).
- **Backward-compatible public API:** `readPage(ref, rev, { limit, afterKey?, prefix?, scanBudget?,
  onStats? }) → { records, nextCursor }`. `PageReadOptions` / `PageReadResult` / `PageScanStats` are
  exported from `src/index.ts`.

`streamOrdered` retains a defensive non-advancing-cursor guard (a cursor progress assertion) and is
documented accordingly.

### 3.3 Measured amplification (opt-in `BENCH=1` harness)

Workload per sample: a base of N records plus an overlay that tombstones ~99 % of the head; first page
of 100 from a ~99 %-tombstoned head.

| N | survivors | emitted | `rawRowsExamined` | amplification | `readOps` | `bufferedMax` | elapsed |
|-------|-----------|---------|-------------------|---------------|-----------|---------------|---------|
| 2 000 | 50 | 50 | 3 950 | **1.98×** | 40 | 0 | 89 ms |
| 20 000 | 200 | 100 | 39 798 | **1.99×** | 395 | 97 | 994 ms |
| 50 000 | 500 | 100 | 99 192 | **1.98×** | 983 | 91 | 2 673 ms |
| 100 000 | 1 000 | 100 | 198 182 | **1.98×** | 1 963 | 81 | 5 382 ms |

Interpretation:
- Amplification is **flat (~1.98× = base + overlay, each row read once)** and independent of N. The
  former growth (5.2× at 2k and effectively unbounded beyond) is gone.
- Wall clock scales ~linearly: the 100k first page finishes in **5.4 s**; the previous implementation
  could not finish 20k within 120 s.
- `bufferedMax` is bounded (~≤ limit) — head-indexed buffers keep memory flat regardless of N.

Regression effect on the MERGE matrix: `MERGE-01` 4 765 ms → **2 395 ms**; `MERGE-07` 5 626 ms →
**644 ms**.

---

## 4. Delta integrity remediation

### 4.1 Defect

A delta revision has no full-content chunk list, so the old code emitted
`chunkCount: 0, chunkDigests: [], aggregateDigest: digestChunks([])` — and `digestChunks([])` is
`fnv1a32('')` = **`811c9dc5`**, the FNV offset basis. Every delta therefore shared the same aggregate
digest, and the same digest as any empty/undefined content. `flatten` emitted the *same* vacuous
manifest for "full" bases.

### 4.2 Fix — `digestDelta()`

`src/storage/integrity.ts` adds `digestDelta(baseRevision, ops)` which FNV-hashes:
- the **base identity** (the overlay's `origin` revision), then
- the **canonical, key-sorted** set of `{deleted, key, value}` operations.

Properties (each covered by `tests/sync/delta-integrity.spec.ts`):
- **Content-distinguishing:** two different change sets — or the same ops on different bases — never
  share a digest. It is never the `811c9dc5` constant.
- **Idempotent replay:** the same change set on the same base reproduces the digest.
- **Order-independent:** canonical sort makes delivery order irrelevant.
- **Empty change set is still meaningful:** a no-op delta at base R differs from base R+1, and differs
  from the empty-string digest.

In `installer.applyDelta` the staged delta manifest now declares:
`chunkCount: 1, chunkDigests: [deltaDigest], aggregateDigest: digestChunks([deltaDigest])` — still
internally consistent with the snapshot "single logical chunk" contract, but content-distinguishing.

### 4.3 Fix — `flatten` full-content manifest

`installer.flatten` now digests each flushed batch (`digestChunk(rows)`) as it writes into the fresh
base namespace, and publishes `chunkCount: chunkDigests.length, chunkDigests, aggregateDigest:
digestChunks(chunkDigests)` — a **real full-content manifest** matching the snapshot-install contract.
The new spec recomputes the digests from the stored rows (in `pageSize` batches) and asserts exact
equality.

---

## 5. HTTP validator remediation (`bootstrap`)

### 5.1 Defect

`bootstrap` sent `If-None-Match: integrityMetadata.aggregateDigest` and considered a transport alone
sufficient to attempt revalidation. For a **full base** that digest is a hash of *our local row layout*
(not the server's byte representation); for a **delta** it is now the change-set digest. Neither is a
value the server would ever echo back as its own ETag, so a 304 based on it could wrongly confirm
identity.

### 5.2 Fix

`src/bootstrap.ts` adds `authoritativeValidator(manifest)`:
- returns `null` unless the manifest is a **full base** (`origin === undefined`) **and** carries a
  non-empty transport-assigned `etag`;
- the revalidate decision (`decideReuse(..., { hasValidator })`) and the conditional GET both key off
  this validator, and `If-None-Match` is sent **only** with that ETag;
- a **delta revision** (`origin` set) is never conditionally revalidated — there is no server entity
  for "base + local deltas" — and correctly **falls through to acquisition**;
- a base with **no** `etag` (digest only) also falls through to acquisition rather than risk a bogus
  304.

Tests (`tests/bootstrap.spec.ts`):
- 304 path sends `If-None-Match` equal to the base ETag and **not** the aggregate digest;
- a base with no ETag performs **no** transport call and acquires fresh;
- a delta revision performs **no** transport call and acquires fresh.

---

## 6. `countRecords` cleanup

The dead `if (v === undefined) …` guard (which produced an unreachable branch and could silently
miscount a malformed `streamOrdered` yield) is removed. A malformed row now throws
`StorageCorruptError`. Post-merge counts are exact (MERGE-08 = 680 exactly).

---

## 7. Files changed

| File | Change |
|------|--------|
| `src/storage/idb-store.ts` | Incremental resumable k-way merge; `PageScanStats`/`PageReadOptions`/`PageReadResult`; `scanBudget`; `countRecords` cleanup; `streamOrdered` guard. |
| `src/storage/integrity.ts` | `digestDelta()` + `DeltaIntegrityOp`. |
| `src/storage/installer.ts` | Delta manifest real digest; `flatten` real full-content manifest. |
| `src/bootstrap.ts` | `authoritativeValidator()`; ETag-only conditional GET; delta/no-etag fall-through. |
| `src/errors.ts` | `SCAN_BUDGET_EXCEEDED` code + `ScanBudgetExceededError`. |
| `src/index.ts` | Export `PageReadOptions`, `PageReadResult`, `PageScanStats`. |
| `tests/sync/merge-regression.spec.ts` (new) | MERGE-01..10 matrix + seeded differential fuzz. |
| `tests/sync/merge-probe.spec.ts` (new) | Prefix+overlay, interleaving, pathological tombstone. |
| `tests/sync/merge-amplification.spec.ts` (new) | CI scan-budget/once-per-row fixture + opt-in `BENCH=1` benchmark. |
| `tests/sync/delta-integrity.spec.ts` (new) | Delta & flatten integrity proofs. |
| `tests/bootstrap.spec.ts` | Validator semantics (ETag-only, no-etag fall-through, delta fall-through). |

Heavy workloads are **out of CI**: the 2k–100k timing/amplification benchmark is guarded by
`describe.skipIf(!BENCH)`. The CI fixture asserts each physical row is examined ≤ ~1.1× once and
exercises `scanBudget`.

---

## 8. Qualification evidence

**Full suite:** 32 files; **390 passed | 4 skipped (394)**.

```
Test Files  32 passed (32)
     Tests  390 passed | 4 skipped (394)
```

**Typecheck:** `tsc --noEmit -p tsconfig.build.json` → clean.
**Build:** `vite build` → `dist/index.mjs` 191.12 kB (gzip 45.03 kB), clean.
**Benchmark:** `BENCH=1 vitest run tests/sync/merge-amplification.spec.ts` → 6 passed (2k/20k/50k/100k,
table in §3.3).

Coverage of the authorized scope:
- **MERGE matrix / fuzz** — pass (incl. MERGE-01/02/02b/07/08).
- **Amplification** — CI fixture pass; `BENCH=1` 2k/20k/50k/100k pass, amplification flat ~1.98×.
- **Overlay / GC / delta-apply / revision-consistency / storage-integrity** — pass.
- **Delta integrity** — `tests/sync/delta-integrity.spec.ts` (6 tests) pass.
- **Flatten / crash-interrupted flatten / revision fencing** — pass (existing suites + flatten
  integrity spec).

> Note on reproduction: the verification worktree symlinks `node_modules` to a dependency cache
> providing `fake-indexeddb`, `vitest@2.1.9`, `typescript@5.6.3`. `@smilodon/data-hub` has no
> `@smilodon/core` runtime dependency, so `vite build` runs against that cache without the full
> monorepo install.

---

## 9. Invariants preserved

- **INV-DEPTH** — every read still merges only base + bounded deltas; `flatten` bounds chain depth.
- **Atomic publication** — delta overlays and flattened bases still publish in a single transaction;
  a crash mid-flatten leaves the old chain readable and the partial base `ABANDONED`.
- **Access gate** — all reads/writes remain routed through `ScopedHub`.
- **No silent-stale** — `bounded-offline` still refuses past `maxStalenessMs`; the validator change
  only makes revalidation *more* conservative (extra acquisition, never a false 304).
- **Backward compatibility** — `readPage`, `applyDelta`, `flatten`, `bootstrap` public shapes
  unchanged (only additive optional fields).

---

## 10. Explicit non-actions

- **Not pushed, not merged, not published.**
- **`V2-GATE-014` is NOT ratified** by this report; acceptance remains a separate gate decision.
- The remediation is scoped strictly to `P05-R1-MERGE-02`; no unrelated storage redesign was applied.
- Prior P05 reports and raw evidence are preserved unchanged.
