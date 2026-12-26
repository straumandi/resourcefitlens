# Release/support check record

## 0.3.3 release candidate (27 December 2026)

Checked at `9c0bc08`; only this record and the date in the changelog were changed afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run. This record does not approve publication.

| Item                          | Result                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Environment                   | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                           |
| `pnpm check`                  | passed                                                                                                            |
| `pnpm check:ui`               | passed, 26 journeys                                                                                               |
| `pnpm test:visual`            | 16 views unchanged                                                                                                |
| `pnpm test:engine`            | passed                                                                                                            |
| `pnpm validate:release`       | passed with the packaged program and real Docker                                                                  |
| Clean package and smoke       | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                                  |
| `pnpm smoke:npm`              | passed with the macOS package from this archive                                                                   |
| VS Code 1.151.1               | tested with RebuildLens, which uses the same code to find the folder; here covered by `tests/mcp-folder.test.mjs` |
| Gemini CLI 0.74.1             | extension installed, connected and skill found, with the published 0.3.2                                          |
| Cursor editor                 | **not tested**; it is not installed on this computer                                                              |
| Claude plugin directory check | `claude plugin validate ./skills --profile directory --strict` reports nothing                                    |
| MCP Registry                  | `npm/server.json` accepted by `mcp-publisher validate`; not published yet                                         |
| `pnpm test:packaged-ui`       | passed, 26 journeys                                                                                               |
| Compatibility                 | the sample evidence gives exactly the same report as in the published 0.3.2 archive                               |
| `pnpm audit`                  | passed at level high                                                                                              |
| `pnpm check:security`         | not run locally; see the PR's `security` job                                                                      |
| Linux x64 archive             | not run locally; see the PR's CI                                                                                  |
| Publication                   | **Not performed**                                                                                                 |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.3.2 release candidate (26 December 2026)

Checked at `41c86cd`; only this record was added afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                                                               |
| `pnpm check`            | passed                                                                                                                                                |
| `pnpm check:ui`         | passed, 26 journeys                                                                                                                                   |
| `pnpm test:visual`      | 16 views unchanged                                                                                                                                    |
| `pnpm test:engine`      | passed                                                                                                                                                |
| `pnpm validate:release` | passed with the packaged program and real Docker                                                                                                      |
| Clean package and smoke | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                                                                      |
| `pnpm smoke:npm`        | passed with the macOS package from this archive                                                                                                       |
| Closed output           | the published 0.3.1 leaves `run` unfinished with its Docker network behind; the new program finishes, saves the result and cleans up with real Docker |
| MCP Registry            | `npm/server.json` accepted by `mcp-publisher validate`; not published yet                                                                             |
| `pnpm test:packaged-ui` | passed, 26 journeys                                                                                                                                   |
| Compatibility           | the sample evidence gives exactly the same report as in the published 0.3.1 archive                                                                   |
| `pnpm audit`            | passed at level high                                                                                                                                  |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                          |
| Linux x64 archive       | not run locally; see the PR's CI                                                                                                                      |
| Publication             | **Not performed**                                                                                                                                     |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.3.1 release candidate (26 December 2026)

Checked at `1f812aa`; only this record and a fix in the npm smoke test were added
afterwards. The tagged commit's own evidence is its
_Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                                                                           |
| `pnpm check`            | passed                                                                                                                                                            |
| `pnpm check:ui`         | passed, 26 journeys                                                                                                                                               |
| `pnpm test:visual`      | 16 views unchanged                                                                                                                                                |
| `pnpm test:engine`      | passed                                                                                                                                                            |
| `pnpm validate:release` | passed with the packaged program and real Docker                                                                                                                  |
| Clean package and smoke | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                                                                                  |
| `pnpm smoke:npm`        | passed with the macOS package from this archive                                                                                                                   |
| npm, version 0.3.0      | the nine published Lens packages are identical to the tested files; `npx @straumandi/resourcefitlens` runs on macOS arm64 and in `node:24-bookworm` for Linux x64 |
| `pnpm test:packaged-ui` | passed, 26 journeys                                                                                                                                               |
| Compatibility           | the sample evidence gives exactly the same report as in the published 0.3.0 archive                                                                               |
| `pnpm audit`            | passed at level high                                                                                                                                              |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                                      |
| Linux x64 archive       | not run locally; see the PR's CI                                                                                                                                  |
| Publication             | **Not performed**                                                                                                                                                 |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.3.0 release candidate (24 December 2026)

Checked at `b266a51`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                                                                 |
| `pnpm check`            | passed                                                                                                                                                  |
| `pnpm check:ui`         | passed, 26 journeys                                                                                                                                     |
| `pnpm test:visual`      | 14 views unchanged; the two site images changed only in the version of the download commands, both reviewed                                             |
| `pnpm test:engine`      | passed                                                                                                                                                  |
| `pnpm validate:release` | passed with the packaged program and real Docker                                                                                                        |
| Clean package and smoke | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                                                                        |
| `pnpm test:packaged-ui` | passed, 26 journeys                                                                                                                                     |
| Compatibility           | the sample evidence of the published 0.1.0, 0.1.1, 0.1.2 and 0.2.0 archives gives the same report in 0.3.0, and so does evidence from a real Docker run |
| `pnpm audit`            | passed at level high                                                                                                                                    |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                                            |
| Linux x64               | not run locally; see the PR's CI                                                                                                                        |
| Publication             | **Not performed**                                                                                                                                       |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.2.0 release candidate (24 December 2026)

Checked at `34cbea9`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                     |
| `pnpm check`            | passed                                                                                                      |
| `pnpm check:ui`         | passed, 25 journeys                                                                                         |
| `pnpm test:visual`      | 14 views unchanged; the two site images changed only in the version of the download commands, both reviewed |
| `pnpm test:engine`      | passed                                                                                                      |
| `pnpm validate:release` | passed with the packaged program and real Docker                                                            |
| Clean package and smoke | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                            |
| `pnpm test:packaged-ui` | passed, 7 journeys                                                                                          |
| Compatibility           | the sample evidence of the published 0.1.0, 0.1.1 and 0.1.2 archives gives the same report in 0.2.0         |
| `pnpm audit`            | passed at level high                                                                                        |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                |
| Linux x64               | not run locally; see the PR's CI                                                                            |
| Publication             | **Not performed**                                                                                           |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.1.2 release candidate (24 December 2026)

Checked at `2ee39da`; only this record and the two site images were added afterwards. The tagged
commit's own evidence is its _Release archives (manual)_ run. This record does not approve publication.

| Item                    | Result                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 26.15.1, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                     |
| `pnpm check`            | passed                                                                                                      |
| `pnpm check:ui`         | passed, 25 journeys                                                                                         |
| `pnpm test:visual`      | 14 views unchanged; the two site images changed only in the version of the download commands, both reviewed |
| `pnpm test:engine`      | passed                                                                                                      |
| `pnpm validate:release` | passed with the packaged program and real Docker                                                            |
| Clean package and smoke | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                            |
| `pnpm test:packaged-ui` | passed, 7 journeys                                                                                          |
| Compatibility           | the sample evidence of the published 0.1.0 and 0.1.1 archives gives the same report in 0.1.2                |
| `pnpm audit`            | passed at level high                                                                                        |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                |
| Linux x64               | not run locally; see the PR's CI                                                                            |
| Publication             | **Not performed**                                                                                           |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.1.1 release candidate (23 December 2026)

Checked at `83d7d32`, the release PR's main commit; only this record was added afterwards. The
tagged commit's own evidence is its _Release archives (manual)_ run. This record does not
approve publication.

| Item                    | Result                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Environment             | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0, Docker Desktop with Engine 29.9.2                                       |
| `pnpm check`            | passed                                                                                                                        |
| `pnpm check:ui`         | passed, 18 journeys. An earlier run at `cc83896` timed out in one of them and led to the pipe fix                             |
| `pnpm test:visual`      | at `cc83896`, whose UI is identical: 13 views unchanged; the two site images changed only in the download link, both reviewed |
| `pnpm test:engine`      | passed at `aa74508`, the pipe fix                                                                                             |
| `pnpm validate:release` | passed with the packaged program and real Docker                                                                              |
| Clean package and smoke | passed, 7 checks, `sourceDirty: false`, 149 inventory components                                                              |
| `pnpm test:packaged-ui` | passed, 7 journeys                                                                                                            |
| `pnpm audit`            | passed at level high                                                                                                          |
| `pnpm check:security`   | not run locally; see the PR's `security` job                                                                                  |
| Linux x64               | not run locally; see the PR's CI                                                                                              |
| Publication             | **Not performed**                                                                                                             |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental.

## 0.1.0 release candidate (22 December 2026)

Checked at `6893cc5`, the release PR's main commit; only this record was added afterwards. The
tagged commit's own evidence is its _Release archives (manual)_ run. This record does not
approve publication.

| Item                        | Result                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Environment                 | macOS arm64, Rust 1.99.1, Node 22.21.0, pnpm 11.25.0                                                |
| `pnpm check`                | passed                                                                                              |
| `pnpm check:ui`             | passed, 18 journeys                                                                                 |
| `pnpm test:visual`          | baselines updated; only the two site images changed, both reviewed                                  |
| Clean package and smoke     | passed, 6 checks, `sourceDirty: false`, 127 inventory components                                    |
| `pnpm test:packaged-ui`     | passed, 7 journeys                                                                                  |
| `pnpm audit`                | passed at level high                                                                                |
| Secret scan of full history | passed, Gitleaks 8.30.1, 188 commits on all refs before this PR                                     |
| `pnpm check:security`       | not run locally; see the PR's `security` job                                                        |
| Linux x64                   | not run locally; see the PR's CI                                                                    |
| macOS Gatekeeper            | browser-downloaded archives are blocked until the documented `xattr` step; `curl` downloads are not |
| Private security reporting  | **not verified**; possible only after the repository is public                                      |
| Publication                 | **Not performed**                                                                                   |

Known limitations: archives are not signed or notarized. The Docker/k6 runner is experimental. Real-engine runs were not repeated for this documentation and site change; see [release validation](RELEASE_VALIDATION.md).

## Earlier record (October 2026)

Date: 25 October 2026. Base: origin/main at 16eeb0c. Issue #15 documentation PR;
this is a check record, not approval to release, publish Pages or change visibility.

Observed remotely: repository private, MIT license reported, no GitHub releases
listed. The main Engineering quality run 39959217985 succeeded on 23 October 2026;
its Linux baseline/browser/security/engine/package jobs are evidence for that
commit, not this docs branch. This branch was re-based on origin/main at 49695e6,
which includes the Docker preflight/identity (#34), outcome semantics (#35) and
resource evidence (#36) work; their CI results belong to those PRs and to this
PR's own run, not to the 23 October run above.

| Item                    | Local check / remaining gate                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust                    | pinned 1.99.1; locked Cargo graph                                                                                                                                                        |
| JS                      | pnpm 11.25.0, Node 26.3.0 local; locked dependencies                                                                                                                                     |
| UI                      | React 19.3.1, Vite 7.3.7, Playwright 1.64.1, axe 4.14.0                                                                                                                                  |
| Fixture                 | fixtures/http/server.mjs + Dockerfile at base 16eeb0c; built-in HTTP plan schema 1; k6 1.0.0                                                                                             |
| Platforms               | local macOS arm64; Linux x64/glibc 2.39+ requires this branch's CI; no other platform claim                                                                                              |
| Packaged first use      | run package/smoke and independent review; append exact results before handoff                                                                                                            |
| Private security intake | **Blocked:** owner API check for private-vulnerability-reporting returned 404; no public profile reporting email. Owner must choose/verify receipt through a private route before launch |
| Publication             | **Not performed:** no release/Pages/visibility changes authorized by this work                                                                                                           |
| Performance validity    | **Not claimed:** illustrative sample and protocol doubles are not measurements; broader real-engine release gates remain                                                                 |

MIT owner notice remains unchanged. [Third-party notices](THIRD_PARTY_NOTICES.md)
retain the Octicons attribution. The generated archive includes CycloneDX component
inventory and notices; license metadata is reviewed as declared metadata, not a
legal clearance or proof that every transitive notice is bundled. External fixture
container images have their own licenses and are not redistributed in the archive.
Asset attribution is recorded in [the license review](LICENSE_REVIEW.md).

Before public launch: verify the private intake from another account, inspect
both platform artifacts/checksums/inventories, perform the remaining real-engine
release matrix, refresh this record for the final commit, and have Andi approve
the release/site/visibility separately. Do not use this file to waive CI.

Local results for this docs branch: pnpm check passed (including three doc/link/
form regressions), pnpm check:ui passed10 journeys, and pnpm package plus
pnpm smoke:package passed six extracted-install checks. The independent
[first-use review](FIRST_USE_REVIEW.md) resolved a real archive help/link defect;
packaging now includes linked docs/assets/policies and tests their presence.
Local pnpm check:security is blocked at missing actionlint (ENOENT); subsequent
scanners did not run. No new local Docker measurement was needed for documentation,
and this branch's broad packaging/shared-tooling CI engine gate remains required.
Linux x64 and final security results must be read from this branch's actual CI.
