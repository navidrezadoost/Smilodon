# SM-200 — Large sparse projection qualification

Native-IndexedDB, real-Chromium reproduction and acceptance for
`SM-200-SPARSE-PROJECTION-01` (Issue #200):

> `DataHubSparseProvider` threw `RangeError: Maximum call stack size exceeded` from the navigation
> projection ordering phase for sufficiently large datasets — an unbounded array spread
> (`this.orderSourceIdx.push(...sel, ...rest)`).

This harness is **Data Hub only**: no React, no Core sparse viewport controller, no ERP code. It
installs a flat, deterministic dataset into real browser IndexedDB and asks
`DataHubSparseProvider.getRows()` for the first / middle / final windows — the exact consumer
pattern from the issue.

## Run

```bash
# Prove the CANDIDATE (local build) passes 100k AND 250k with exact windows.
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$(...) \
  node qualification/sm200-published-projection/run-large-projection.mjs --mode candidate

# Prove the PUBLISHED 1.0.0 reproduces the RangeError (integrity verified against the npm archive).
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$(...) \
  node qualification/sm200-published-projection/run-large-projection.mjs --mode published
```

Each run writes JSON evidence to `evidence/`:

- `large-projection-candidate.json` — candidate stage ledger + exact windows.
- `large-projection-published.json` — published-archive reproduction (expects `RangeError`).

`--sizes 100000,250000` (default) overrides the dataset sizes. The 250k native-IDB install is
**heavy** (minutes); use a smaller `--sizes` for a quick smoke test (e.g. `--sizes 2000`).

## Result (recorded)

| Mode | Size | Engine | Outcome |
| --- | --- | --- | --- |
| published 1.0.0 | 130,000 | Chromium (native IDB) | `RangeError: Maximum call stack size exceeded` |
| published 1.0.0 | 130k / 250k (flat + grouped) | Node 24 | `RangeError` (see `evidence/published-node-fail-before.json`) |
| candidate | 100,000 | Chromium (native IDB) | PASS — exact first/mid/final windows |
| candidate | 250,000 | Chromium (native IDB) | PASS — exact first/mid/final windows |

## See also

Fast, no-IndexedDB regression coverage lives in the unit suite:

- `tests/sparse/sm200-large-projection.spec.ts` — 130k/250k structural correctness vs. an
  independent reference, selected-first, disabled, grouping, filter, windows, phased build.
- `tests/sparse/sm200-offthread-scale.spec.ts` — worker + cooperative paths at 130k.
- `tests/sparse/sm200-provider-e2e.spec.ts` — real provider first/mid/final windows, revision
  invalidation, cancellation.
