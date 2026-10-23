# Engineering baseline validation — 17 October 2026

This change is stacked on the unmerged preview PR #1. It does not merge that preview, publish Pages, release packages, or change repository visibility.

## Acceptance and local evidence

| Check                          | Result                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared agent contract/configs  | Same version and byte-identical common files across all three repositories; local policy check passed                                                   |
| Policy/schema negative checks  | Deliberate config and report-schema drift each failed as expected; original files restored                                                              |
| Gate decision table            | Passed; required failed, cancelled, skipped, missing and ambiguous results are rejected                                                                 |
| Formatting, Oxlint, strict tsc | Passed with Oxfmt 0.73.0, Oxlint 1.88.0, tsgolint 7.0.2004 and TypeScript 5.9.3                                                                         |
| Rust baseline                  | rustfmt, all-target/all-feature Clippy with denied warnings, 9 Rust tests, locked build passed on Rust 1.99.1                                           |
| Rust JSON Schema               | Fresh schema matches committed schema                                                                                                                   |
| Production builds              | App and project site passed                                                                                                                             |
| Integration                    | Existing real API/export checks passed; see project-specific notes                                                                                      |
| Browser journeys               | 3 journeys passed individually with Playwright 1.64.1 driving Chromium 134.0.6998.35; relevant themes, keyboard/mobile and axe checks exercised         |
| Security                       | Pinned actionlint 1.7.12, zizmor 1.31.1 offline, Gitleaks 8.30.1 source/history scans, pnpm high/critical audit and cargo-deny 0.20.2 advisories passed |

## Limits and reproduction

The standard Playwright Chromium download returned empty/invalid archives locally. An initial multi-test ModuleLens run on the older single-process browser had three browser-context closure failures; all six journeys then passed in separate invocations, which avoid that runtime limitation. This is supplemental local browser evidence. CI retains the standard browser install and full suite; no retries or test skips were introduced.

Use the pinned pnpm/Node and Rust toolchains, then `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm exec playwright install --with-deps chromium`, and `pnpm check:ui`. Install security binaries with `node tools/install-security.mjs`, add `.tools/bin` to PATH, then run `pnpm check:security`.

The CI workflow defines the stable final `quality-gate`. Server-side required checks and main-branch protections are not configured by this change. The current GitHub connector does not provide administrative writes. Andi's owner merge decision is retained; policy hashes are drift detectors, not tamper-proof controls.

Frontend report types were handwritten at this baseline; docs/plans/GENERATED_CONTRACTS.md records the generated contracts that replace them. Current screenshots support human review; golden visual comparisons remain follow-up work. Do not call this baseline proof of complete correctness.

Project checks: four gate/classification tests and three API/export/protocol tests passed. CI previously tested the API before building its required web assets; the shared runner now builds first. No Docker engine is available locally. The new risk-triggered real-engine smoke must provide CI evidence; existing fake-Docker tests do not prove enforcement. Full OOM-under-load, cancellation and recovery validation remain release gates and the runner stays experimental.
