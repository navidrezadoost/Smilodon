W1-R11C — responsibility budget & debt register (post W1-R11B, 452a280)
=====================================================================
Component: enhanced-select.ts = 5,845 lines; 217 methods; 80 fields.
Extracted owners: 14 modules, 3,620 lines.

RESIDUAL inline responsibility clusters (largest first, by field/method mass):
  1. selected-label tooltip    10 fields + ~11 methods  — COHERENT, extractable (candidate)
  2. keyboard/active/range     _rangeAnchorKey, _keyboardActiveChangeGeneration,
                               _setActive/_moveActive/... — partially owned by engine+executor
  3. pointer interaction       _multiScrollDrag, _suppressBlurClose, _suppressNextOpenClick,
                               _isPointerOnInputScrollbar, document pointerdown — COHERENT (candidate)
  4. busy presentation          4 fields + ~5 methods — COHERENT, extractable (candidate)
  5. open-time snapshots        3 fields (selection/config/scroll at open) — small, cohesive
  6. render/virtualization view _renderPlan,_virtualizationScope — largely owned by
                               RenderScheduler/GuardedVirtualization; kept as read mirrors
  7. data/registry             _itemRegistry,_itemAdapter,_pageCache,_registryItemsRef —
                               consumed by engine/acknowledged-controller; thin facade remains
  8. public API surface        26 methods (setItems/updateConfig/validate/...) — should remain

SPURIOUS-BOUNDARY CHECK (do NOT extract):
  - _suppressBlurClose (4 sites) / _suppressNextOpenClick (8 sites): each guards a
    distinct flow in 2-3 handlers. Wrapping two booleans in a coordinator adds
    indirection without reducing complexity => NOT a justified boundary.
  - _rangeAnchorKey: single SelectKey read/written in 2 keyboard helpers; extraction
    would relocate one field => NOT justified.

JUSTIFIED-BOUNDARY VERDICT: no additional consolidation is justified *within this
increment* without a substantive extraction (tooltip cluster / pointer cluster /
busy cluster), each of which is W1-R12-scale work. Per directive, R11C is a
DOCUMENTED NO-OP on source: inventory + budget + debt register only.

FAÇADE FEASIBILITY (~900-line target):
  Current 5,845 lines. To reach ~900 lines the component would shed ~4,900 lines.
  Already extracted: 3,620 lines across 14 modules. Remaining extractable clusters
  (tooltip 10f/11m, pointer, busy, open-snapshots, render-mirror, data-mirror)
  plausibly total well under 2,000 lines of true logic; the remainder is the public
  API (26), lifecycle wiring, engine-effect runners, config merge, and glue.
  => A single ~900-line façade is NOT feasible as one increment. Realistic path is
     staged extraction of clusters 1,3,4,5 (each a dedicated W1-R12+ increment),
     after which the façade plausibly reaches ~1,500-2,500 lines. ~900 remains a
     multi-phase target, not a single-step outcome.
