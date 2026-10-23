# Trust, input-boundary and export-privacy hardening

Issue #5. Branch `fix/trust-boundary-hardening` from `main`.

## Acceptance criteria

- A concise threat model covers the local session, executable workloads, imported evidence, filesystem writes, browser bootstrap and exports: [THREAT_MODEL.md](../engineering/THREAT_MODEL.md).
- Regression tests cover same-length/missing-scheme credentials, cross-site `Sec-Fetch-Site`, sibling-port and `null` origins, malformed/wrong-type/oversized/unknown-field/over-long evidence, inert imported markup, terminal injection through evidence, planted symlinks at export and ledger paths, unavailable Docker and missing UI assets.
- Rust enforces the report contract's text bounds on imported evidence (previously only the browser did), using the same constants as the schema annotations.
- Runner diagnostics redact secret-named environment values and the home directory.
- Imports stay analysis-only; no new execution endpoint.
- Property tests protect the evidence parser, sanitizer and redaction invariants.

## Findings fixed

- `/api/compare` returned axum plain text for malformed or wrong-type bodies; the browser could not show the reason.
- Imported text over the contract bound passed the Rust engine, so a CLI `compare --open` session served a report the browser then rejected.
- The run output and the ledger temp file were written with `fs::write`, which follows a planted symlink and replaces existing files.
- Terminal output kept Unicode bidirectional overrides; the plan name was not validated before a run.

## Verification

- `cargo test`: bounds, schema agreement, constant-time comparison, sanitizer, redaction; proptest over single-field mutations of the real fixture plus sanitizer/redaction invariants.
- `pnpm test:integration`: existing integration plus `tests/trust.test.mjs` against the real binary and the Docker protocol double.
- `pnpm check:ui`: existing export preview and import journeys.

## Tool decision: proptest

proptest is added as a Rust dev-dependency for the evidence-parser, sanitizer and redaction invariants: it generates structured mutations and shrinks a failure to a minimal input. quickcheck has weaker string strategies and shrinking; cargo-fuzz needs nightly and a separate harness; bolero adds more machinery than these pure functions need. It does not ship in the binary. TOOLING.md is a shared, hash-checked standard, so this record stays here until a coordinated standard update adds the row in all three repositories.

## Remaining

Real-engine validation (#11), cancellation/daemon-loss ownership (#9), supplied k6 scripts (#8) and run APIs (#12) must extend the threat model when they land.
