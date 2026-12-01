# W1-R9B — Step A7: Regression Confirmation

Parent `3888abf` (W1-R9A) → R9B. All gates re-run at final R9B worktree state.

## Gate matrix

| Gate | Parent `3888abf` | R9B | Verdict |
|------|------------------|-----|---------|
| Core unit | 93 files / 1343 pass / 1 skip | 94 files / 1357 pass / 1 skip | PASS (+1 file, +14 tests) |
| Data-loading | 48 pass | 48 pass | PASS |
| SSR | 10 pass | 10 pass | PASS |
| Contracts | 73 pass / 6 skip | 73 pass / 6 skip | PASS |
| Root tsc | 31 errors | 31 errors | UNCHANGED |
| Core tsc | 53 errors | 53 errors | UNCHANGED |
| Lint | 0 err / 6 warn | 0 err / 6 warn | UNCHANGED |
| Build | clean | clean (exit 0) | PASS |

## Behavioural parity checks
- **Interactive handlers still fire on a normally-connected element.** The delegated option click,
  input keydown, input/input-content pointer handlers, arrow click, clear click, and shadow
  selected-label handlers are all registered through the new owner and exercised by the existing
  suites (dropdown-open-scroll, disabled-option-click, keyboard pagination, accessibility, etc.),
  all green.
- **The interaction model is unchanged** — handler bodies were moved verbatim into descriptors; only
  the *registration* is now owned by `InteractiveEventBinding`. The `findOptionElement` /
  `resolveOptionRecord` / `handleOptionEvent` closures remain component closures.
- **Corrected lifetime asymmetry (intentional behaviour change):** previously only the arrow click
  listener was removed on disconnect; now ALL interactive listeners are released on disconnect and
  re-acquired on connect. A detached element therefore no longer reacts to dispatched events and a
  re-mount re-binds a full, non-accumulating set. This is exercised by dedicated tests and is the
  intended outcome of the increment (symmetric lifetime), not a regression.

## Scope parity checks
- Component diff: **+56 / −41** lines in `enhanced-select.ts`; the only new production file is the
  module. The per-animation cancel listeners at `enhanced-select.ts:3149-3152` are a different,
  scoped mechanism (inside a scroll-animation helper) and were deliberately left untouched.
- No `_boundArrowClick`-based manual removal remains; `_interactiveEvents.unbind()` supersedes it.
- React Native generated bundle restored after build; not in the diff.

## Behavioural regressions discovered (documented, NOT fixed)
None new. Mutation testing 7/7 detected with no equivalent survivors.
