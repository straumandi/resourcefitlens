# Contributing to ResourceFitLens

Start with the source setup in the README. Keep the repository private during incubation. Do not enable Pages publication or add telemetry without the owner's decision.

Prefer fixtures with known ground truth and evidence-linked explanations. Never submit private source, credentials, or unreviewed build/benchmark reports. Preserve unknown and incomplete data; do not make missing evidence pass.

Run Cargo formatting, clippy, and tests; build the binary before Node integration tests; run TypeScript/format checks, both frontend builds, and Playwright for UI changes. The standard browser command uses Playwright-managed Chromium. Keep Docker engine tests separate from protocol-double tests and ordinary UI samples.

Use the generated JSON Schema to review report-format changes. After changing Rust contract types, run `cargo build --locked` and `pnpm contracts:generate`, review the schema diff and handle new or changed outcomes in the UI; `pnpm check:contracts` fails while generated files are stale. Regenerate demo reports when rules change. Do not replace actual observations with hand-authored claims. Explain what changed, how it was verified, and the relevant limits in each PR.

## Reproduce the contributor checks

Use Rust 1.99.1 from rust-toolchain.toml, pnpm 11.25.0 and Node 22.16+ (exact local check versions are recorded in docs/RELEASE_CHECK_RECORD.md).

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check
pnpm check:ui
pnpm check:security
pnpm package
pnpm smoke:package
```

The baseline builds Rust and the web UI before integration tests. Browser tests require that build; do not run them early against missing assets or reuse another checkout's server. Security tools are separately pinned in tools/security-tools.json; a missing scanner is blocked, not a clean scan (see docs/engineering/TOOLING.md). Docker changes require the real-engine job in addition to protocol doubles.

Read AGENTS.md, docs/engineering/STANDARD.md and docs/engineering/PROJECT.md. Make a feature branch with one purpose, record substantial plans in docs/plans, preserve unrelated work, and file a draft PR with acceptance criteria and check results (passed/failed/blocked/not run). Andi merges. Never waive failures, enable auto-merge or publish as a side effect.

Use synthetic fixtures and the issue forms. Review reports for image/host names, credentials, source and personal paths. Follow [conduct](CODE_OF_CONDUCT.md), [support](SUPPORT.md) and [security status](SECURITY.md); no response-time guarantee or unverified private address is implied.

## Speed and resource use

Slow or resource-hungry tests, tools, packages and CI jobs are defects. If you notice one, measure it and fix it in your change or a linked follow-up PR, and record before/after timings. Clean up every container, server and process you start, including on timeout and interrupt. Never trade correctness, coverage or required checks for speed. See [the engineering standard](docs/engineering/STANDARD.md#speed-and-resource-use).
