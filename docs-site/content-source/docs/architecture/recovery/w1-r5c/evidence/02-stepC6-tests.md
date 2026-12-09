# W1-R5C — C6 Lifecycle/race tests + mutation probes

## New spec: packages/core/tests/w1-r5c-guarded-virtualization.spec.ts (12 tests, all pass)
1. guarded mode private + disabled by default (full mount, no window)
2. repeated guarded activation/teardown -> one listener per activation, clean teardown
3. scroll updates coalesce into one RAF; disconnect cancels (frame id null, instance null)
4. ResizeObserver created on first sync, disposed on teardown
5. dataset replacement under guarded rebuilds window without stale keys
6. filtering while guarded keeps only filtered projection windowed
7. distant-key materialization yields an actual DOM target and returns true only then
8. registered-but-unmounted key is never treated as mounted
9. selected-first reorder keeps selection identity engine-owned
10. multiple instances keep independent lifecycle state
11. custom renderer update invalidates guarded measurements
12. disconnect/reconnect leaves no retained listener/observer; clean re-activation

Existing guarded integration (enhanced-select-virtualization-integration.spec.ts, 104 tests)
retained and passing unchanged via compatibility accessors.

## Mutation probes (controller restored byte-identical after each; sha256 7ba1ce7c…)
- M1: skip scroll-listener removal in destroy()  -> 4 failures (detected)
- M2: do not record new window in applyWindowUpdate -> HANG (infinite re-render; invariant load-bearing)
- M3: leak virtualizer instance + observer in destroy()  -> 23 failures (detected)

Conclusion: lifecycle cleanup, window recording, and resource disposal are all
covered by effective tests; mutations are detected (or cause a hang the suite
would time out on).
