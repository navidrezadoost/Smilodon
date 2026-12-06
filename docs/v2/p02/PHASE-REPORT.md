# SMILODON-V2 / V2-P02 — Phase Report (Data Hub persistence)

**Phase:** P02 — `@smilodon/data-hub` persistence, transport, access gating, normalization
**Date:** 2026-12-06 · **Baseline:** Core 1.24.1 @ `9c43739` · **Gate authorizing P02:** `V2-GATE-002`
**Disposition requested:** **`V2-P02 — PERSISTENCE_ACCEPTANCE`**
**Production authorization:** this report authorizes the **Data Hub package** (private
`0.0.0-v2-alpha.0`, never published) pending the gate. No Core runtime change, no release.

> Work lives on branch `v2/p00-baseline` in worktree `/tmp/smilodon-p00`. Baseline commits:
> `393f19f` (P00), `ccd7bcd`/`f3d71c0` (P01), `ed18826` (P01 gate ratification). P02 implementation
> commits: `5c57751` (W01–W03), `4005b87` (W04–W06), `ef7b81f` (W07), `834e7cd` (W08 fixes),
> `4220f28` (D9 normalization), `46e7ac9` (D2 Core subpath), `1ec94ee` (multi-tab coverage),
> `56fb55e` (worker packaging + browser smoke). Nothing was pushed, merged, version-bumped, or
> published. The primary worktree `fix/single-select-arrow-reopen` @ `9c43739` is **unchanged**.

---

## 1. Scope, gate obligations, and what P02 delivered

P02 was authorized (`V2-GATE-002`) with **mandatory contract corrections** D1, D2, D9, D11, D12.
P02 executes work packages **W01–W08**:

| WP | Deliverable | Primary source |
|---|---|---|
| W01 | Package foundation (framework-free, `dependencies:{}`, zero `@smilodon/*`) | `src/{errors,types,config,environment,index}.ts` |
| W02 | Durable IndexedDB snapshot store, schema, downgrade/multi-tab safety | `src/storage/{schema,idb-store}.ts` |
| W03 | Atomic snapshot installation + crash recovery | `src/storage/{installer,integrity}.ts` |
| W04 | Gated sparse resolution of selected records | `src/access/scoped-hub.ts`, `resolve-selected` |
| W05 | Streaming transport, bounded queues/backpressure, CSP-safe module worker | `src/transport/*`, `src/worker/worker-entry.ts` |
| W06 | Access gate state machine (fail-closed, scope-isolated, revocation) | `src/access/access-gate.ts` |
| W07 | Manifest-first bootstrap + cache reuse (strict-online / bounded-offline) | `src/bootstrap.ts` |
| W08 | Qualification: package-local typecheck/build/test, core-subpath, real-browser smoke | `vite*.config.ts`, `docs/v2/p02/evidence/` |
| — | D9 fa/ar/en normalization (canonical kaf U+06A9, versioned, configurable) | `src/normalize.ts` |
| — | D2 additive types-only Core `./data-provider` subpath | `packages/core/src/data-provider.ts` |

## 2. Duplicate-dependency prevention (D1) and Core boundary (D2)

- **D1 — zero `@smilodon/*` runtime dependency.** `packages/data-hub/package.json` declares
  `"dependencies": {}` and `"peerDependencies": {}`. Data Hub duplicates the ~3 minimal
  identity/revision types (`Revision`, `DatasetKey`, `ScopeIdentity`, …) instead of importing Core.
  Verified on **built output**: `grep -c "@smilodon" dist/index.mjs dist/index.cjs dist/worker.mjs`
  → `0 / 0 / 0`. No package-boundary cycle exists: graph remains `adapter → core`; Data Hub imports
  neither Core nor adapters.
- **D2 — additive, types-only Core subpath.** `packages/core/src/data-provider.ts` adds
  `ViewportDataSource`/`ViewportRow`/`ViewportSnapshot`/`RowMeasurement`/`Revision` as **type
  declarations only**, exposed via `"./data-provider"` in `packages/core/package.json`. Verified:
  standalone emit is a comment-only `export {}` (no runtime values); `data-provider.d.ts` is
  emitted; `ViewportDataSource` does **not** appear in `dist/index.js`; Core unit suite unchanged:
  **1549 pass / 1 expected-fail / 1 skipped** (no regression). This is the **only** Core change in
  P02 (`data-provider.ts` + the one export line). Note: the `p00-fenwick-resize.spec.ts`
  expected-fail spec predates P02 (added in baseline `393f19f`); the `git diff 9c43739 --
  packages/core` also lists it only because the diff base `9c43739` predates that P00 commit base.

## 3. Contract corrections: D9, D11, D12 — how each is satisfied

**D9 — fa kaf canonicalization.** `src/normalize.ts` implements `policyFor('fa')` with the default
**canonical kaf `ک` U+06A9**; `normalize` folds **both** Arabic `ك` (U+0643) and Persian `ک`
(U+06A9) to U+06A9. Policies are **named and versioned** (`fa@1`, `ar@1`, `en@1`) and
**configurable** (a policy override can restore Arabic kaf). `isIndexStale` rejects a stale
policy-version index (no silent reuse). Golden tests cover **both source representations** and
their equality (§4).

**D11 — durable revision/manifest model.** `src/types.ts` defines the persisted `DatasetManifest`
carrying every required field: `datasetKey`, `scopeIdentity`, `schemaVersion`, `datasetRevision`,
`snapshotGeneration`, `integrityMetadata`, `publicationStatus` (`'staged' | 'published' |
'abandoned'`), and an **optional opaque `checkpoint?`** reserved for P05 (stored, never interpreted).
Snapshots are **never destructively migrated**: a newer stored `schemaVersion` is rejected
(downgrade protection test).

**D12 — transactional durability + crash recovery.** Implemented in `src/storage/schema.ts`
(`withTransaction` resolves **only on `tx.oncomplete`**) and `src/storage/installer.ts`:
1. write a **`staged`** manifest invisible to readers →
2. stage records under a `stagingId` →
3. build integrity metadata (record count + FNV-1a digests) onto the staged manifest →
4. **atomic publish** in one transaction with a **generation CAS**: refuse to publish if a newer
   generation already advanced the active pointer (obsolete-generation prevention) →
   copy staged → `published` rows under `(datasetKey, scope, newRevision)`, flip the manifest to
   `published`, delete staged rows →
5. **the returned promise resolves only after the publishing transaction commits** (the ack rule).
Any failure abandons the staged rows/manifest and GCs them; a partially ingested snapshot is
**never** published; the previous published revision stays active. `SnapshotInstaller.recover()`
abandons crash- or worker-termination-leftovers. Queues are bounded (`BoundedQueue`, `ByteBudget`)
with backpressure.

## 4. Test commands, results, and evidence

| Command | Result |
|---|---|
| `npm run typecheck` (data-hub) | **exit 0** |
| `npm test` (data-hub, vitest) | **6 files, 72 passed, 0 failed** (~0.6s) |
| `npm run build` (data-hub) | **OK** — `index.mjs` (50 kB), `index.cjs`, `worker.mjs`, `.d.ts`, sourcemaps |
| Core unit suite (regression) | **1549 pass / 1 expected-fail / 1 skipped** |
| Real-browser smoke (Chromium 147, Playwright) | **`idb:true, resolve:true, worker:true, errors:[]`, exit 0** |

**Per-file test matrix (72):**

| File | Tests | Coverage |
|---|---|---|
| `storage.spec.ts` | 11 | W02 open/version/downgrade/multi-tab auto-close; W03 atomic install, partial-publish refusal, out-of-order rejection, PK resolution, newer-supersedes; **D12 crash recovery** |
| `access.spec.ts` | 10 | W06 locked-by-default, unlock, replay/epoch, cross-scope isolation, fail-closed revocation, max-grant-age; **ScopedHub gates every entry point** |
| `transport.spec.ts` | 23 | W05 BoundedQueue backpressure, ByteBudget, StreamDownloader ordering/bounds/cancel, end-to-end streamed install, mid-stream failure aborts publication, HTTP chunk source, WorkerBridge correlation/error/cancel/terminate |
| `bootstrap.spec.ts` | 10 | W07 strict-online vs bounded-offline policy table, first-boot single acquire, **fresh tab reuses persisted cache with no provider/transport work**, 304 path, acquisition failure keeps last-good, bootstrap is gated |
| `resolve-selected.spec.ts` | 5 | W04 exact 50-of-10,000 resolution without enumeration, missing keys absent, pinned-older-revision read, gate-before-resolution |
| `normalize.spec.ts` | 13 | **D9** both kaf forms fold to U+06A9 + golden equality + configurable canonical; fa/ar/en presets; ZWNJ/tatweel; versioned policy + staleness; prefix/exact matching |

All tests run against `fake-indexeddb` (see §8 disclosure). Reproducible real-browser evidence lives
in `docs/v2/p02/evidence/browser-smoke/` (`index.html`, `run.mjs`, `result.txt`).

## 5. Security / persistence / sync risk posture

- **XSS / CSP:** Data Hub is data-only; it renders no HTML. The worker is a **module worker** built
  standalone; verified `dist/worker.mjs` contains **no** `eval`, `new Function`, `new Blob`, or
  `createObjectURL` and has **no imports** (fully self-contained) → CSP-safe, no `unsafe-eval`.
- **Cross-scope leak:** `ScopedHub` gates **every** entry point behind `AccessGate`; cross-scope
  reads are denied even when the gate is unlocked for a different scope (tested).
- **Auth bypass / replay:** fail-closed default (locked), epoch-based replay rejection, optional
  `maxGrantAgeMs` expiry, immediate revocation (tested).
- **Credential handling:** transport is host-injected (`HostTransport`); Data Hub never holds tokens.
- **Availability / DoS:** bounded queues + byte budget provide backpressure (tested, incl. abort).
- **Durability / corruption:** staged-vs-published separation, generation CAS, integrity digests,
  `recover()` for crashes; a mid-stream failure or torn transaction publishes nothing.
- **Silent staleness:** explicit offline policy (`strict-online` / `bounded-offline` with
  `maxStalenessMs`); stale cache is refused, never silently served.
- **Residual risks (P05/P03):** the Delta wire envelope and real-backend sync are **deferred to
  P05** (D11 split); the `checkpoint?` field is carried but opaque/untested against a real server.

## 6. Deviations, skips, and honest limitations

- **WebKit E2E `NOT_RUN`** — host lacks `libicu.so.74`/`libxml2.so.2`; the browser smoke ran on
  **Chromium 147 only** (inherited P00 release condition).
- **Chrome-156 CDP `NOT_RUN`** — only Chromium 147 / Firefox 148 are locally available (P00
  release condition, still open).
- **`fake-indexeddb` vs real IDB coverage** — unit tests use `fake-indexeddb@6.2.9`. The
  transaction/`oncomplete`/recovery semantics were **additionally exercised against a real
  browser IndexedDB** by the Chromium smoke (500-record install, `countRecords===500`, gated
  resolution, worker ping). Full real-browser durability-under-kill is not automated in P02.
- **Search-engine build benchmark** — not part of P02 scope (P01 deferral; engine is not committed).
- **D7/D8** — Core `FenwickTree.resize()` repair (D7) and the sparse rebuild threshold (D8) remain
  **deferred** (separate Core authorization; P04) per `V2-GATE-002`.
- **Build-packaging correction (W08)** — a two-entry Vite config code-split non-deterministically
  and could emit an `index.mjs` containing only a shared chunk. **Fixed** in `56fb55e`: two
  **sequential** single-entry builds (library + worker) so the public export surface is
  tree-shake-protected and the worker never perturbs the library. Public API confirmed present
  (`AccessGate`, `ScopedHub`, `IdbStore`, `WorkerBridge`, `normalize`, …).

## 7. Rejected alternatives (implementation choices)

- **Core types in a separate `@smilodon/core-contracts` package** (D2 alternative) — rejected: adds
  a package for 5 types; keeping them in Core's `./data-provider` is additive and weightless.
- **Data Hub importing Core at runtime** — rejected (D1): creates a dependency edge and a second
  copy of identity types; duplication of ~3 types is cheaper and cycle-free.
- **Persisting every in-flight write-queue op** — permitted-as-transient by D12; P02 instead makes
  **publication** transactional (ack-after-commit) and recovers staged leftovers, which is the
  correctness-critical path; full op-log sync is P08.
- **Single Vite build with two entries** — rejected after observing non-deterministic chunk
  splitting that dropped library exports (§6).
- **ICU/`Intl.Collator` normalization** — rejected (ADR-005): deterministic, versioned, lockstep
  normalization is required for stable index keys and cross-tab agreement.

## 8. Definition-of-Done checklist (each validated against evidence)

| Item | Status | Evidence |
|---|---|---|
| **D1** zero `@smilodon/*` runtime deps | ✅ | `dependencies:{}`; `grep @smilodon dist/*` = 0 |
| **D2** additive types-only Core subpath, empty emitted JS | ✅ | comment-only `export {}`, `.d.ts` emitted, absent from `dist/index.js`, 1549 pass |
| **D9** canonical kaf U+06A9, both forms, versioned, configurable, golden | ✅ | `normalize.spec.ts` (13), incl. golden equality + override |
| **D11** persisted manifest (all fields), no destructive migration | ✅ | `types.ts` manifest; downgrade-protection test |
| **D12** ack-after-commit, staged-vs-published, recovery, atomic swap, obsolete-gen prevention, safe abort | ✅ | `schema.spec` (`oncomplete`), `installer.spec` + `recover()`, generation CAS, real-browser smoke |
| W02 durable IDB store + multi-tab | ✅ | `storage.spec.ts` versionchange auto-close |
| W03 atomic install + integrity | ✅ | partial-publish refusal, PK resolution |
| W04 gated selected-resolution (O(selected)) | ✅ | 50/10,000 without enumeration |
| W05 transport/worker bounded + CSP-safe | ✅ | 23 tests; worker: no eval/Blob, no imports |
| W06 access gate fail-closed | ✅ | 10 tests, all entry points gated |
| W07 manifest-first bootstrap + reuse | ✅ | fresh-tab reuse with no provider work; policy table |
| Package-local typecheck/build/test | ✅ | all exit 0 from package cwd and repo root |
| Real-browser smoke | ✅ (Chromium 147) | `evidence/browser-smoke/result.txt` |

## 9. Proposed public surface (for P03 consumers)

- **Core** (additive): `@smilodon/core/data-provider` → `ViewportDataSource`, `ViewportRow`,
  `ViewportSnapshot`, `RowMeasurement`, `Revision` (types only).
- **Data Hub** (`@smilodon/data-hub`, private): `IdbStore`, `SnapshotInstaller`, `AccessGate`,
  `ScopedHub`, `WorkerBridge`, `StreamDownloader`, `createHttpChunkSource`, `BoundedQueue`,
  `ByteBudget`, `bootstrap`/`decideReuse`/`getCachedManifest`/`lastGoodRevision`/`manifestProbeUrl`,
  `normalize`/`policyFor`/`isPrefixMatch`/`isExactMatch`/`isIndexStale`, integrity helpers,
  `detectCapabilities`/`canPersist`, `DataHubError` taxonomy + subclasses, `DEFAULT_CONFIG`/`resolveConfig`.

## 10. Open items carried to P03 / later

- **D11 Delta wire envelope** → P05; `checkpoint?` integration against a real backend.
- **D7 Core `resize()` repair** → separate Core authorization (keep `it.fails`).
- **D8 sparse rebuild threshold tuning** → P04.
- **Sync/write-queue op-log durability** → P08.
- **Search-engine build benchmark** → when the engine dependency is committed (P02+).
- **Real-browser durability-under-kill E2E** (tab/worker crash) beyond the current smoke.
- **Release conditions (inherited, unresolved):** P00-FLAKE-01/02/03, WebKit `NOT_RUN`,
  Chrome-156 CDP `NOT_RUN` — must be closed/quarantined before any v2 **release** (not before P03).

## 11. Required gate decision & recommendation

**Requested:** `V2-P02 — PERSISTENCE_ACCEPTANCE`.

**Basis:** all mandatory corrections D1/D2/D9/D11/D12 satisfied with tests; W01–W08 DoD met;
package-local typecheck/build/test green (72 tests); Core unchanged except the additive D2
subpath (1549 pass); real-browser smoke green on Chromium 147; zero `@smilodon` runtime imports in
built output; CSP-safe standalone worker. Limitations (WebKit/Chrome-156 not run, fake-indexeddb
unit tests) are disclosed in §6 and are tracked release conditions, not P02 blockers.

**Recommendation:** accept P02 → proceed to **P03** with consumers (adapters/UI) integrating the
Data Hub via the gated `ScopedHub` and the types-only `ViewportDataSource`, keeping the Delta wire
and sync in P05 and the D7/D8 items as scheduled.

### Stop-the-line status
No production/legacy regression, no security incident. Core behavior preserved.

### Disclose
- All P02 work is local on `v2/p00-baseline` in `/tmp/smilodon-p00`; **not pushed/merged/published**.
- `@smilodon/data-hub` is `private`, version `0.0.0-v2-alpha.0`; no version bump/publish occurred.
- Browser qualification limited to Chromium 147 (WebKit/Chrome-156 `NOT_RUN`, host limitation).
- Unit tests use `fake-indexeddb`; real-browser IDB covered by the Chromium smoke.
- The only tracked root change is adding `fake-indexeddb` as a data-hub devDependency.
