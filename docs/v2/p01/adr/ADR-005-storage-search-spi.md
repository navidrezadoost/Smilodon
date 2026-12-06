# ADR-005 — Storage, Search & Normalization SPI

**Status:** ACCEPTED-WITH-CHANGES (P01, ratified `V2-GATE-002`) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 5
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTED_WITH_CHANGES` · **Baseline:** Core 1.24.1 @ `9c43739`

## Context

Data Hub persists records (IndexedDB), maintains a search index (worker), and streams
windows (ADR-002). Three cross-cutting concerns need a stable SPI:

1. **Storage** — a stable, versioned IndexedDB schema with **atomic publication** and
   primary-key (PK) resolution that does **not** depend on the search index.
2. **Search engines** — optional `minisearch`/`flexsearch` adapters behind a capability
   contract, degrading explicitly (never silently) when an engine/capability is absent.
3. **Normalization** — a deterministic, environment-free canonicalization applied identically
   at index and query time so Persian (fa), Arabic (ar) and English (en) match consistently.

The Data Hub worker must be **CSP-safe module-worker** code with **no `eval`/`new Function`**
(the P00 finding that Core's `worker-manager.ts` violates this — Data Hub must not copy it).

## Decision

### D1 — Stable storage schema + atomic publication

- A versioned schema (integer). `open(n)` **rejects downgrade** (`StorageVersionError`) over a
  newer existing schema.
- `publish(revision, records)` builds a **new immutable revision** and swaps it in as a unit —
  **all-or-nothing**; a partial failure never exposes a half-written revision.
- Every committed revision stays readable (no mutation of prior maps); readers pin a revision.
- Resolution paths are **independent**:
  - **PK resolution** `getByPrimaryKey(revision, key)` reads the record object store directly —
    never consults the search index (so PK lookups work even if the index is absent/stale).
  - **Search** is a separate service (D2) over normalized text.
- Index snapshots are built **in the worker** and committed to IDB; the main thread never
  builds the index (ties to ADR-010 F6).

### D2 — Search engine SPI with capability declaration

```ts
type SearchCapability = 'exact' | 'prefix' | 'fulltext' | 'fuzzy';
interface EngineCapabilities { engine: string; supported: Set<SearchCapability>; normalizes: boolean }
interface SearchEngine { capabilities; search(query): Promise<SearchHit[]>; dispose(): Promise<void> }
```

- A `SearchRequirement` declares `need` + `onMissing: 'throw' | 'degrade'`.
- `assertEngine` returns `{ ok, missing, degraded }`; when a capability is missing:
  - `'throw'` → `IncompatibleEngineError`;
  - `'degrade'` → returns the **missing set explicitly** so the caller MUST surface it.
- **No-silent-fallback invariant:** there is no code path that returns success while a required
  capability is silently dropped. A degraded result is always accompanied by the missing caps.
- Engine absence (neither minisearch nor flexsearch installed) → the built-in
  `LinearExactPrefixEngine` (exact+prefix only) is used, and this **is declared** as a
  degradation (its `capabilities.supported` is only `exact`/`prefix`).

### D3 — Normalization (fa / ar / en), environment-free

Pure function `normalizeSearch` applied identically at index and query:
- **strip** Arabic diacritics (harakat), tatweel, zero-width marks (ZWNJ/ZWJ/BOM);
- **fold** script letter variants to a single canonical: alef variants→`ا`, yeh variants/
  alef-maksura→`ي`, kaf variants (`ك`U+0643 / `ک`U+06A9)→**policy-defined canonical kaf**,
  teh-marbuta→`ه`, waw/yeh-with-hamza;
- **NFC**, collapse whitespace, trim, optional lowercase.
- No `Intl`/ICU dependence (deterministic across runtimes; matches the WebKit-ICU fragility
  observed in P00 by avoiding the dependency entirely).
- Exact = whole-string or whole-token; Prefix = token `startsWith` after normalization.

> **Ratified amendment (D9, Lead `V2-GATE-002`).** Normalization is **versioned and
> configurable** (named policies such as `fa-v1`, `ar-v1`, `en-v1`; the policy id is recorded on
> stored index snapshots). The default **`fa` preset canonicalizes kaf to `ک` (U+06A9)**, folding
> **both** Arabic `ك` (U+0643) and Persian `ک` (U+06A9) to that canonical form. **Golden tests MUST
> cover both source representations** (U+0643 and U+06A9). This supersedes the earlier "spike picks
> Arabic `ك`" provisional note.

### D4 — Single-flight build/dispose

Index build and disposal are wrapped in a **single-flight** primitive: concurrent requests
share one in-flight promise; the flight clears on completion so subsequent work proceeds.
Prevents thundering-herd rebuilds during rapid query changes.

## Verification — spike (`docs/v2/p01/spikes/ws5-storage/`)

- **Normalization vectors** (19 tests): letter folding, diacritic/ZW stripping, **Persian query
  vs Arabic-indexed** matching (kaf/yeh/alef variants), English case/whitespace/prefix,
  **idempotence** and determinism.
- **Capability** (no-silent-fallback): satisfied, `throw`, and `degrade` (explicit missing set).
- **Storage**: atomic publish (all-or-nothing), unpublished not visible, old revisions remain
  readable, schema-downgrade rejection, **PK resolution independent of search index**.
- **Engine**: exact-above-prefix ranking cross-script; declares only supported caps; rejects
  search after dispose.
- **Single-flight**: 3 concurrent → 1 factory call; new run after completion.
- All compile under `tsc --strict` (exit 0); 32/32 tests pass.

## Failure cases

| # | Failure | Required behavior |
|---|---|---|
| F1 | Schema downgrade | `StorageVersionError`; refuse to open |
| F2 | Interrupted publish | no partial revision visible (atomic swap) |
| F3 | Required capability missing, `throw` | `IncompatibleEngineError` |
| F4 | Required capability missing, `degrade` | return explicit `missing` set; caller must surface |
| F5 | Engine package absent | declared degradation to exact/prefix; never silent semantics change |
| F6 | Search after dispose | reject; do not use a torn-down index |
| F7 | Rapid query churn | single-flight coalesces builds |

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| PK lookup via the search index | Couples availability; PK must work with no/stale index |
| Mutable in-place revision updates | Breaks atomic publication + revision pinning (ADR-002) |
| Silent capability fallback | Violates no-silent-fallback (WS5 DoD); hides behavior change |
| ICU/`Intl.Collator` for normalization | Environment-dependent (P00 WebKit ICU fragility); not deterministic across runtimes |
| `eval`/`new Function` in search adapter | CSP-unsafe (P00 `worker-manager.ts` anti-pattern) |
| Hard dependency on one search engine | Install weight; conflicts with optional-engine principle (ADR-001 D6) |

## Open questions (resolved at gate)

- **Q1 (kaf canonical):** **RESOLVED (D9, amended).** `fa` preset → `ک` (U+06A9), versioned and
  configurable; both source representations tested.
- **Q2 (fuzzy default):** **RESOLVED (D10).** Opt-in — fuzzy alters ranking/semantics; default off.

## P01 status

**Design + spike complete.** Normalization (fa/ar/en) 19 vectors, capability/no-silent-fallback,
atomic storage, PK independence, engine ranking, single-flight — all pass (32/32), strict TS
clean. Real IndexedDB/worker implementation deferred to P02+ (this is contract-level). No
production code changed.
