# P03 Search Runtime (P03-S2 Step 6)

Pluggable, gate-respecting, revision-pinned, cancellable search for `@smilodon/data-hub`.
Framework-free; imports no Core internals; every storage read is gate-enforced.

## Layers

```
SearchEngineAdapter (SPI)      kind + capabilities + build(ctx) -> SearchIndex
  ├─ indexeddb-range           KEY-prefix range scan via ScopedHub.readPage (delivered path)
  └─ worker-scan               explicit full scan over LABELS; inline or in the module worker
SearchIndex                    identity + capabilities + query(opts) + dispose()
IndexRegistry                  lazy, single-flight, LRU, cancellable, generation-isolated
createHubSearch(hub)           wires the registry's reader to hub.readPage(ref, rev, …)
```

## Search Engine SPI (`src/search/spi.ts`)

- `IndexIdentity` = `{ ref, revision, policyId }` — structural; different revision or policy = a
  different index. `policyId` is the versioned D9 policy id (e.g. `fa@1`); `isIndexStale` refuses
  to build under a mismatched policy.
- `SearchCapabilities` = `{ kind, prefix, substring, worker, searchField, maxPageSize, memoryTier }`.
  `searchField: 'key' | 'label'` makes the key-vs-label distinction explicit so callers pick an
  engine by capability, not guesswork.
- `SearchIndex.query({ query, limit, afterKey?, match? })` → `{ rows: [{optionKey, score}], nextCursor, cancelled, scanned }`.
- `SearchEngineAdapter.build(ctx)` must honor `ctx.signal` (abort → `AbortError`, discard partial index).

## Built-in engines

| engine            | searchField | prefix | substring | worker | cost        |
|-------------------|-------------|--------|-----------|--------|-------------|
| `indexeddb-range` | key         | ✓      | –         | –      | O(page)     |
| `worker-scan`     | label       | ✓      | ✓         | opt-in | O(N) scan   |

- **indexeddb-range** is the same primitive the reference binding uses (normalized KEY prefix +
  cursor pagination), promoted behind the SPI. Reads only `limit`(+1) rows per page; never enumerates.
- **worker-scan** materializes the revision's normalized labels once (via the gate-enforced reader),
  then scans with cursor paging. Runs inline, or in the built module worker (`dist/worker.mjs`,
  `scanQuery` request type) via `createModuleScanWorkerFactory(url)`. The SAME pure `runScanQuery`
  runs on both sides — no `eval`/`Function` (CSP-safe).

## IndexRegistry (`src/search/registry.ts`)

- **Lazy** — built on first query for an identity.
- **Single-flight** — concurrent queries for one identity share one build.
- **Cancellable + generation-isolated** — each query captures a monotonic generation; a newer query
  (or an `AbortSignal`) supersedes an in-flight one, which resolves `{ cancelled: true }` with no rows.
- **LRU eviction** — `maxIndexes` bound disposes least-recently-used indexes.
- **Gate-correct** — `createHubSearch(hub)` obtains the reader from `hub.readPage`, so a
  locked/revoked/cross-scope request rejects before storage (gated exactly like the binding).

## Shared Search Engine Conformance Suite (`tests/conformance/engine-conformance.ts`)

One reusable battery run against EVERY engine: capabilities consistency, aborted-build rejection,
empty-query key order, searchField-correct prefix, gap-free/duplicate-free paging, per-page limit,
numeric scores, substring (label engines), and disposed-index non-throw. `tests/search-conformance.spec.ts`
runs it for `indexeddb-range`, `worker-scan` (inline) and `worker-scan` (worker round-trip) — 30 tests.

## Explicitly out of scope (this step)

- Optional MiniSearch/FlexSearch adapters: the SPI is ready (register via `IndexRegistry.register`),
  but no third-party engine is bundled. A future adapter passes the same conformance suite.
- No framework bindings before this runtime passes (per the Technical Lead's authorized order).
