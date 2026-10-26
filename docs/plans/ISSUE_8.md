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

## Integration with merged recovery fixes — 26 October 2026

Acceptance: merge current main into #40 without dropping durable output writes, cancellation checkpoint failure cleanup, atomic fake-state publication, detached-client cleanup, or workload identity and measured-only counters. Keep history intact and merge only the tested head after required CI passes.

Approach: merge main (5e5949b, includes #39) into the existing feature branch; retain both `cp` for workload fixtures and `mkdir` for checkpoint-failure fault injection in the engine test. Review automatically merged runner, threat model and fake Docker changes, run baseline, browser and real-engine checks, and obtain a separate semantic review. No schema shape conflicts occurred; check generated-contract drift normally.

Risk: the workload and recovery paths share runner and protocol-double code; a conflict-free textual merge alone does not prove phase metrics or ownership cleanup. Verification results are recorded below before pushing.

Separate review found two workload boundary issues before merge: Rust did not enforce the already-published workload identity bounds, and preview/docs incorrectly implied network isolation. The import boundary now enforces the existing text, digest-length, byte, rate and duration constraints, with CLI/browser parity tests at valid limits and 12 invalid mutations. Preview and docs explicitly state outbound access is unrestricted; runtime networking is unchanged.

Verification on the integrated code: `pnpm install --frozen-lockfile` passed; `pnpm check` passed (39 Rust, 30 contract, 27 integration tests, drift checks and production builds); `pnpm check:ui` passed 11/11 (both themes, keyboard, responsive layouts and axe); `pnpm test:engine` passed both journeys (five recovery/fault-injection scenarios, valid workload measured-only counters, broken workload cleanup). The engine/browser journeys preceded the final boundary/warning change; the final baseline exercises that change, and CI rechecks the final commit. Separate review reports no remaining actionable issues. Local `pnpm check:security` is blocked at missing actionlint; GitHub security and engine checks must pass before merging. Remaining limits include conservative script text matching, unrestricted outbound traffic, no real daemon restart/power-loss injection, and the experimental runner status.
