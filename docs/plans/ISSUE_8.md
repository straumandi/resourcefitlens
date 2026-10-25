# User-supplied k6 workloads (#8)

Acceptance: documented contract (imports, exports, target injection, setup/teardown/reset,
phase tags, summary ownership); plan-time validation with identity/hash, bounded totals and
risks before consent; the same versioned workload against both variants with readiness and
warmup kept out of measured summaries; bounded bytes, dependencies, logs and time; clear
failure for unsupported imports, hardcoded targets and incompatible exports; execution only
through the controlled runner; identity recorded in every run; built-in example retained.

Approach: `workload.rs` locates the script beside the plan, validates it conservatively,
hashes it (sha2, RustCrypto, MIT/Apache) and composes the module sent to k6 by appending
runner-owned `options` (constant-arrival-rate scenario `measured`, thresholds that create
`scenario:measured` submetrics) and `handleSummary`. Real k6 1.0.0 was probed first: with 7
setup, 20 measured and 1 teardown requests, totals were 28 and the submetric 20. The runner
reads only submetrics for every measured run (built-in too), uses measured iterations for the
generator completion rule, injects `TARGET` via `-e`, and records `workloadIdentity` in the
experiment contract (optional, so earlier bundles still parse).

Risks: text validation, not a parser; scripts are code even in a capability-free container;
stateful targets need a reset contract that does not exist yet; Linux real-engine evidence
comes from CI.

Verification: `cargo test` (contract rules, path containment, composition); `node --test
tests/workloads.test.mjs`; `pnpm test:engine` (example workload: 42 measured requests = 21
iterations × 2, setup excluded; a load-time exception fails the trial with the k6 diagnostic
and leaves no resources); CI `engine` job runs the example plan; `pnpm check`; `pnpm check:ui`.
