# License and attribution review

The owner's MIT choice and LICENSE notice (2026 Andreas Armanious) are unchanged.
This inventory describes observed repository/package metadata; it is not legal
advice or a claim of complete compliance clearance.

| Content                                                             | Observed provenance / handling                                                                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application source and original vector logo/banner                  | Repository MIT notice; assets/logo.svg and assets/banner.svg are source-controlled vectors. No external stock-art source is claimed                    |
| README inspector/site webp captures                                 | Screenshots of the project UI with illustrative sample data; keep alt text describing the evidence, not claiming measurements                          |
| Creator GitHub mark                                                 | Primer Octicons MIT source blob and full notice in THIRD_PARTY_NOTICES.md                                                                              |
| React/Radix/TanStack/Lucide/Tailwind/Vite and other JS dependencies | Locked npm metadata and archive CycloneDX inventory identify components; their declared license fields are not a substitute for required license texts |
| Rust crates                                                         | Locked Cargo metadata contributes to the archive inventory; inspect licenses for the exact archive graph before publication                            |
| HTTP fixture                                                        | Small repository-authored server under repository MIT; container base image is separately provisioned, not included in the release archive             |
| Docker/k6 images                                                    | External reviewed images execute only with trust; their licenses are not relicensed by this project and they are not shipped in the archive            |

The existing notice file names the embedded Octicons source. Packaging does not
currently prove that every transitive Rust/UI dependency license text is bundled.
That is an explicit owner release-review gate: inspect the generated SBOM, declared
licenses, bundled distribution and required notices for the final artifact. Do
not silently add an arbitrary allowlist or change the owner's license to make
that check appear complete. No dependency or image was changed for this docs task.
