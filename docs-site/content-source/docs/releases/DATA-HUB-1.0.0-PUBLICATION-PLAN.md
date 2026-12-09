# Data Hub 1.0.0 — Publication Plan (PUBLISHED — EXECUTED)

Status: **PUBLISHED — EXECUTED under SM-DH-GA-01-FINAL. All four packages are live on public npm.**
See **§8 Execution record** below for the as-run results.

> **✅ This plan has been executed.** The release gate (§2) was satisfied, the owner merged PR #185
> (merge commit `4f19b3b9`), and all four approved (non-rebuilt) archives were published in the
> mandated order with registry integrity verified. The pre-publication plan body below is preserved
> unchanged for the audit trail; §7 ("non-actions while HELD") no longer applies. Current
> authoritative state: [`DATA-HUB-GA-RELEASE.md`](./DATA-HUB-GA-RELEASE.md) §R6.

Directive: **SM-DH-GA-01-R3**, workstream **§9**; updated for **SM-DH-GA-01-R4**. This document
records the *exact* ordered publication sequence and the tag / GitHub Release plan for the Data Hub
1.0.0 family. It deliberately does **not** publish anything and does **not** create any tag or
GitHub Release; it is the script to run only after the Technical Lead accepts the consolidated
settlement candidate and the release gate below is cleared.

> **R4 update (SM-DH-GA-01-R4).** The Data Hub sparse projection path requires **`@smilodon/core@1.25.0`**
> (a **candidate**, additive `./sparse` subpath; root `.` export byte-identical to `1.24.1`; not yet
> published). It is added to the publish order as **step 0**, before `@smilodon/data-hub`. All final
> tarball hashes below now come from the authoritative
> `docs/releases/DATA-HUB-1.0.0-FINAL/FINAL-MANIFEST.json` (produced by `final-pack.mjs`) and
> **supersede** the R3 values. NodeNext is **resolved** (`Bundler` / `NodeNext` supported). The
> candidate branch is `release/data-hub-ga-completion`.

> Companion: [`docs/releases/DATA-HUB-GA-RELEASE.md`](./DATA-HUB-GA-RELEASE.md) §12 (publication
> gate) and §13 (procedure summary). This file expands §9 of the directive into an executable plan.

---

## 1. What is (not) being released

> **Pre-execution state (historical).** The "npm state" column below records the plan-time state
> (all four `not published`). After execution all four are **published and `latest`** on public npm
> — see §8.

| Package | Version | Role | npm state |
| --- | ---: | --- | --- |
| `@smilodon/core` | `1.25.0` | Core components; **candidate** adds the additive `./sparse` subpath the Data Hub sparse path requires | **not published** (1.24.1 is the latest published) |
| `@smilodon/data-hub` | `1.0.0` | Core data layer (IndexedDB, worker, sync, GC, sparse) | **not published** (`npm view @smilodon/data-hub@1.0.0` → 404) |
| `@smilodon/data-hub-vanilla` | `1.0.0` | Vanilla adapter | **not published** |
| `@smilodon/data-hub-react` | `1.0.0` | React adapter | **not published** |

All four publish to **public npm** (`publishConfig.access: public`,
`registry: https://registry.npmjs.org/`). Peer ranges are intentionally `^1.0.0` for
`@smilodon/data-hub` so the adapters resolve the first stable line. `@smilodon/core@1.25.0` is the
**first** package published (step 0) because the Data Hub sparse projection subpath depends on it.

---

## 2. Preconditions (release gate) — all must be TRUE

Do not publish until **every** box is checked and the Technical Lead has accepted the candidate.

- [ ] Technical Lead **accepts the consolidated settlement candidate** (the `release/data-hub-ga-completion` branch head / its draft PR).
- [ ] The settlement PR is **merged by the owner** (not self-merged).
- [ ] A green `Data Hub` hosted workflow run exists for the merged settlement commit (directive §7).
- [ ] Compatibility contract (§4) qualified against the exact published Core/adapter tarballs.
- [ ] Packed-artifact qualification (§5) passes from production bundles; NodeNext `.d.ts` — **R4:
      RESOLVED** (NodeNext now passes for all sub-exports; supported contract Bundler / NodeNext).
- [ ] Canonical README (§6) complete and its examples typechecked + executed.
- [ ] **Final archive integrity re-established AFTER inputs are frozen** (§5.3): build once, pack
      once, record fresh SHA-256/SHA-512 + `integrity`, inventory, sizes, provenance. Do **not**
      reuse historical hashes; do **not** overwrite published versions. — R4: done; the authoritative
      manifest is `docs/releases/DATA-HUB-1.0.0-FINAL/FINAL-MANIFEST.json`.
- [ ] Registry availability confirmed (`npm view <pkg>@<version>` still 404) and a
      `npm publish --dry-run` succeeds for each tarball (R4: all four pass — see
      `DATA-HUB-1.0.0-FINAL/PUBLIC-REGISTRY-DRY-RUN.log`).

---

## 3. Ordered publication sequence

Publish **strictly in this order** — `@smilodon/core@1.25.0` supplies the `./sparse` subpath the
Data Hub sparse path needs, and the adapters declare `@smilodon/data-hub ^1.0.0` as a peer, so each
dependency must exist on the registry first. Tarballs are taken from
`docs/releases/DATA-HUB-1.0.0-FINAL/`; verify each against `FINAL-MANIFEST.json`.

### Step 0 — `@smilodon/core@1.25.0`

```
# from the repo root at the owner-merged settlement commit
npm publish ./smilodon-core-1.25.0.tgz --access public --provenance
# verify
npm view @smilodon/core@1.25.0 version dist.integrity dist.tarball
# SHA-256 f564ff6a4e0992575e3277569e4395393dcf0c5e5b3d517f77786fda3daa9442
```

### Step 1 — `@smilodon/data-hub@1.0.0`

```
# from the repo root at the owner-merged settlement commit
npm publish ./smilodon-data-hub-1.0.0.tgz --access public --provenance
# verify
npm view @smilodon/data-hub@1.0.0 version dist.integrity dist.tarball
# SHA-256 c2bcb0594098f193e9cad3ce96bdf30058b51d96ad1768cc83cdd86361f70a22
```

### Step 2 — `@smilodon/data-hub-vanilla@1.0.0`

```
npm publish ./smilodon-data-hub-vanilla-1.0.0.tgz --access public --provenance
npm view @smilodon/data-hub-vanilla@1.0.0 version dist.integrity peerDependencies
# SHA-256 7553f3a2a843bd8dca59f232c06ad0fb2e2d63d00a2bbf40775b808a0bbff689
```

### Step 3 — `@smilodon/data-hub-react@1.0.0`

```
npm publish ./smilodon-data-hub-react-1.0.0.tgz --access public --provenance
npm view @smilodon/data-hub-react@1.0.0 version dist.integrity peerDependencies
# SHA-256 d21578703991a3496d7610a09915e758a985331cacd2a46912ea0ced5a383314
```

> If the owner's release tooling differs (e.g. `lerna`/`changesets`, or publishing from each
> `packages/*` directory), preserve the same **order** (core → data-hub → vanilla → react) and the
> same `--access public` + provenance flags. Publish from the final packed tarballs, not a rebuilt
> tree, so the recorded integrity matches what was qualified.

### Step 3.5 — post-publish verification (per package, immediately after each publish)

- `npm view <pkg>@1.0.0 dist.integrity` **equals** the recorded integrity from the final archive (§5.3).
- `npm view <pkg>@1.0.0 dist.shasum` / `dist.integrity` reproduce the tarball on disk.
- Fresh install in an isolated directory: `npm init -y && npm i @smilodon/data-hub@1.0.0` resolves
  and `import('@smilodon/data-hub')` loads.
- Re-run the packed-consumer fixture against the **published** packages (not `file:` tarballs).

---

## 4. Tag plan

Tags are **annotated** (the repo's convention; `git for-each-ref` shows `tag` object types for
release tags). Use a package-prefixed name so Data Hub is unambiguous next to the existing
`v1.24.1` / `core-v1.5.0` / `adapters-v1.8.0` tags.

| Tag | Target commit | Points at | Message |
| --- | --- | --- | --- |
| `data-hub-v1.0.0` | owner-merged settlement commit | `@smilodon/core@1.25.0` + the three `1.0.0` packages | `@smilodon/core 1.25.0 + @smilodon/data-hub 1.0.0 (+ vanilla/react 1.0.0)` |

Create the tag **only after** the GitHub Release body is drafted and all **four** publishes succeed:

```
git tag -a data-hub-v1.0.0 <merged-settlement-sha> -m "@smilodon/data-hub 1.0.0 family"
git push origin data-hub-v1.0.0
```

> If the owner prefers one tag per package, use `data-hub-v1.0.0`, `data-hub-vanilla-v1.0.0`,
> `data-hub-react-v1.0.0`, all on the same merged settlement commit. The single family tag is the
> default because the three ship together.

---

## 5. GitHub Release plan

Create **one** GitHub Release from `data-hub-v1.0.0` (publish after the tag is pushed and verified).

- **Title:** `Smilodon Data Hub 1.0.0 — Initial GA (@smilodon/data-hub / -vanilla / -react)`
- **Tag:** `data-hub-v1.0.0`
- **Pre-release:** no (stable `1.0.0`).
- **Body** (sections):
  1. **What's new** — cross-tab coordination & leader-gated post-publish GC; settlement/lease
     liveness/idle GC; operation-authorization TOCTOU hardening; sparse navigation projection /
     off-thread build; native-browser 100k qualification; npm packaging + worker distribution;
     `-vanilla` and `-react` adapters.
  2. **Packages & install** — the four names + versions (`@smilodon/core@1.25.0`,
     `@smilodon/data-hub@1.0.0`, `@smilodon/data-hub-vanilla@1.0.0`, `@smilodon/data-hub-react@1.0.0`)
     and the install/publish order (core first).
  3. **Compatibility** — exact qualified peer versions (from §4 of the settlement work):
     `@smilodon/vanilla ^1.13.0`, `@smilodon/react ^1.16.0`, `react >=16.8.0`, and `@smilodon/core`
     `1.25.0` for the sparse subpath / workers.
  4. **Integrity** — SHA-256 / SHA-512 + `integrity` for each tarball (from `FINAL-MANIFEST.json`),
     and the registry `dist.integrity` confirmed post-publish.
  5. **Qualification summary** — unit (608), react (22), vanilla (28), D1 9/9 × Chromium/Firefox/WebKit,
     R4 packed-consumer two-matrix (incl. NodeNext) PASS, H.2G.16 PASS.
  6. **Upgrade / migration** — first release; no prior version to migrate from. Link the canonical
     `packages/data-hub/README.md` (and its version-specific absolute URLs on the registry).
  7. **Known limitations** — none material; NodeNext is now supported (Bundler / NodeNext), and any
     §4/§5 items recorded at freeze time.

Create with the GitHub CLI once the tag exists:

```
gh release create data-hub-v1.0.0 \
  --title "Smilodon Data Hub 1.0.0 — Initial GA (@smilodon/data-hub / -vanilla / -react)" \
  --notes-file docs/releases/DATA-HUB-1.0.0-GITHUB-RELEASE.md \
  --verify-tag
```

(At execution time the release-note bodies were authored and are now versioned:
`docs/releases/DATA-HUB-1.0.0-GITHUB-RELEASE.md` (this Release) and
`docs/releases/CORE-1.25.0-GITHUB-RELEASE.md` (the `v1.25.0` Release). They are verbatim copies of
the live Release bodies.)

---

## 6. Rollback / hold conditions

- If any post-publish verification (§3.5) fails: **stop**, do not publish the remaining packages,
  and do not publish the GitHub Release. npm does not allow republishing an existing version, so a
  defect requires a **new patch version** (`1.0.1`, or `1.25.1` for core) — never `npm unpublish` a
  live version.
- If the owner rejects the candidate after this plan is written but before publish: nothing to undo
  (nothing published, no tag, no release).
- Never force-push, reset, or rewrite the merge (`5e61e3f`) or the settlement history.

---

## 7. Explicit non-actions (while HELD) — NO LONGER APPLIES (plan executed; see §8)

> This section described the pre-publication constraints. It is preserved for history only; the
> plan has since been executed.

This document authorized **nothing** at HELD time. While HELD:

- No `npm publish`, no `npm publish --dry-run` against a real registry token.
- No `git tag`, no `git push --tags`, no `gh release create`.
- No self-merge of the settlement PR.

Publication becomes authorized only when §2 is fully satisfied and the Technical Lead gives the
go-ahead.

---

## 8. Execution record (SM-DH-GA-01-FINAL) — EXECUTED

The plan was executed after the release gate (§2) was satisfied. Authoritative detail lives in
[`DATA-HUB-GA-RELEASE.md`](./DATA-HUB-GA-RELEASE.md) §R6.

- **Merge:** owner merged PR #185 → merge commit `4f19b3b9d3c347ed1f3edee8857bcb090ffa41ef`
  (`origin/main`), merged tree byte-identical to the accepted candidate `55e2de9`. Post-merge
  **Data Hub** workflow **PASS** (run `48049385905`).
- **Published (in order, from the approved non-rebuilt `FINAL/` archives), registry integrity
  verified, `latest` set:**

  | Step | Package | Version | SHA-256 | npm |
  | --- | --- | ---: | --- | --- |
  | 0 | `@smilodon/core` | 1.25.0 | `f564ff6a…daa9442` | https://www.npmjs.com/package/@smilodon/core/v/1.25.0 |
  | 1 | `@smilodon/data-hub` | 1.0.0 | `0f310214…be66fc7` | https://www.npmjs.com/package/@smilodon/data-hub/v/1.0.0 |
  | 2 | `@smilodon/data-hub-vanilla` | 1.0.0 | `7553f3a2…0bbff689` | https://www.npmjs.com/package/@smilodon/data-hub-vanilla/v/1.0.0 |
  | 3 | `@smilodon/data-hub-react` | 1.0.0 | `d2157870…a383314` | https://www.npmjs.com/package/@smilodon/data-hub-react/v/1.0.0 |

  > Note: the approved `@smilodon/data-hub@1.0.0` archive is `0f310214…` (packed at `e0ad9c7`), not
  > the stale `c2bcb059…`/`de8e102e` recorded in the pre-execution plan text above; see
  > `DATA-HUB-GA-RELEASE.md` §R6.6.
- **Post-publish verification (§3.5):** grep-free isolated registry consumer — exact install,
  standalone data-hub, ESM+CJS, `tsc` Bundler resolution, Chromium worker/gated/cursor-paging,
  vanilla/react exports, sparse compat — **ALL PASS**.
- **Tags:** annotated `v1.25.0` and `data-hub-v1.0.0`, both → `4f19b3b9`, pushed.
- **GitHub Releases:** `v1.25.0` and `data-hub-v1.0.0` (Latest) —
  https://github.com/navidrezadoost/Smilodon/releases/tag/v1.25.0 ·
  https://github.com/navidrezadoost/Smilodon/releases/tag/data-hub-v1.0.0.
- **No** packages beyond the approved four were (re)published; no version was unpublished; history
  preserved.

**Result: SM-DH-GA-01 — PRODUCTION ACCEPTED, INDEPENDENTLY PUBLISHED AND CLOSED.**
