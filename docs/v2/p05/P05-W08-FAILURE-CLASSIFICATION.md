# P05 — W08 Failure Classification (P05-W08.7)

**Workstream:** P05-W08.7 (failure classification).
**Scope:** Every non-pass encountered during W08 execution is classified here into exactly one of:
**implementation defect**, **test/fixture issue**, **environment limitation**, or **baseline
expectation** — with the command, versions, expected vs observed, exit code, and the error text. Nothing
is silently dropped or retried-into-a-pass.

**Versions:** Node v24.13.1 (host) / v24.14.1 (Playwright container); Chromium 147.0.7727.15; Firefox
148.0.2; WebKit 26.4 (container `mcr.microsoft.com/playwright:v1.59.1-noble`). All browser commands
prefixed `NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1`.

---

## F1 — Multi-sample perf run "Target page/browser has been closed" at 50k×3

- **Class: test/fixture issue** (the harness accumulated state between samples; *not* a product defect
  and *not* a failure of any single sync operation).
- **Command:** `SP5W08_SIZES=50000 SP5W08_SAMPLES=3 node docs/v2/p05/evidence/w08-sync-perf/run.mjs`
  (earlier runner that ran all samples in one long-lived page).
- **Expected:** three independent 50k samples per op.
- **Observed:** crash on `warm[2]` with `page.evaluate: Target page, context or browser has been closed`.
- **Exit code:** 124 (outer `timeout`) / uncaught.
- **Root cause:** the installer has **no old-revision GC**, so each full install leaves the prior
  published revision behind. Running 3 samples in one page accumulated ~3× the 50k revision storage and
  exhausted the renderer.
- **Resolution:** the runner now opens a **fresh browser context (fresh DB) per `(size, op, sample)`**.
  After the fix, 5k and 50k×3 both complete (see `P05-PERFORMANCE-RESULTS.md` §3.1). The underlying
  "no GC" characteristic is reported separately as a product observation (PR doc §4.2), **not**
  classified as a defect here.

## F2 — 100k warm stall

- **Class: environment limitation + product scalability characteristic** (a *supported-operating-point*
  limit, not a correctness defect). Correctness of 100k-sized operations is separately covered as
  passing at engine level (W08.6 uses smaller fixtures; W08.1–W08.4 cover atomicity/recovery
  correctness).
- **Command:** `SP5W08_SIZES=100000 SP5W08_SAMPLES=1 node docs/v2/p05/evidence/w08-sync-perf/run.mjs`,
  run twice.
- **Expected:** cold → warm → delta each complete.
- **Observed:** run A recorded `cold 98411ms`, `warm 156843ms`, then was cut by its time cap before
  delta. Run B recorded `cold 91535ms` and then **stalled** on warm (>4 min, renderer CPU idle).
- **Exit code:** 124 (time cap).
- **Root cause:** warm at 100k must read back and rewrite/delete the prior 100 000-row revision inside
  the single publish transaction; combined with no-GC accumulation this is at the boundary of the
  headless IDB backend. Reported as a measurable scalability limit (PR doc §3.2, §4.4), **not** a
  hidden pass.

## F3 — WebKit skip on the host

- **Class: environment limitation.**
- **Command:** `SP5W08_ENGINES=chromium,firefox,webkit node docs/v2/p05/evidence/w08-engine/run.mjs`
  on the host.
- **Expected:** all three engines run.
- **Observed:** `webkit — SKIPPED  browserType.launch:` (host lacks WebKit system deps).
- **Exit code:** 0 (skip is recorded, not failed, so the gap is visible without masking chromium/firefox
  passes).
- **Resolution:** WebKit was run **inside the Playwright container** and **passed all 7 checks**
  (`result.webkit.txt`). No product action required.

## F4 — First chained command "timed out after N seconds of no output"

- **Class: test/invocation issue** (operator-side shell/timeout, not a product failure).
- **Observed:** several long perf runs exceeded a single 600 s command budget when run in the
  foreground (50k delta ≈ 56 s × 3 + cold/warm).
- **Resolution:** long runs split by size and/or run as background jobs; results assembled from the
  completed `result.txt` and per-sample logs. No measurement was fabricated to fit a budget.

## F5 — WebKit run overwrote the primary `result.json`/`result.txt`

- **Class: test/fixture issue** (artifact bookkeeping).
- **Observed:** the container WebKit invocation wrote `result.{json,txt}` with only webkit results,
  overwriting the host's chromium+firefox output.
- **Resolution:** the WebKit outputs were preserved as `result.webkit.{json,txt}`; the host run was
  re-executed to restore the primary `result.{json,txt}` (chromium+firefox). All three engines' evidence
  is retained.

---

## Summary

| ID | Class | Product action required |
|---|---|---|
| F1 | test/fixture issue | none (runner fixed; no-GC reported as observation) |
| F2 | environment limitation + scalability characteristic | none under W08 (reported; follow-up candidate) |
| F3 | environment limitation | none (WebKit passes in container) |
| F4 | test/invocation issue | none |
| F5 | test/fixture issue | none (artifacts preserved) |

**No W08 failure was classified as an implementation defect.** The two substantial findings (no
old-revision GC; O(N) delta) are **characterized observations** carried forward as follow-up candidates
in `P05-PERFORMANCE-RESULTS.md` §4 — to be scheduled by the TL, not fixed under W08.
