# W1-R9C — Step A7: Regression Confirmation

Parent `504ec09` (W1-R9B) → R9C. All gates re-run at final R9C worktree state.

## Gate matrix

| Gate | Parent `504ec09` | R9C | Verdict |
|------|------------------|-----|---------|
| Core unit | 94 files / 1357 pass / 1 skip | 95 files / 1368 pass / 1 skip | PASS (+1 file, +11 tests) |
| Data-loading | 48 pass | 48 pass | PASS |
| SSR | 10 pass | 10 pass | PASS |
| Contracts | 73 pass / 6 skip | 73 pass / 6 skip | PASS |
| Root tsc | 31 errors | 31 errors | UNCHANGED |
| Core tsc | 53 errors | 53 errors | UNCHANGED |
| Lint | 0 err / 6 warn | 0 err / 6 warn | UNCHANGED |
| Build | clean | clean (exit 0) | PASS |

## Behavioural parity checks
- **`updateConfig` reconciliation order preserved exactly.** The connected 14-step and disconnected
  10-step sequences are asserted step-by-step against the coordinator's own invocation log.
- **Step bodies are unchanged** — moved verbatim into `_reconcileInputState`,
  `_reconcileClearControlAria`, `_reconcileClearControlIcon`, `_reconcileInputDisplay`, or reusing
  existing `_sync*` methods. The `config`-reading logic remains in the component.
- **Non-reconciliation `updateConfig` work preserved** — data-loading validation,
  mode-switch limitation tracking, `_acknowledged.onConfigUpdated`, tooltip observer refresh and
  error emission remain in `updateConfig`, in the same positions relative to reconciliation.
- **Attribute mapping preserved** — `attributeChangedCallback` keeps the `oldValue===newValue`
  guard and delegates the branch mapping to the coordinator; branch order (combobox-then-listbox for
  `aria-label`) is asserted.

## Scope parity checks
- Component diff: **+67 / −59** lines in `enhanced-select.ts` (inline 53-line block → 1 call; new
  private `_reconcile*` methods; coordinator field; slimmed attribute callback). Only new production
  file is the module.
- No behaviour change for `_syncInputContainerMode`→`_syncMultiSelectDisplayConfig` nested call
  (pre-existing); the coordinator calls each step once, exactly as the inline code did.
- React Native generated bundle restored after build; not in the diff.

## Behavioural regressions discovered (documented, NOT fixed)
None new. Mutation testing 6/6 detected with no equivalent survivors.
