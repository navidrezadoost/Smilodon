# H.2G.16 · SM-DH-GA-01-R3 §3 — Runtime evidence (idle-GC liveness · integrated sync · raw retained-storage accounting)

Status: **PASS — Chromium + Firefox + WebKit** (WebKit run in the sanctioned version-matched Playwright container).
Recorded: 2026-12-08. Directive: **SM-DH-GA-01-R3**, workstream **§3**.

## 1. Why this record exists

The consolidated GA report was missing *runtime* evidence for three production mechanisms that the
unit tests only exercised with fakes/mocks. This record adds that evidence, executed against the
**shipped, built bundle** (`packages/data-hub/dist/index.mjs`, the same artifact packed for
publication) in **real browsers** on real IndexedDB / Web Locks / BroadcastChannel.

It complements — and does **not** replace — the existing N=100k integrated 9-stage lifecycle run.
Datasets here are deliberately small and deterministic; engine wall-clock is not the measurement.

| Concern | Mechanism exercised for real |
| --- | --- |
| §3.1 | `IdleGcScheduler` liveness with injected timers + injected clock: deferral before the retention floor, auto-reclaim once the floor elapses and no lease is live, lease deferral while leased + reclaim on release, and inertia after `dispose()`. |
| §3.2 | `SyncCoordinator` end-to-end: a real installer-backed sync strategy drives full-snapshot → delta → delta → full-snapshot publications, each commit schedules a real post-publish GC pass; a repeated no-change refresh settles as `no-change`. |
| §3.3 | Raw retained-storage accounting across the whole dataset scope: counts the actual `records` and `nav` rows written to IndexedDB per revision (active + retired), before and after reclamation. |

## 2. Artifacts & harness

- Driver: `packages/data-hub/qualification/runtime-evidence.html` — imports the built bundle, exposes `window.__RUNTIME_EVIDENCE__`.
- Spec: `packages/data-hub/qualification/runtime-evidence.spec.ts` — asserts correctness (engine-agnostic) and writes `test-results/runtime-evidence-<project>.json`.
- Config: `packages/data-hub/qualification/playwright.config.ts` (shared with the N=100k integrated spec).
- Runner: `packages/data-hub/qualification/run.mjs` (static server + Playwright).

## 3. Environment

- Node v24.13.1, npm 11.8.0.
- Playwright `@playwright/test` 1.59.1; browsers from `~/.cache/ms-playwright`.
- Chromium: Chrome/147.0.7727.15 (local). Firefox: Gecko Firefox/148.0.2 (local). WebKit: 26.4
  (`webkit-2272`) via `mcr.microsoft.com/playwright:v1.59.1-noble` (see §5).
- Built bundle sha256: `740c138492e21b8a537bee88e1baa214a58a67a48fb5a241a7f69faf158bd7ca` (`dist/index.mjs`).
- Baseline `origin/main` = `5e61e3f`; §3 recorded on top of the settlement branch parent `a82e8b6`.

### 3.1 Environment fixes required to obtain honest multi-engine results

Two host-conditions had to be neutralised so the results reflect the product, not the sandbox:

1. **Ambient proxy leaked into Firefox.** The host exports `HTTP_PROXY`/`HTTPS_PROXY=http://127.0.0.1:8080`.
   Playwright launched Firefox *with* that proxy, and Firefox then refused every `127.0.0.1:5178`
   navigation with `NS_ERROR_NET_ERROR_RESPONSE` (even a 1-line static file) while Chromium — which
   bypasses loopback by default — succeeded on the identical server. **Fix:** `playwright.config.ts`
   strips proxy-related env vars from the child browser environment (`launchOptions.env`) so all
   engines talk to localhost directly. This matches the project's own sanctioned rule
   (`NO_PROXY=localhost,127.0.0.1`, see `docs/v2/p04/P04-S4-BROWSER-ENVIRONMENT.md` §6); it is a
   test-harness configuration change only and does not touch the bundle or the product under test.
2. **Playwright CLI path.** `run.mjs` pointed at a package-local `.bin/playwright` that does not exist
   in this hoisted workspace (deps live at the repo root). Fixed to resolve the workspace-root
   binary with a clear error if absent, and to always release the port on spawn failure/exit.

Neither fix changes what is measured; both remove harness-only failures.

## 4. Results (per engine)

All three engines produced identical, correct results. Selected fields:

| Signal | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| `ok` (all stages) | true | true | true |
| `errors` | [] | [] | [] |
| `hasWebLocks` / `hasBroadcastChannel` | true / true | true / true | true / true |
| §3.2 publications (full/delta/delta/full) | 4 (rev 1→4) | 4 (rev 1→4) | 4 (rev 1→4) |
| §3.2 `stateAfterSync` | `idle` | `idle` | `idle` |
| §3.2 `freshnessCommittedEqualsActive` | true | true | true |
| §3.2 `postPublishGcPasses` (all `complete`) | 4 | 4 | 4 |
| §3.2 no-change settlement | `{kind:'no-change', validatedRevision:4}` | same | same |
| §3.3 rows before GC (`perRevision`: 1:40,2:3,3:3,4:40) | **86** | **86** | **86** |
| §3.3 resolved active records | 40 | 40 | 40 |
| §3.3 retired revisions before GC | [1,2,3] | [1,2,3] | [1,2,3] |
| §3.1 defer before floor (`passReclaimed`) | false (3 retired retained) | false (3 retained) | false (3 retained) |
| §3.1 lease held → revision survived while leased | true | true | true |
| §3.1 after floor, on idle | `retiredRemaining: 0`, `activeIntact: true` | same | same |
| §3.3 rows after GC | **40** (= resolved 40) | **40** | **40** |
| §3.3 reclaimed rows / retired rows in pre-GC | 46 / 46 | 46 / 46 | 46 / 46 |
| §3.1 `dispose()` → `reclaimCalls` | 0 (`retiredUnchanged: true`) | 0 (`retiredUnchanged: true`) | 0 (`retiredUnchanged: true`) |

Interpretation:
- **§3.2** — every successful publication schedules and completes a post-publish GC pass, driven by the
  real `SyncCoordinator` + leader-gated hook over the real installer (full and delta paths both proven),
  and a repeat refresh short-circuits to `no-change` without a new revision.
- **§3.3** — retained raw storage is measurable across the whole dataset scope: four revisions hold 86
  record rows while only 40 are "live"; after idle GC the store drops to exactly the active revision's
  40 rows and the reclaimed count equals the retired rows (46 = 3+3+40).
- **§3.1** — the real `IdleGcScheduler` defers before the retention floor, reclaims once the floor has
  elapsed with no live lease, and after `dispose()` performs no reclamation.

## 5. WebKit — qualified via the version-matched container

WebKit **cannot launch natively on this host**: the bundled `webkit-2272` binary links
`libicudata/libicui18n/libicuuc.so.74` and `libflite.so.1`, none of which are installed (the host has
ICU **.78** and split `libflite_cmu*` / `libflite_usenglish.so.1`, not the base `libflite.so.1`), and
installing them needs elevated privileges blocked by this environment's policy.

This is the **exact `ENVIRONMENT_BLOCKER` already documented as `DE-10`** in P04-S4
(`docs/v2/p04/P04-S4-DEFECT-CLASSIFICATION.md`), whose sanctioned resolution is to run WebKit in the
**version-matched official Playwright container** — same Playwright 1.59.1, same `webkit-2272`
(WebKit 26.4) as a local run would use. WebKit is therefore **genuinely exercised, not substituted**:

```
npm run build -w @smilodon/data-hub    # dist/ is gitignored, so build on the host first
docker run --rm --ipc=host --name sm-dh-qual-webkit \
  -v "$PWD":/repo -w /repo \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -e NO_PROXY=localhost,127.0.0.1 -e no_proxy=localhost,127.0.0.1 \
  -e QUALIFICATION_BROWSERS=webkit \
  mcr.microsoft.com/playwright:v1.59.1-noble \
  node packages/data-hub/qualification/run.mjs --project=webkit -g "runtime evidence"
```

The container run wrote `test-results/runtime-evidence-webkit.json` (root-owned); ownership was
restored with the sanctioned docker `chown` (no `sudo`) before committing this evidence.

**Result:** WebKit 26.4 returns `ok: true`, `errors: []`, identical to Chromium and Firefox
(4 publications, GC 4/4 `complete`, rows 86→40, reclaimed 46 = retired 46, defer-before-floor,
reclaim-after-floor, dispose-inert). See §4 and §7.3.

## 6. Reproduction

**Chromium + Firefox (local):**

```
# from repo root
npm run build -w @smilodon/data-hub
QUALIFICATION_BROWSERS=chromium,firefox node packages/data-hub/qualification/run.mjs -g "runtime evidence"
```

**WebKit (version-matched container):** the docker command in §5 (add `--project=webkit`).

Expected in all cases: the spec passes and `packages/data-hub/qualification/test-results/runtime-evidence-<engine>.json`
each have `ok: true`, `errors: []`, rows 86→40, reclaimed 46 = retired 46. Local run: `2 passed`;
WebKit run: `1 passed`.

## 7. Raw captured artifacts

### 7.1 Chromium — `test-results/runtime-evidence-chromium.json`

```json
{
  "project": "chromium",
  "ROWS": 40,
  "retentionMs": 30000,
  "ok": true,
  "browser": {
    "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.7727.15 Safari/537.36",
    "engine": "chromium",
    "hasWebLocks": true,
    "hasBroadcastChannel": true
  },
  "stages": {
    "integratedSync": {
      "ok": true,
      "ms": 25,
      "publications": [
        {
          "via": "full-snapshot",
          "revision": 1,
          "viaReported": "full-snapshot",
          "checkpoint": {
            "etag": "\"v2\""
          }
        },
        {
          "via": "delta",
          "revision": 2,
          "viaReported": "delta",
          "checkpoint": {
            "etag": "\"v3\""
          }
        },
        {
          "via": "delta",
          "revision": 3,
          "viaReported": "delta",
          "checkpoint": {
            "etag": "\"v4\""
          }
        },
        {
          "via": "full-snapshot",
          "revision": 4,
          "viaReported": "full-snapshot",
          "checkpoint": {
            "etag": "\"v5\""
          }
        }
      ],
      "finalActiveRevision": 4,
      "stateAfterSync": "idle",
      "freshnessCommittedEqualsActive": true,
      "postPublishGcPasses": 4,
      "postPublishGcStatuses": [
        "complete",
        "complete",
        "complete",
        "complete"
      ],
      "noChange": {
        "kind": "no-change",
        "validatedRevision": 4
      }
    },
    "accountingBeforeGc": {
      "ok": true,
      "ms": 2,
      "label": "before-idle-gc",
      "activeRevision": 4,
      "revisionStates": [
        {
          "revision": 4,
          "state": "COMMITTED_ACTIVE"
        },
        {
          "revision": 1,
          "state": "RETIRED"
        },
        {
          "revision": 2,
          "state": "RETIRED"
        },
        {
          "revision": 3,
          "state": "RETIRED"
        }
      ],
      "retiredRevisions": [
        1,
        2,
        3
      ],
      "rawRecordRows": 86,
      "rawNavRows": 0,
      "rawRecordRowsByRevision": {
        "1": 40,
        "2": 3,
        "3": 3,
        "4": 40
      },
      "resolvedActiveRecords": 40,
      "manifestCount": 4
    },
    "idleGcDeferredBeforeFloor": {
      "ok": true,
      "ms": 3,
      "outcome": "ran",
      "passReclaimed": false,
      "retiredStillPresent": 3
    },
    "idleGcReclaimsOnIdle": {
      "ok": true,
      "ms": 8,
      "passOutcomesBeforeRelease": true,
      "leaseDeferredAsReported": false,
      "leasedRevisionSurvivedWhileLeased": true,
      "retiredRemaining": 0,
      "activeIntact": true,
      "leaseProbes": [
        {
          "probed": 1,
          "leased": 1,
          "held": true,
          "live": true
        },
        {
          "probed": 2,
          "leased": 1,
          "held": true,
          "live": false
        },
        {
          "probed": 3,
          "leased": 1,
          "held": true,
          "live": false
        },
        {
          "probed": 1,
          "leased": 1,
          "held": false,
          "live": false
        }
      ]
    },
    "accountingAfterGc": {
      "ok": true,
      "ms": 1,
      "postGc": {
        "label": "after-idle-gc",
        "activeRevision": 4,
        "revisionStates": [
          {
            "revision": 4,
            "state": "COMMITTED_ACTIVE"
          }
        ],
        "retiredRevisions": [],
        "rawRecordRows": 40,
        "rawNavRows": 1,
        "rawRecordRowsByRevision": {
          "4": 40
        },
        "resolvedActiveRecords": 40,
        "manifestCount": 1
      },
      "reclaimedRawRecordRows": 46,
      "retiredRowsInPreGc": 46
    },
    "disposeStopsIdleGc": {
      "ok": true,
      "ms": 7,
      "reclaimCalls": 0,
      "retiredUnchanged": true
    }
  },
  "errors": [],
  "logicalStorage": {
    "usage": 50118,
    "quota": 1825786659
  }
}
```

### 7.2 Firefox — `test-results/runtime-evidence-firefox.json`

```json
{
  "project": "firefox",
  "ROWS": 40,
  "retentionMs": 30000,
  "ok": true,
  "browser": {
    "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:148.0.2) Gecko/20100101 Firefox/148.0.2",
    "engine": "firefox",
    "hasWebLocks": true,
    "hasBroadcastChannel": true
  },
  "stages": {
    "integratedSync": {
      "ok": true,
      "ms": 32,
      "publications": [
        {
          "via": "full-snapshot",
          "revision": 1,
          "viaReported": "full-snapshot",
          "checkpoint": {
            "etag": "\"v2\""
          }
        },
        {
          "via": "delta",
          "revision": 2,
          "viaReported": "delta",
          "checkpoint": {
            "etag": "\"v3\""
          }
        },
        {
          "via": "delta",
          "revision": 3,
          "viaReported": "delta",
          "checkpoint": {
            "etag": "\"v4\""
          }
        },
        {
          "via": "full-snapshot",
          "revision": 4,
          "viaReported": "full-snapshot",
          "checkpoint": {
            "etag": "\"v5\""
          }
        }
      ],
      "finalActiveRevision": 4,
      "stateAfterSync": "idle",
      "freshnessCommittedEqualsActive": true,
      "postPublishGcPasses": 4,
      "postPublishGcStatuses": [
        "complete",
        "complete",
        "complete",
        "complete"
      ],
      "noChange": {
        "kind": "no-change",
        "validatedRevision": 4
      }
    },
    "accountingBeforeGc": {
      "ok": true,
      "ms": 2,
      "label": "before-idle-gc",
      "activeRevision": 4,
      "revisionStates": [
        {
          "revision": 4,
          "state": "COMMITTED_ACTIVE"
        },
        {
          "revision": 1,
          "state": "RETIRED"
        },
        {
          "revision": 2,
          "state": "RETIRED"
        },
        {
          "revision": 3,
          "state": "RETIRED"
        }
      ],
      "retiredRevisions": [
        1,
        2,
        3
      ],
      "rawRecordRows": 86,
      "rawNavRows": 0,
      "rawRecordRowsByRevision": {
        "1": 40,
        "2": 3,
        "3": 3,
        "4": 40
      },
      "resolvedActiveRecords": 40,
      "manifestCount": 4
    },
    "idleGcDeferredBeforeFloor": {
      "ok": true,
      "ms": 3,
      "outcome": "ran",
      "passReclaimed": false,
      "retiredStillPresent": 3
    },
    "idleGcReclaimsOnIdle": {
      "ok": true,
      "ms": 9,
      "passOutcomesBeforeRelease": true,
      "leaseDeferredAsReported": false,
      "leasedRevisionSurvivedWhileLeased": true,
      "retiredRemaining": 0,
      "activeIntact": true,
      "leaseProbes": [
        {
          "probed": 1,
          "leased": 1,
          "held": true,
          "live": true
        },
        {
          "probed": 2,
          "leased": 1,
          "held": true,
          "live": false
        },
        {
          "probed": 3,
          "leased": 1,
          "held": true,
          "live": false
        },
        {
          "probed": 1,
          "leased": 1,
          "held": false,
          "live": false
        }
      ]
    },
    "accountingAfterGc": {
      "ok": true,
      "ms": 3,
      "postGc": {
        "label": "after-idle-gc",
        "activeRevision": 4,
        "revisionStates": [
          {
            "revision": 4,
            "state": "COMMITTED_ACTIVE"
          }
        ],
        "retiredRevisions": [],
        "rawRecordRows": 40,
        "rawNavRows": 1,
        "rawRecordRowsByRevision": {
          "4": 40
        },
        "resolvedActiveRecords": 40,
        "manifestCount": 1
      },
      "reclaimedRawRecordRows": 46,
      "retiredRowsInPreGc": 46
    },
    "disposeStopsIdleGc": {
      "ok": true,
      "ms": 9,
      "reclaimCalls": 0,
      "retiredUnchanged": true
    }
  },
  "errors": [],
  "logicalStorage": {
    "usage": 770184,
    "quota": 1662536499
  }
}
```

### 7.3 WebKit — `test-results/runtime-evidence-webkit.json`

```json
{
  "project": "webkit",
  "ROWS": 40,
  "retentionMs": 30000,
  "ok": true,
  "browser": {
    "ua": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Safari/605.1.15",
    "engine": "webkit",
    "hasWebLocks": true,
    "hasBroadcastChannel": true
  },
  "stages": {
    "integratedSync": {
      "ok": true,
      "ms": 26,
      "publications": [
        {
          "via": "full-snapshot",
          "revision": 1,
          "viaReported": "full-snapshot",
          "checkpoint": {
            "etag": "\"v2\""
          }
        },
        {
          "via": "delta",
          "revision": 2,
          "viaReported": "delta",
          "checkpoint": {
            "etag": "\"v3\""
          }
        },
        {
          "via": "delta",
          "revision": 3,
          "viaReported": "delta",
          "checkpoint": {
            "etag": "\"v4\""
          }
        },
        {
          "via": "full-snapshot",
          "revision": 4,
          "viaReported": "full-snapshot",
          "checkpoint": {
            "etag": "\"v5\""
          }
        }
      ],
      "finalActiveRevision": 4,
      "stateAfterSync": "idle",
      "freshnessCommittedEqualsActive": true,
      "postPublishGcPasses": 4,
      "postPublishGcStatuses": [
        "complete",
        "complete",
        "complete",
        "complete"
      ],
      "noChange": {
        "kind": "no-change",
        "validatedRevision": 4
      }
    },
    "accountingBeforeGc": {
      "ok": true,
      "ms": 6,
      "label": "before-idle-gc",
      "activeRevision": 4,
      "revisionStates": [
        {
          "revision": 4,
          "state": "COMMITTED_ACTIVE"
        },
        {
          "revision": 1,
          "state": "RETIRED"
        },
        {
          "revision": 2,
          "state": "RETIRED"
        },
        {
          "revision": 3,
          "state": "RETIRED"
        }
      ],
      "retiredRevisions": [
        1,
        2,
        3
      ],
      "rawRecordRows": 86,
      "rawNavRows": 0,
      "rawRecordRowsByRevision": {
        "1": 40,
        "2": 3,
        "3": 3,
        "4": 40
      },
      "resolvedActiveRecords": 40,
      "manifestCount": 4
    },
    "idleGcDeferredBeforeFloor": {
      "ok": true,
      "ms": 6,
      "outcome": "ran",
      "passReclaimed": false,
      "retiredStillPresent": 3
    },
    "idleGcReclaimsOnIdle": {
      "ok": true,
      "ms": 9,
      "passOutcomesBeforeRelease": true,
      "leaseDeferredAsReported": false,
      "leasedRevisionSurvivedWhileLeased": true,
      "retiredRemaining": 0,
      "activeIntact": true,
      "leaseProbes": [
        {
          "probed": 1,
          "leased": 1,
          "held": true,
          "live": true
        },
        {
          "probed": 2,
          "leased": 1,
          "held": true,
          "live": false
        },
        {
          "probed": 3,
          "leased": 1,
          "held": true,
          "live": false
        },
        {
          "probed": 1,
          "leased": 1,
          "held": false,
          "live": false
        }
      ]
    },
    "accountingAfterGc": {
      "ok": true,
      "ms": 2,
      "postGc": {
        "label": "after-idle-gc",
        "activeRevision": 4,
        "revisionStates": [
          {
            "revision": 4,
            "state": "COMMITTED_ACTIVE"
          }
        ],
        "retiredRevisions": [],
        "rawRecordRows": 40,
        "rawNavRows": 1,
        "rawRecordRowsByRevision": {
          "4": 40
        },
        "resolvedActiveRecords": 40,
        "manifestCount": 1
      },
      "reclaimedRawRecordRows": 46,
      "retiredRowsInPreGc": 46
    },
    "disposeStopsIdleGc": {
      "ok": true,
      "ms": 4,
      "reclaimCalls": 0,
      "retiredUnchanged": true
    }
  },
  "errors": [],
  "logicalStorage": null
}
```
