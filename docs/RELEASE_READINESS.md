# v0.1 release readiness and owner publication sequence (#18)

## Launch record - 0.1.0

ResourceFitLens 0.1.0 is public. Everything below this section is the dated preparation record, kept for history; statements there about a private repository, a blocked security route or pending steps are superseded.

- **Tag and builds:** `v0.1.0` points to `3a0b853`. The [dry run](https://github.com/straumandi/resourcefitlens/actions/runs/51077304602) and the [release run](https://github.com/straumandi/resourcefitlens/actions/runs/51078204051) passed the package smoke tests on macOS arm64 and Linux x64. The extracted release archives were identical to the inspected dry-run archives.
- **Secret scan:** pinned Gitleaks 8.30.1 found no leaks in 191 commits across every ref, including merge commits and pull request refs, after tagging. The release archives and CI logs were clean. In issue and pull request text it flagged only commit hashes in Dependabot changelog links.
- **Visibility:** public since 23 December 2026. Private vulnerability reporting is enabled and the CI of all external contributors needs approval. No test report from a second account was sent.
- **Release and site:** published on 23 December 2026: [release](https://github.com/straumandi/resourcefitlens/releases/tag/v0.1.0), [site](https://straumandi.github.io/resourcefitlens/) ([Pages run](https://github.com/straumandi/resourcefitlens/actions/runs/51220413548)).
- **Public smoke:** signed-out downloads of both archives matched their checksums and the inspected files. `--version` ran on macOS arm64 and in an Ubuntu 24.04 x64 container; `demo` served the inspector on macOS. The live site loaded without failed requests and its links resolved. Phone width and both themes were not rechecked on the live site.

## Current candidate preparation - 15 November 2026

Based on main `41337b3`; the PR records the final tested head and fresh CI. Launch acceptance #11, #13, #14 and #17 remains open alongside #18/#20. Existing merged implementations and smoke results do not close the real-engine, packaged-browser and controlled-host acceptance gaps.

- Full fetched history: pinned Gitleaks 8.30.1 scanned 99 commits with `git --log-opts=--all --redact` and found no leaks. This covers fetched refs at this audit time, not future commits, unfetched refs or third-party services. The PR security workflow scans the current source tree; repeat the full-history audit on the final publication refs.
- Package acceptance now checks **both** archive and inventory checksums, exact embedded/sidecar inventory bytes, product/version and source provenance, and every shipped file for this builder's checkout/home paths.
- Inventory properties `sourceCommit`, `sourceTree` and `sourceDirty` identify the source base and whether local changes were present. A dirty build is development evidence; the owner must use a clean reviewed commit for publication. Checksums and this metadata are not signatures or third-party attestations.
- Repository settings were read, not changed: private, no Pages site, no topics. History rewriting, private security-intake verification, visibility, release publication and Pages remain owner-operated steps. The prior owner decision about author e-mail is preserved; no history was rewritten.
- Final native archive, browser and CI evidence is linked in the PR and the [candidate plan](plans/V01_RELEASE_CANDIDATE.md). An unrun or failed check is still a blocker.
- **22 November 2026 update:** merged `main` (`a10a65d`), calibrated the Node CPU-quota fixtures with `process.cpuUsage()` and `0.25` vs `1 CPU` budgets (compatible with 2-CPU Linux runners and macOS without relaxing SLOs), and fixed early-exit target-sampling classification in `runner.rs` with unit tests. All local macOS arm64 checks (`pnpm check`, `pnpm test:validation` 8/8, `pnpm validate:release` 8/8, `pnpm check:ui` 18/18, `pnpm test:packaged-ui` 7/7, `pnpm test:release-browser` 2/2) passed; native Linux `linux-release` CI runs on PR #71. Controlled measurement-host claims and owner publication steps remain open, and the runner remains experimental.
- **21 December 2026 update:** the native Linux x64 `linux-release` job passed on `c518c1c` ([run 45037795880](https://github.com/straumandi/resourcefitlens/actions/runs/45037795880)): controlled corpus, packaged two-language campaign and packaged browser with real Docker and k6. Advisories published after 22 November then made `main` fail its own `security` gate; the [security update](plans/DEPENDENCY_REVIEW_20261221.md) must merge before the release. Earlier results describe the older dependency set, so the PR's fresh CI is the evidence for the updated one. Controlled measurement-host claims remain open and the runner remains experimental.
- **22 December 2026 owner decision:** v0.1 launches with the runner labelled experimental. The remaining work in #11 (controlled hosts), #13 (in-browser plan authoring) and #17 no longer blocks v0.1 and stays open as follow-up. The README and [release notes draft](release-notes/v0.1.0.md) say what is proven and why the label stays. This does not approve merging, tagging, publishing or changing visibility.
- **22 December 2026 owner decisions:** keep the existing repository and its full history, and leave the institutional author e-mail in old commits. This replaces the 3 November decision to rewrite authorship; no history is rewritten. Pinned Gitleaks 8.30.1 over mirror clones with every ref, including pull request refs, found no leaks in 188 commits on 22 December with `main` at `70ffa49`. Repeat it after this PR merges, right before the visibility change.
- **0.1.0 release PR:** the documents and site in the tagged commit describe the published release. They are accurate once the repository is public, private vulnerability reporting is enabled and the draft release is published, so do those together, in the order below. The PR does not tag, publish or change visibility.

## Earlier preparation record

The following dated audit is retained for history; its open-issue counts, versions and pending scans are **not** the current candidate verdict. Use the current section and final PR evidence above.

Prepared 26 October 2026 on `main` at `39f4be5`, whose Engineering quality run
[40251529540](https://github.com/straumandi/resourcefitlens/actions/runs/40251529540)
succeeded. This record prepares publication. **It does not authorize it.** No
visibility, release, package or Pages change was made. Every step in
[the owner sequence](#owner-operated-sequence) waits for Andi's explicit decision.

## Readiness at a glance

| Area                    | State                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch issues           | **Not ready.** Checked 3 November 2026. Implementation for #11, #13, #14 and #17 merged (PRs #49, #50, #52, #55); those issues stay open until the post-merge measurement campaigns confirm them. #12 is closed |
| Required PR gate        | Ruleset "Protect main" active: PR required, `quality-gate` check required, review threads resolved, no deletion or force push                                                                                   |
| Secrets in history      | None found by pattern scan; full `gitleaks git` history scan **pending** (see below)                                                                                                                            |
| Personal data           | **Owner decision:** an institutional e-mail address is the author of 28 commits                                                                                                                                 |
| Release artifacts       | macOS arm64 archive audited: no build-machine paths, credentials or session tokens; Linux x64 must be inspected from the release dry run                                                                        |
| Static site             | Illustrative sample only, `/resourcefitlens/` base path, one origin and no API calls (tested)                                                                                                                   |
| Private security intake | **Blocked:** private-vulnerability-reporting API returns 404; no route verified ([SECURITY.md](../SECURITY.md))                                                                                                 |
| Pages capability        | **Unconfirmed:** no Pages site exists and the account plan is not visible to the API token; private-repository Pages needs a paid plan                                                                          |
| Runner claims           | The Docker runner stays **experimental** until #11 and #17 evidence exists; illustrative data and protocol doubles are not measurements                                                                         |

## Audit: repository history

Method: `git log --all -p` over all 63 commits on every fetched ref, searched for
GitHub/npm/Slack/OpenAI/AWS token formats, private-key headers, bearer and session
credentials, absolute home paths and e-mail addresses.

- **Credentials:** none found. **Paths:** only the synthetic home directories used by the
  redaction tests.
- **Author identities:** 22 commits use the GitHub no-reply address, 9 are Dependabot,
  4 are an agent identity, and **28 use an institutional e-mail address**, including
  new commits, because the local git identity still uses it. Publishing the
  repository publishes these addresses. Accept it or rewrite authorship before the
  visibility change (a rewrite changes commit IDs and merged-PR history), and switch
  to the no-reply address for future commits.
- **Captured evidence:** `docs/evidence/*.json` record engine versions, phases and
  outcomes from local Docker Desktop runs with temporary paths replaced; no image
  names from private registries, host names or credentials.
- **Limitation:** CI's `gitleaks dir` scans the current tree, not history. Run
  `gitleaks git --redact` (pinned 8.30.1) over the full history before the visibility
  change; rotate any real secret rather than only deleting it.

## Audit: release artifacts

`pnpm package` + `pnpm smoke:package` on macOS 27 arm64: 66 files, 6 smoke checks
passed. Every extracted file was searched for the build checkout, home directory,
credentials and session tokens: none found. Docker, k6 and fixture images are not
shipped; they are provisioned by the user. Archives are not code-signed or notarized;
provenance is SHA256SUMS plus the CycloneDX inventory (126 components).

## Release candidate versus published scope

Scope: [compatibility](COMPATIBILITY.md), [status](STATUS.md) and
[runner](RUNNER.md). Evidence analysis, export and the inspector are the stable core;
`plan` is side-effect free; `run --trust` is an experimental local Docker/k6 runner for
one HTTP target. Not in scope and stated as such: production sizing recommendations,
statistical significance, supporting services, rootless/remote engines, Windows, npm
or crates. The [release check record](RELEASE_CHECK_RECORD.md) needs a new section for
the tagged commit with its CI runs (including the engine job) and both platforms'
smoke results.

## Prepared materials

- **Release notes:** the `Unreleased` section of [CHANGELOG.md](../CHANGELOG.md) is the
  draft. Lead with the user journey: compare baseline and candidate under explicit
  memory/CPU budgets and see which budgets regress, with every decision traced to
  per-trial evidence; keep the runner's experimental label.
- **Repository description (current, accurate):** "Check whether your next release needs
  more RAM or CPU. Reproducible resource-budget comparisons."
- **Proposed topics:** `docker`, `k6`, `performance-testing`, `capacity-planning`,
  `developer-tools`, `rust`, `cli`. Not applied; changing repository settings is the
  owner's action.
- **Package metadata:** `Cargo.toml` now names the repository; license MIT; version 0.1.0.
- **Screenshots:** `assets/inspector-preview.webp` and `site-preview.webp`, from the
  illustrative sample.
- **Concise demo:** `bin/resourcefitlens demo`. Core concept in one line: the same
  service is run at each budget for baseline and candidate; a cell regresses only when
  the baseline passed and the candidate failed with valid evidence on both sides.

## Owner-operated sequence

Each step needs Andi's explicit go-ahead. Stop at the first failure.

1. **Finish the open launch issues** listed above, or record an explicit scope decision.
2. **Prerequisites (owner decisions of 3 November 2026):** security route: GitHub
   private vulnerability reporting, enabled and verified in step 7; author e-mail:
   kept as is, no rewrite (22 December 2026);
   site: GitHub Pages, published only after the repository is public (step 9).
3. **History scan** with `gitleaks git --redact`; rotate anything real.
4. **Release PR** per [releasing](RELEASING.md#release-procedure-owner): version,
   changelog, release check record section; merge through the gate.
5. **Tag and dry run:** tag `v0.1.0`, run _Release archives (manual)_ with `publish`
   unchecked, inspect both artifacts (contents, inventories, checksums, smoke logs) and
   repeat the path/secret scan on the Linux archive.
6. **Draft release:** run it again with `publish` checked and review the draft.
7. **Visibility:** change the repository to public; confirm description and topics. Do
   not change visibility to work around a Pages limitation.
   Then enable private vulnerability reporting (Settings → Security) and send a test
   report from a second account; record receipt in SECURITY.md before announcing.
8. **Publish the release.**
9. **Pages:** select GitHub Actions as the source and run the manual site workflow with
   `publish_site=true` ([publishing](PUBLISHING.md)).
10. **Post-publication smoke:** from a clean machine and a signed-out browser, download
    both archives, verify `SHA256SUMS`, follow the README archive steps (the bundled
    illustrative `compare` exits 1 by design: it shows regressions), and check the Pages
    URL, `/resourcefitlens/` assets, links, both themes and a phone width. Attach the
    results to #18 and #20.

### Rollback

- Draft release: delete it. Published release with a defect: return it to draft or
  delete it and publish a patch version; never replace assets or move a published tag.
- Pages: disable it or re-run the workflow from the previous good commit.
- Visibility: switching back to private does not recall clones, forks, caches or search
  indexes. Treat anything published as public permanently and rotate exposed secrets.
