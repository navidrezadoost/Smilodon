# Documentation Archive (Historical)

These documents were moved out of the repository root so the authoritative, current docs are easy
to find. They are **historical engineering notes**, not current performance claims.

**Do not read numbers in this folder as current guarantees.** The figures (speedups, percentile
latencies, "✅" status markers, phase dates from May 2026) were produced against earlier source and
were not re-measured under TL-SMILODON-PRODUCT-HARDENING-001. Where a current measurement exists it
lives in `docs/architecture/baseline/tl-product-hardening-001/` and `docs/PERFORMANCE.md`.

| File | What it was | Why archived |
|---|---|---|
| `OPTIMIZATION-CHANGELOG.md` | Phase 1 micro-optimization log, with measured gains and reverted experiments | Root-level; superseded; unverified against current code |
| `PERFORMANCE-OPTIMIZATION-PLAN.md` | Planning note for V8/TurboFan micro-optimizations and a WebGPU non-recommendation | Root-level; planning artifact |
| `PHASE-2-PLAN.md` | Phase 1 results + Phase 2 plan | Root-level; historical planning |
| `PHASE-2-RESULTS.md` | Phase 2 implementation log | Root-level; historical results |

The current, maintained references are:

- `docs/PERFORMANCE.md` — qualified performance guidance (historical targets marked as such).
- `docs/ALGORITHMS.md` — Core algorithm complexity reference.
- `docs/architecture/DATA-HUB-COMPLEXITY-AUDIT.md` — Data Hub complexity audit.
- `docs/architecture/baseline/tl-product-hardening-001/BUNDLE-SIZES.md` — measured bundle sizes.
