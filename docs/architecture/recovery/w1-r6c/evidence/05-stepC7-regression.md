# W1-R6C — Step C7: Regression vs parent b4a909d

Parent: `b4a909d1f4d54440f8ab168a2402e08d85943576` (W1-R6B).
Core version: 1.23.3 (unchanged).

## Gate matrix (R6C vs R6B baseline)

| Gate | R6B baseline | R6C | Status |
|------|--------------|-----|--------|
| Core unit (`vitest.config.ts`) | 89 files / 1297 / 1 skipped | **90 files / 1308 / 1 skipped** | PASS (+1 file, +11 tests) |
| Data-loading (`vitest.data-loading.config.ts`) | 48 | **48** | PASS |
| SSR (`vitest.ssr.config.ts`) | 10 | **10** | PASS |
| Contracts (`tests/contracts/vitest.config.ts`, after build) | 73 / 6 skipped | **73 / 6 skipped** | PASS |
| tsc root (`tsconfig.json --noEmit`) | 31 | **31** | PASS |
| tsc core (`packages/core/tsconfig.json --noEmit`) | 53 | **53** | PASS |
| Lint (`npm run lint`) | 0 errors / 6 warnings | **0 errors / 6 warnings** | PASS |
| Full build (`npm run build`) | 0 | **0** (RN bundle restored) | PASS |

No new tsc diagnostics; zero errors in `selected-value-resolver.ts`,
`enhanced-select.ts`, or the new spec.

## Contract-critical suites re-run through the resolver

| Suite | Result |
|-------|--------|
| w1-p1-5-t3-lifecycle-stale-async-guard | PASS |
| w1-p1-2-set-selected-values-ordering | PASS |
| enhanced-select-selection-parity | PASS |
| enhanced-select-selection-engine-oracle | PASS |
| (combined) | 53 / 53 |

## Mutation + performance

- Mutation probes: 5/5 caught; 0 timeouts; resolver restored byte-identically (see 03-stepC5).
- Perf: owned path and adjacent acknowledged path at parity with parent (see 04-stepC6).

## Working-tree file SHA256 (R6C)

```
16ac6f8ab8f8ea18e604cf351ff26b103220d5685deb01bb15e1a13664337f46  packages/core/src/components/enhanced-select.ts
eb1f100ed594f772e3ce715fa32db89d103499a43302b7c2b734921ce7e5411d  packages/core/src/components/enhanced/selected-value-resolver.ts
c26bd0b1ae631b44cde9634ffc59b2268e0c4718ebe6ddc1ea485f3bfc247475  packages/core/tests/w1-r6c-selected-value-resolver.spec.ts
0fc0ea114def41b11e5d2dbee2c79edef2acba6aea83a505f78f5b2beb9a6d90  tests/performance/w1-r6c-selected-value-bench.spec.ts
```
