# Current implementation

The first source preview delivers evidence analysis and inspection. The full experiment-validation milestone remains incomplete until real Docker trials succeed.

## Implemented

- Rust versioned experiment contracts/JSON Schema, strict validation, explicit validity, repetition/threshold policy, paired outcomes, and a named median-of-trial-p95 statistic.
- Measured-phase target and generator resource samples from the Docker Engine stats stream (sampled peak working set, CPU utilization, throttling) and a generator-saturation validity rule. See [resource evidence](RESOURCE_EVIDENCE.md).
- One engine verdict (`verdict.outcome`/`exitCode`/`summary`) drives CLI human output, `--json`, exit codes and the UI; bundles record planned repetitions and capture completion so partial or cancelled runs cannot pass. See [outcome semantics](OUTCOMES.md) and [CI usage](CI.md).
- CLI comparison, JSON/portable HTML export, side-effect-free plan validation, an opt-in experimental Docker/k6 runner, and owned-resource cleanup.
- Experimental runner uses locally available images, immutable target IDs, bounded built-in HTTP traffic, alternating variant order, readiness, separate warmup/measurement, limit inspection, k6 summaries, final target state, partial results and an ownership ledger.
- Authenticated Host/Origin-checked loopback API. Browser evidence imports cannot execute containers or workloads.
- [Threat model](engineering/THREAT_MODEL.md) with adversarial API/CLI tests, Fetch Metadata checks, Rust-side contract text bounds, symlink-safe output writes, terminal sanitizing and redacted runner diagnostics.
- React budget table, outcome filters/search, per-version repetitions, metrics/termination evidence, policy detail, copy/export, coordinated themes and mobile layout.
- Release archives for macOS arm64 and Linux x64 (binary, UI, examples, CycloneDX inventory, checksums), a packaged smoke test in CI, and an owner-triggered draft-release workflow.
- Matching static project site, clearly illustrative sample, README identity/screenshots, contribution guidance, CI, manual engine-validation workflow and manual-only Pages publication.

## Validation and limits

Nine Rust tests and three Node integration tests pass. They cover missing evidence, policy minimums, OOM versus exit 137, enforcement/generator requirements, median semantics, both-fail behavior, API authorization/Host/Origin/body limits, portable export escaping/overwrite refusal, and experimental runner lifecycle/cleanup against a protocol double.

Three browser checks cover the matrix-to-trial journey, both themes, export, mobile, live evidence import preserving inconclusive outcomes, and the project site. Automated axe checks pass on inspected views; this is not comprehensive accessibility certification. Rust formatting/clippy, frontend type/format checks and both production builds pass.

Local browser checks used Chromium 131 in separate invocations because current Playwright browser installation was unavailable; CI uses Playwright-managed Chromium. CI outcomes are separate from local results.

**No real Docker engine was available.** Protocol doubles and illustrative sample values are not resource-enforcement or performance measurements. Peak memory, CPU/throttling, complete host/generator-utilization evidence, OOM-under-load reliability, rootless/Desktop behavior, daemon loss and crash/cancellation recovery remain unvalidated. The runner stays experimental. See [RUNNER.md](RUNNER.md).

## Next

Complete real-engine M0 with controlled fixtures before treating ResourceFitLens as a release gate. Then add stronger generator/host validity checks, peak/cgroup observations, supplied workloads, reset/support-service contracts, and crash recovery. Release archives exist (see [releasing](RELEASING.md)); publishing one remains an owner decision. No production sizing or statistical-significance claim is made.

The repository remains private. The source preview and its PR do not publish Pages.
