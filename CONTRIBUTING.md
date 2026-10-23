# Contributing to ResourceFitLens

Start with the source setup in the README. Keep the repository private during incubation. Do not enable Pages publication or add telemetry without the owner's decision.

Prefer fixtures with known ground truth and evidence-linked explanations. Never submit private source, credentials, or unreviewed build/benchmark reports. Preserve unknown and incomplete data; do not make missing evidence pass.

Run Cargo formatting, clippy, and tests; build the binary before Node integration tests; run TypeScript/format checks, both frontend builds, and Playwright for UI changes. The standard browser command uses Playwright-managed Chromium. Keep Docker engine tests separate from protocol-double tests and ordinary UI samples.

Use the generated JSON Schema to review report-format changes. After changing Rust contract types, run `cargo build --locked` and `pnpm contracts:generate`, review the schema diff and handle new or changed outcomes in the UI; `pnpm check:contracts` fails while generated files are stale. Regenerate demo reports when rules change. Do not replace actual observations with hand-authored claims. Explain what changed, how it was verified, and the relevant limits in each PR.
