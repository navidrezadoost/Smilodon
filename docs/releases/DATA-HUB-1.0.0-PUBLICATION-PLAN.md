# Data Hub 1.0.0 — Publication Plan (HELD)

Status: **PUBLICATION HELD — DO NOT EXECUTE UNTIL THE RELEASE GATE IS SATISFIED.**

Directive: **SM-DH-GA-01-R3**, workstream **§9**. This document records the *exact* ordered
publication sequence and the tag / GitHub Release plan for the Data Hub 1.0.0 family. It
deliberately does **not** publish anything and does **not** create any tag or GitHub Release; it
is the script to run only after the Technical Lead accepts the consolidated settlement candidate
and the release gate below is cleared.

> Companion: [`docs/releases/DATA-HUB-GA-RELEASE.md`](./DATA-HUB-GA-RELEASE.md) §12 (publication
> gate) and §13 (procedure summary). This file expands §9 of the directive into an executable plan.

---

## 1. What is (not) being released

| Package | Version | Role | npm state |
| --- | ---: | --- | --- |
| `@smilodon/data-hub` | `1.0.0` | Core data layer (IndexedDB, worker, sync, GC, sparse) | **not published** (`npm view @smilodon/data-hub@1.0.0` → 404) |
| `@smilodon/data-hub-vanilla` | `1.0.0` | Vanilla adapter | **not published** |
| `@smilodon/data-hub-react` | `1.0.0` | React adapter | **not published** |

All three publish to **public npm** (`publishConfig.access: public`,
`registry: https://registry.npmjs.org/`). Peer ranges are intentionally `^1.0.0` for
`@smilodon/data-hub` so the adapters resolve the first stable line.

---

## 2. Preconditions (release gate) — all must be TRUE

Do not publish until **every** box is checked and the Technical Lead has accepted the candidate.

- [ ] Technical Lead **accepts the consolidated settlement candidate** (the draft settlement PR).
- [ ] The settlement PR is **merged by the owner** (not self-merged).
- [ ] A green `Data Hub` hosted workflow run exists for the merged settlement commit (directive §7).
- [ ] Compatibility contract (§4) qualified against the exact published Core/adapter tarballs.
- [ ] Packed-artifact qualification (§5) passes from production bundles; NodeNext `.d.ts`
      extensionless-import defect fixed (or documented as the accepted contract).
- [ ] Canonical README (§6) complete and its examples typechecked + executed.
- [ ] **Final archive integrity re-established AFTER inputs are frozen** (§5.3): build once, pack
      once, record fresh SHA-256/SHA-512 + `integrity`, inventory, sizes, provenance. Do **not**
      reuse historical hashes; do **not** overwrite published versions.
- [ ] Registry availability confirmed (`npm view <pkg>@1.0.0` still 404) and a `npm publish --dry-run`
      succeeds for each tarball.

---

## 3. Ordered publication sequence

Publish **strictly in this order** — the adapters declare `@smilodon/data-hub ^1.0.0` as a peer, so
the core must exist on the registry first.

### Step 1 — `@smilodon/data-hub@1.0.0`

```
# from the repo root at the owner-merged settlement commit
npm publish ./smilodon-data-hub-1.0.0.tgz --access public --provenance
# verify
npm view @smilodon/data-hub@1.0.0 version dist.integrity dist.tarball
```

### Step 2 — `@smilodon/data-hub-vanilla@1.0.0`

```
npm publish ./smilodon-data-hub-vanilla-1.0.0.tgz --access public --provenance
npm view @smilodon/data-hub-vanilla@1.0.0 version dist.integrity peerDependencies
```

### Step 3 — `@smilodon/data-hub-react@1.0.0`

```
npm publish ./smilodon-data-hub-react-1.0.0.tgz --access public --provenance
npm view @smilodon/data-hub-react@1.0.0 version dist.integrity peerDependencies
```

> If the owner's release tooling differs (e.g. `lerna`/`changesets`, or publishing from each
> `packages/*` directory), preserve the same **order** (core → vanilla → react) and the same
> `--access public` + provenance flags. Publish from the final packed tarballs, not a rebuilt tree,
> so the recorded integrity matches what was qualified.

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
| `data-hub-v1.0.0` | owner-merged settlement commit | the three `1.0.0` packages | `@smilodon/data-hub 1.0.0 + data-hub-vanilla 1.0.0 + data-hub-react 1.0.0` |

Create the tag **only after** the GitHub Release body is drafted and all three publishes succeed:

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
  2. **Packages & install** — the three names + versions and the install order (core first).
  3. **Compatibility** — exact qualified peer versions (from §4 of the settlement work):
     `@smilodon/vanilla ^1.13.0`, `@smilodon/react ^1.16.0`, `react >=16.8.0`, and the qualified
     `@smilodon/core` line for workers/sparse.
  4. **Integrity** — SHA-256 / SHA-512 + `integrity` for each tarball (from §5.3), and the registry
     `dist.integrity` confirmed post-publish.
  5. **Qualification summary** — unit (608), react (22), vanilla (28), D1 9/9 × Chromium/Firefox/WebKit,
     §3 runtime evidence (Chromium + Firefox; WebKit environment-limited), H.2G.16 PASS.
  6. **Upgrade / migration** — first release; no prior version to migrate from. Link the canonical
     `packages/data-hub/README.md` (and its version-specific absolute URLs on the registry).
  7. **Known limitations** — NodeNext `.d.ts` (supported contract Bundler/Node10), any §4/§5 items
     recorded at freeze time.

Create with the GitHub CLI once the tag exists:

```
gh release create data-hub-v1.0.0 \
  --title "Smilodon Data Hub 1.0.0 — Initial GA (@smilodon/data-hub / -vanilla / -react)" \
  --notes-file docs/releases/DATA-HUB-1.0.0-GITHUB-RELEASE.md \
  --verify-tag
```

(Author `DATA-HUB-1.0.0-GITHUB-RELEASE.md` at freeze time from the sections above; it is **not**
created now.)

---

## 6. Rollback / hold conditions

- If any post-publish verification (§3.5) fails: **stop**, do not publish the remaining packages,
  and do not publish the GitHub Release. npm does not allow republishing an existing version, so a
  defect requires a **new patch version** (`1.0.1`) — never `npm unpublish` a live version.
- If the owner rejects the candidate after this plan is written but before publish: nothing to undo
  (nothing published, no tag, no release).
- Never force-push, reset, or rewrite the merge (`5e61e3f`) or the settlement history.

---

## 7. Explicit non-actions (while HELD)

This document authorizes **nothing** yet. While HELD:

- No `npm publish`, no `npm publish --dry-run` against a real registry token.
- No `git tag`, no `git push --tags`, no `gh release create`.
- No self-merge of the settlement PR.

Publication becomes authorized only when §2 is fully satisfied and the Technical Lead gives the
go-ahead.
