# Release/support check record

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
