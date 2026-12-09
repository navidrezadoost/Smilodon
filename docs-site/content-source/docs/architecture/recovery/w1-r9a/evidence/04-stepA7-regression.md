# W1-R9A — Step A7: Regression Confirmation

Parent `ae4189b` → R9A. All gates re-run at the final R9A worktree state.

## Gate matrix

| Gate | Parent `ae4189b` | R9A | Verdict |
|------|------------------|-----|---------|
| Core unit | 92 files / 1327 pass / 1 skip | 93 files / 1343 pass / 1 skip | PASS (+1 file, +16 tests) |
| Data-loading | 48 pass | 48 pass | PASS |
| SSR | 10 pass | 10 pass | PASS |
| Contracts | 73 pass / 6 skip | 73 pass / 6 skip | PASS |
| Root tsc | 31 errors | 31 errors | UNCHANGED (pre-existing) |
| Core tsc | 53 errors | 53 errors | UNCHANGED (pre-existing) |
| Lint | 0 err / 6 warn | 0 err / 6 warn | UNCHANGED |
| Build | clean | clean (exit 0) | PASS |

## SSR / import-time safety

- `enhanced-select.ts` is a custom element (`extends HTMLElement`) and is already characterised by
  `packages/core/tests/w1-p1-6-t3-ssr-import-safety.spec.ts` as NOT bare-Node import safe (pre-existing
  boundary, unchanged by R9A).
- The new `connection-lifecycle.ts` has **no top-level DOM access**: it reads `document`/`window`/
  `inputContent` only through the injected `targets()` thunk, invoked at `attach()` time. Importing
  it cannot throw on the absence of a DOM.
- Scenario test `12. constructing without connecting does not acquire connection listeners` proves
  construction (no connect) neither touches the DOM nor installs listeners.

## Scope parity checks
- Component diff: **+16 / −19** lines in `enhanced-select.ts`; no other production file changed except the new module.
- No `_connectionController` references remain anywhere in `packages/core/src`.
- Extracted controllers (request orchestration, render scheduling, guarded virtualization, popup
  presentation, style mirroring, option realizers) are untouched — R9A coordinates the connection
  listeners only and does not reach into their internal resources (see `01-stepA2-ownership.md`).
- React Native generated bundle (`packages/react-native/src/generated/coreBundle.ts`) restored after
  build; not part of the diff.

## Behavioural regressions discovered (documented, NOT fixed — out of scope)
None new. No pre-existing failure changed state. The two surviving mutations (M5/M6) are proven
equivalent (see `02-stepA5-tests.md`), not latent defects.
