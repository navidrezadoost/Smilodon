# W1-R4A Step 7 — Pure-intent mutation probes

Module: packages/core/src/components/enhanced/keyboard-intents.ts
Backup sha256: b47f3e8101bdec93acbb63d5d29744129dda7cb81734e084f58a1d4a22cd429c
Spec: packages/core/tests/w1-r4a-keyboard-intents.spec.ts (27 tests)
Baseline unmutated: 27 passed.

Each mutation applied to the module, spec rerun, then module restored to the
byte-identical backup (final sha256 re-verified == baseline).

| Probe | Deliberate change | Result |
|-------|-------------------|--------|
| M1 | key->intent mapping: ArrowDown move delta 1 -> 2 | 1 failed / 26 passed |
| M2 | preventDefault decision: ArrowDown-open PD true -> false | 2 failed / 25 passed |
| M3 | propagation decision: native-space SP true -> false | 1 failed / 26 passed |
| M4 | open/closed branch: ArrowDown open<->move inverted | 2 failed / 25 passed |
| M5 | modifier condition: select-all drops !searchable guard | 1 failed / 26 passed |

Every probe is caught. The matrix is sensitive to each of the five mutation
classes required by the directive (mapping, preventDefault, propagation,
open/closed branch, modifier condition). Module restored byte-identical.
