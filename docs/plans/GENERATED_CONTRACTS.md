# Generated contracts at every boundary

Issue #4. Branch `feat/generated-contracts` from `main`.

## Acceptance criteria

- Rust is the only handwritten contract. `resourcefitlens schema --contract report|api` emits JSON Schema 2020-12; `pnpm contracts:generate` writes the schemas, TypeScript types and standalone validators; `pnpm check:contracts` fails on any stale file.
- Variant and trial/group/cell outcomes are closed enums. `invalid` and `inconclusive` stay distinct from failing outcomes, and a missing state never becomes `pass`.
- Report and experiment `schemaVersion` are constants. Rust and the browser reject other versions with a message naming both versions.
- Contract objects are closed (`additionalProperties: false`). The flattened evaluated trial is closed in the schema because serde cannot deny unknown fields through `flatten`. Numeric ranges in the schema mirror the engine's existing policy, budget and metric validation; strings and arrays are bounded.
- The browser validates `/api/report`, `/api/compare` results, API error bodies and the bundled sample before use. An imported bundle is checked against the experiment contract before upload; the engine validates it again. Non-JSON or responses over 16 MiB fail with an actionable error. Contract errors are not retried.

## Approach

schemars → json-schema-to-typescript (types) + Ajv standalone (validators), shared with ModuleLens and RebuildLens through standard 1.1.0. See TOOLING.md for the comparison.

## Verification

- `cargo test` — enum and version serde tests; reports round-trip.
- `pnpm test:contracts` — bundled sample, illustrative evidence and real CLI `compare --json` validate; 20 negative report fixtures (versions, missing/unknown/nested fields, invalid enums, Infinity, negative/out-of-range/fractional/string numbers, oversized strings/arrays, malformed nesting) and out-of-range experiment bundles are rejected; report schema equals the API schema's report.
- `pnpm test:integration` — real authenticated responses satisfy their validators; the engine rejects bundle versions, unknown fields and variants with contract-valid error bodies.
- Browser journey: a format-2 bundle is rejected before any upload; an engine response outside the contract shows an error and is not rendered.

## Risks and limits

- `Option` fields are optional in generated types because the engine accepts bundles that omit them; the UI renders missing metrics as unavailable.
- Bounds are enforced by the engine's validation for inputs and by the browser for outputs. Since #5 the engine also rejects imported text over its contract bound (TRUST_HARDENING.md).
- The bundled sample is validated when the module loads; a broken sample fails the page and the contract tests rather than rendering.
