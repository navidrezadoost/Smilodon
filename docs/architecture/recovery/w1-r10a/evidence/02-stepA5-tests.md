# W1-R10A — Step A5: Qualification

**Increment:** W1-R10A static component structure & DOM reference ownership.
**New tests:** `packages/core/tests/w1-r10a-component-structure.spec.ts` — **10 tests** (4 module builder + 1 assemble + 5 integration).

## Gate matrix (parent 2c164f2 → R10A)

| Gate | Parent `2c164f2` | R10A | Verdict |
|------|------------------|------|---------|
| Core unit | 95 files / 1368 pass / 1 skip | 96 files / 1378 pass / 1 skip | PASS (+1 file, +10 tests) |
| Data-loading | 48 pass | 48 pass | PASS |
| SSR (`vitest.ssr.config.ts`) | 10 pass | 10 pass | PASS |
| Contracts | 73 pass / 6 skip | 73 pass / 6 skip | PASS |
| Root tsc | 31 errors | 31 errors (IDENTICAL identities) | UNCHANGED |
| Core tsc | 53 errors | 53 errors (IDENTICAL identities) | UNCHANGED |
| Lint | 0 err / 6 warn | 0 err / 6 warn | UNCHANGED |
| Build (`ws:build:core`) | clean | clean (exit 0) | PASS |

`diff` of message-only tsc diagnostic identities against the parent baseline: **no differences**
(root and core). G12 satisfied by identity, not only count.

## Structural DOM parity (G4/G6)

A canonical shallow signature (tag + part/class/role + child tree; `<style>` and text excluded) of a
constructed, connected `enhanced-select` shadow root was captured from the parent build and the
candidate build:

- Parent: `evidence/02a-structural-dom-parent.json`
- Candidate: `evidence/02a-structural-dom-signature.json`

`diff` → **STRUCTURAL DOM IDENTICAL**. Classes (`select-container`, `input-container`,
`input-container--single`, `input-content`, `select-input`, `select-dropdown`, `options-container
smilodon-mirrored-styles-scope`, `dropdown-arrow-container`, `clear-control-button`,
`clear-control-icon`, `selected-label-tooltip`), every `part` (`button`, `input`, `listbox`,
`arrow`, `clear-button`, `clear-icon`), roles (`combobox`, `listbox`, `tooltip`, `status`), the
`aria-owns`/listbox-id wiring, and the fixed hierarchy (input.content `< input`, then clear, then
arrow; dropdown `< options-container`; live region, error description, tooltip, measure as siblings)
are all preserved.

## Specific qualifications mapped to directive A5 checklist

1. Initial construction — module builder test (classes/parts/ids/placeholder) + integration single-ref test.
2. First connection — integration single-ref test constructs+connects; perf `firstConnect`.
3. Repeated connection/disconnection — integration "references stable across disconnect/reconnect".
4. Structural reference stability — integration asserts `_structure.container === shadow .select-container`, `_dropdown === structure.dropdown`, etc.
5. Single/multiple selection — input-container mode class sync unchanged (`_syncInputContainerMode` still in component); covered by existing styling/multi tests.
6. Searchable/non-searchable — placeholder + `input.cursor` from `searchable`; unaffected (structure only reads it).
7. Disabled/readonly — `input.disabled/readOnly` from config; unchanged.
8. Loading/empty presentation — not part of static structure (busy bucket/empty-state built dynamically by their owners); untouched.
9. Style customization — `classNames`/container styles asserted in builder test; styling-contract suite green.
10. Accessibility relationships — `aria-owns`/listbox id asserted; accessibility suite green.
11. Multiple component instances — each component owns its own `buildStructure` call + unique ids; no shared state in module.
12. SSR import/construction — SSR suite (10) green; module uses only `document.createElement` in the builder, invoked from the element constructor.

## No duplicate DOM authority (G3)

Integration test asserts exactly one `.select-container`, `.input-container`, `.input-content`,
`.select-dropdown`, `.options-container`, and `input[part=input]` in the shadow root, and that the
component fields **are** those node objects. Perf `domNodes.total === 47` identical parent vs candidate.
