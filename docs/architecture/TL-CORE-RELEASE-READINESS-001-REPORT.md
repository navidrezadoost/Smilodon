# TL-SMILODON-CORE-RELEASE-READINESS-001 — Core Release-Readiness Report

**Report ID:** `TL-SMILODON-CORE-RELEASE-READINESS-001 — REPORT`
**Directive:** TL-SMILODON-CORE-RELEASE-READINESS-001 (Technical Lead, APPROVED FOR IMPLEMENTATION; publication NOT granted)
**Repository:** `navidrezadoost/Smilodon`
**Branch:** `release/core-2.0.0-readiness-001`
**Release policy:** No npm publication authorized or performed. No published artifact was modified.
**Date:** 2026-12-20

> This report prepares a release **candidate** (`@smilodon/core@2.0.0`). It is a
> readiness assessment plus the minimal, reviewed changes required to make the
> candidate coherent. READY does not authorize publication.

---

## 1. Baseline and final commit SHAs

| Item | SHA / ref |
| --- | --- |
| `main` baseline (branch point) | `83073bb42b7ccc62c969ffcc26e7878201926648` |
| Branch | `release/core-2.0.0-readiness-001` (off `83073bb`) |
| Candidate implementation commit | `b003a38a8585f6f7bc627864bd83a6e74b73f99b` (`release(core): prepare 2.0.0 release candidate …`; full workstream diff). This report's SHA row is updated by a docs-only follow-up commit on the same branch (a commit cannot contain its own hash). |
| Base `origin/main` at report time | `83073bb42b7ccc62c969ffcc26e7878201926648` |

The Workstream A contract comparison was made against the **published**
`@smilodon/core@1.25.4` npm tarball (unpacked for analysis), not a workspace
build.

---

## 2. Workstream A — WorkerManager contract & SemVer

### 2.1 Contract diff: published `@smilodon/core@1.25.4` → candidate `2.0.0`

| Surface | 1.25.4 (published) | Candidate 2.0.0 | Classification |
| --- | --- | --- | --- |
| `WorkerManager` constructor | `new WorkerManager()` | unchanged | compatible |
| `search(query, options?)` return | `Promise<{item, index}[]>` | `Promise<SearchResult<T>[]>` where `SearchResult<T> = { item; index; score? }` | **compatible superset** (new optional field + exported type; existing accessors keep working) |
| `transform / filter / sort` | run through serialized `payload` callback strings evaluated in the worker | run on the **main thread** with real function references (`execute()` rejects serialized callbacks for non-static ops) | **breaking** for callers of the low-level `execute('transform'|'filter'|'sort', serializedPayload)` API |
| `execute(type, payload)` | evaluated serialized callbacks | rejects non-static ops with `/CSP-safe contract .* serialised callbacks are not evaluated/`; static ops (`search`) run in a static Module Worker (`dist/worker-entry.js`) | **breaking** (deliberate; dynamic evaluation is removed) |
| Worker creation | inline Blob worker + `new Function` / `eval` | static Module Worker via `new Worker(new URL('./worker-entry.js', import.meta.url), { type: 'module' })` with main-thread fallback | implementation detail; no signature change |
| Public methods / getters | `search`, `transform`, `filter`, `sort`, `destroy`, `hasWorkerSupport`, `canUseSharedArrayBuffer` | unchanged names/signatures | compatible |
| Private members | — | changed | not part of the contract |

`dist/worker-entry.js` was **not present** in the published 1.25.4 tarball; it is
newly shipped in the candidate tarball and exposed through `exports["./worker-entry.js"]`
(in addition to being resolved by `import.meta.url`).

### 2.2 SemVer classification

- The retained public API names and signatures are unchanged, and `search()`
  is a structurally compatible superset.
- However, the low-level `execute()` contract intentionally **stops evaluating
  serialized callbacks** and rejects them. Any consumer that relied on
  `execute('transform' | 'filter' | 'sort', serializedPayload)` to inject
  string callbacks gets a rejection instead of a result — a breaking behaviour
  change on retained public behavior.
- **Classification: MAJOR.** Candidate version: **`@smilodon/core@2.0.0`**.

### 2.3 Unsupported serialized callbacks and migration

Serialized callbacks are **permanently unsupported** (restoring dynamic
evaluation would re-introduce CSP `unsafe-eval` requirements and is explicitly
out of scope).

Before (1.x):

```ts
const mgr = new WorkerManager();
const rows = await mgr.execute('transform', { items, callback: 'x => x * 2' }); // evaluated string
```

After (2.x):

```ts
// 1) Use the typed helpers — real functions run on the main thread:
const doubled = await mgr.transform(items, (x) => x * 2);
const hits = mgr.filter(items, (x) => x > 10);

// 2) Or run typed work yourself — `execute` no longer accepts string callbacks:
//    await mgr.execute('transform', { callback: '...' }); // rejects in 2.x
```

`search()` remains the only statically-written worker operation and continues
to return `{ item, index, score? }[]`.

### 2.4 Core peer ranges across all packages

| Package | 1.25.4 peer range | Candidate peer range | Notes |
| --- | --- | --- | --- |
| `@smilodon/react` | `@smilodon/core ^1.24.0` | `^2.0.0` | updated |
| `@smilodon/react-native` | `@smilodon/core ^1.10.0` | `^2.0.0` | updated; embeds rebuilt 2.0.0 core bundle |
| `@smilodon/vue` | `@smilodon/core ^1.23.0` | `^2.0.0` | updated |
| `@smilodon/svelte` | `@smilodon/core ^1.23.0` | `^2.0.0` | updated |
| `@smilodon/solid` | `@smilodon/core ^1.23.0` | `^2.0.0` | updated |
| `@smilodon/vanilla` | `@smilodon/core ^1.23.0` | `^2.0.0` | updated |
| `@smilodon/angular` | `@smilodon/core ^1.13.0` | `^2.0.0` | updated (not in published-workspaces gate, kept coherent) |
| `data-hub*` | no `@smilodon/core` runtime dependency | unchanged | structural sparse contract only |

Adapters only consume Core's stable exported types/runtime (not `WorkerManager`
directly), so a `^2.0.0` peer is coherent and `scripts/validate-core-peers.mjs`
passes (`Validated 7 package names ... 6 adapter peer ranges satisfied
@smilodon/core 2.0.0`; 14/14 tests).

**Proposed adapter versions (not bumped here; proposal):** coordinated
compatibility patch bumps (`react 1.16.2`, `vue/solid/vanilla/angular 1.13.2`,
`svelte 2.3.2`, `react-native 1.10.2`) would be needed to publish against Core
2.0.0's peer range; their source is unchanged apart from the peer range
declaration.

---

## 3. Workstream B — CSP feature detection (implemented + verified)

### 3.1 What changed

`packages/core/src/utils/security.ts`:

- `hasInlineScripts()` and `hasEval()` now **derive** their answer from declared
  CSP directives (meta tags) without evaluating anything; they are conservative
  (`false` when no policy is declared). No `new Function` / `eval` is called on
  the default path.
- New `canCreateWorkers()` policy pre-check (uses `worker-src` with `child-src`
  fallback; `false` when no `Worker` global; definitive only for `'none'`).
- Detectors are separated into distinct questions: inline-script authorization
  (`hasInlineScripts` / `detectEnvironment().canUseInlineScripts`),
  dynamic-eval authorization (`hasEval` / `canUseEval`), Worker creation
  permission (`canCreateWorkers`), worker availability
  (`detectEnvironment().hasWorkers`), and runtime success (actual Worker
  response).
- Active probing is **opt-in only** (`probeEval()`, `probeInlineScripts()`),
  documented to emit violations when invoked.
- CSP is inferred only from meta-tag policies; the detectors never claim full
  CSP awareness from meta tags alone.
- `CSPFeatures` and `detectEnvironment()` return shapes are unchanged.

`packages/core/src/utils/worker-manager.ts`:

- `handleError()` distinguishes a worker that **never became operational**
  (blocked load, e.g. WebKit reporting `worker-src 'none'` asynchronously) from
  a crash of a live worker; the former falls back to main-thread execution and
  demotes the dead worker so `hasWorkerSupport` reflects reality.

### 3.2 Evidence

- Unit: `packages/core/tests/csp-feature-detection.spec.ts` (8 tests) — passing;
  `csp.spec.ts` (30), `w1-p1-6-t1-security-utilities.spec.ts` (26),
  `worker-manager-csp.spec.ts` (5), `stress.spec.ts` (15) — all passing.
  Full Core unit suite: **1718 passed, 1 skipped (123 files)**.
- Strict-CSP E2E (`tests/e2e/worker-csp`, CSP without `unsafe-eval`):
  **8/8 Chromium and 8/8 WebKit**, including:
  - `detectEnvironment()` emits **no `securitypolicyviolation` events**
    (`SecurityPolicyViolationEvent` listener observes zero violations);
  - conservative defaults under `worker-src 'none'` with no active probing.

---

## 4. Workstream C — External consumer, IndexedDB + sparse (Chromium + WebKit)

Harness: `scripts/rc-external-consumer-indexeddb.mjs`. It packs the built
candidate tarballs (`@smilodon/core@2.0.0`, `@smilodon/data-hub@1.0.1`), installs
them with `--install-links` into a fresh project **outside the monorepo**, and
bundles an external consumer (Data Hub + IndexedDB + Sparse Provider + Core
`SparseViewportController`) served under a strict meta CSP.

Scenario (per engine): base snapshot of 12 000 records; 6 tombstone-heavy delta
batches (4 000 deletes + upserts) ⇒ active revision 7 with 8 004 records; sparse
seeks to top/middle/end; selection by key (`r000042`); publish a new revision
(8) and verify the old snapshot is **rejected as stale** and a fresh query sees
revision 8; reload the page and reopen the persisted store (no reinstall),
verify revision continuity and selection identity; record latency, long tasks,
CSP violation events and console/page errors.

| Metric | Chromium | WebKit |
| --- | --- | --- |
| Classification | **PASS** | **PASS** |
| Base → final revision | 1 → 8 (8004 → 8005 records) | 1 → 8 (8004 → 8005 records) |
| Window sizes (top / deep / end) | 18 / 18 / 5 rows | 18 / 18 / 5 rows |
| Stale snapshot rejected | yes | yes |
| Reopen revision = active revision | 8 = 8 | 8 = 8 |
| Selection retained after reopen/window | yes | yes |
| CSP violation events | 0 | 0 |
| Page errors / console errors | 0 / 0 | 0 / 0 |
| Long tasks observed | 1 (140 ms) | 0 |
| Latency samples (ms, install → reopen) | installBase 1726; applyDelta 58–132; seekTop 161; seekDeep 6; reopenSeekDeep 167; reopenSeekFar 2 | installBase 448; applyDelta 44–178; seekTop 788; seekDeep 9; reopenSeekDeep 743; reopenSeekFar 3 |

Artifacts: `docs/architecture/baseline/tl-core-rc-001/workstream-c-external-consumer-indexeddb.json`
and `candidate-tarballs.sha256`.

**Environment notes / classification:** Chromium ran the system Chrome binary
(`/usr/bin/google-chrome-stable`) via `executablePath`; Playwright's managed
Chromium download is unavailable in this environment (403). WebKit ran from the
locally cached Playwright WebKit build with system-library shims; the launch
clears proxy env vars for loopback traffic. No failure was classified as a
product failure — both engines passed the scenario.

---

## 5. Workstream D — Release candidate preparation and verification

### 5.1 Version & peer coherence

- `packages/core/package.json`: `version` → **`2.0.0`**; `exports` adds
  `./worker-entry.js` → `./dist/worker-entry.js` (the static Module Worker
  asset).
- Adapter `@smilodon/core` peer ranges → `^2.0.0` (see §2.4).
- `scripts/validate-core-peers.mjs`: PASS (7 names, 6 adapters satisfied);
  its 14 tests pass.

### 5.2 Builds

- Core build (`npm --workspace @smilodon/core run build`) exit 0; `dist` includes
  `worker-entry.js` (3 400 bytes).
- Affected adapters rebuilt: React, Vue, Solid, Svelte, Vanilla, Angular,
  React Native (exit 0 each). React Native regenerated
  `src/generated/coreBundle.ts` from the rebuilt 2.0.0 core UMD bundle.

### 5.3 Packed tarball inspection

Packed `smilodon-core-2.0.0.tgz`:

- `package.json` version `2.0.0`; `files: ["dist", "README.md"]`.
- Contains `dist/worker-entry.js` (+ map) and `dist/types/.../worker-entry.d.ts`.
- `exports` includes `.`, `./native-types`, `./data-provider`, `./sparse`,
  `./worker-entry.js`, `./package.json`. All subpaths resolve to real files in
  an isolated installed consumer (`import.meta.resolve` verified).
- Default (non opt-in) code paths contain no `new Function` / `eval`;
  `worker-entry.js` contains no evaluation (only a documentation comment).
- SHA-256: `646bf6aba4c6ddffb0c9223de0b605ca7e361894be8817ef491786bd2bc4d82d`
  (`smilodon-core-2.0.0.tgz`), `6a969fc171006139a64b8e4ef7bcc373948d72df5e80d89c5aea9815ddd3c7f2`
  (`smilodon-data-hub-1.0.1.tgz`).

### 5.4 Focused test evidence

- Unit discovery: **96 passed**.
- Core CSP/worker/security/stress focused: **84 passed**.
- Core full unit suite: **1718 passed, 1 skipped**.
- Data Hub unit: **696 passed, 15 skipped** (4 files skipped).
- Worker-CSP strict-CSP E2E: **8/8 Chromium, 8/8 WebKit**.
- External consumer IndexedDB + sparse: **PASS Chromium, PASS WebKit** (§4).

### 5.5 Release notes / migration

- `CHANGELOG.md` — `[Unreleased]` entry describing the 2.0.0 MAJOR change
  (static worker + CSP-safe detection + no serialized callback evaluation) and
  the serialized-callback migration.
- Migration example: §2.3 (replace serialized `execute('transform'|'filter'|'sort',
  …)` callbacks with the typed `transform`/`filter`/`sort` helpers or
  main-thread functions; `search()` unchanged).

---

## 6. Remaining blockers / limitations

- **H.2G.16 certification gate — resolved by bounded, ratified manifest append.**
  Hosted run `50626227469`, job `Baseline test identity and outcome comparison
  (Node 20)` (`156214658961`), initially reported `status: FAIL`,
  `differenceCount: 9`, `commandFailureCount: 0`,
  `acceptedCandidateChangeCount: 1183` = `expectedCandidateChangeCount: 1183`
  (manifest digest `1850184a…` valid). All 9 differences were
  `{ baseline: "missing", candidate: "passed" }`: the 8 new assertions in
  `packages/core/tests/csp-feature-detection.spec.ts` and 1 new assertion in
  `packages/core/tests/worker-manager-csp.spec.ts` from commit `b003a38`
  (workstream B). No existing identity was removed, renamed, skipped, or changed
  outcome. As with the previous directive (`TL-SMILODON-PRODUCT-HARDENING-001` /
  `3de589a`), the exact 9 identities were ratified and appended under this
  directive grant in
  `docs/architecture/h2g16/H2G16-CORE-RC-001-DIFFERENCES-PROPOSAL.md` +
  `H2G16-CORE-RC-001-PROPOSED-RECORDS.json` (digest
  `970ccbf41b479c664aa37dddc4f90734d874c184c8dac01bfa2992fbb441d2d3`, count
  1141, +9 `historical-addition` records, no transitions). Replay against the
  hosted inventories now yields accepted = expected = 1192, residual 658/658,
  **differences = 0**; the three `h2g16` test suites pass (11/14/9). The
  authoritative confirmation is the hosted re-run on the updated branch.
- **Publication is not granted**; no `npm publish` was run. Publication remains
  subject to Technical Lead approval.
- Adapter **version bumps** (coordinated patch bumps) are proposed in §2.4 but
  intentionally not applied in this candidate branch; if the release is
  approved, adapter patches should be bumped alongside Core 2.0.0 because their
  peer range moves to `^2.0.0`.
- WebKit verification ran against the locally cached Playwright WebKit with
  system-library shims; Chromium used the system Chrome binary. The environment
  cannot download Playwright-managed browsers.
- The React Native Android workflow is **not** forced green (429 rate limit
  noted in directive); React Native was rebuilt locally and embeds the hardened
  core bundle, but native-device qualification remains incomplete as before.
- Only the focused test suites listed in §5.4 were run; the full cross-adapter
  contract/E2E matrix was not re-run.

---

## 7. Verdict

SMILODON CORE RELEASE CANDIDATE — READY FOR PUBLICATION APPROVAL
