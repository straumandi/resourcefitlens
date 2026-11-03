![ResourceFitLens — Ship the change. Know its limits.](assets/banner.svg)

<p align="center"><strong>Check what changes under your resource budget.</strong><br/>A Rust comparison engine and local browser inspector for before/after release experiments.</p>

<p align="center"><a href="#get-started">Get started</a> · <a href="docs/STATUS.md">What works</a> · <a href="docs/RUNNER.md">Experimental runner</a> · <a href="docs/IMPLEMENTATION_PLAN.md">Full roadmap</a></p>

> **Packaged preview; no published release yet.** Self-contained macOS arm64 and Linux x64 archives can be built from this checkout or obtained from a reviewed CI run by a collaborator. Analysis/exports/inspector work without Docker; the opt-in Docker/k6 runner remains experimental, and only a limited Docker Desktop arm64 preflight/identity smoke is recorded. The sample is illustrative. [Current checks and release gates](docs/RELEASE_CHECK_RECORD.md) distinguish main from unverified capabilities. Publication and visibility remain owner decisions.

## One release question

A candidate can pass functional tests yet fail a deployment budget that worked before. ResourceFitLens compares paired trials under declared memory/CPU budgets, with a transparent threshold and repetition policy. Select a cell to inspect every trial behind its outcome.

| Baseline                 | Candidate | Interpretation                                              |
| ------------------------ | --------- | ----------------------------------------------------------- |
| Pass                     | Fail      | Regression under this tested workload and budget            |
| Fail                     | Fail      | Both versions fail; no newly introduced failure established |
| Fail                     | Pass      | Improvement under the tested policy                         |
| Pass                     | Pass      | Both pass; statistical equivalence is not established       |
| Missing/invalid evidence | Any       | Inconclusive until enough valid repetitions exist           |

Missing metrics, zero requests, unknown resource enforcement, or an unhealthy/unknown generator cannot pass. OOM requires explicit container-state evidence; exit code 137 alone is classified as target failure. A median of per-trial p95 values is named as such, never called a pooled percentile.

## Get started

### From a verified preview archive

There is no public download to install as of 25 October 2026. Obtain all matching files from a reviewed CI artifact (repository access required), or build them with `pnpm package && pnpm smoke:package`. Do not use an invented release URL.

Archives for **macOS on Apple Silicon** and **Linux x64** contain the binary, the browser UI and the examples, and need nothing else installed. Verify the checksum before extracting:

```sh
shasum -a 256 -c resourcefitlens-0.1.0-aarch64-apple-darwin.SHA256SUMS
tar -xzf resourcefitlens-0.1.0-aarch64-apple-darwin.tar.gz
./resourcefitlens-0.1.0-aarch64-apple-darwin/bin/resourcefitlens demo
```

After closing the demo session with Ctrl+C, use the archive's own examples from
inside the extracted directory (no source tools or Docker needed):

```sh
cd resourcefitlens-0.1.0-aarch64-apple-darwin
./bin/resourcefitlens --version
./bin/resourcefitlens compare share/resourcefitlens/examples/illustrative.json --json > comparison.json
./bin/resourcefitlens plan share/resourcefitlens/examples/resourcefitlens.plan.json
./bin/resourcefitlens compare share/resourcefitlens/examples/illustrative.json --output evidence.html --html
```

Both compare examples return **1** because the illustrative input includes regressions;
that expected status is not an installation failure. Plan returns 0 without Docker.
Export refuses an existing file (exit 2); choose a fresh path. On Linux substitute
the x86_64-unknown-linux-gnu archive and use sha256sum -c for verification.

Uninstall by deleting the extracted directory. See [releasing](docs/RELEASING.md) for the layout, inventory and verification details.

### From a checkout

Requires Rust stable, Node 22.16+, and pnpm. Docker is **not required** to analyze evidence or explore the sample.

```sh
pnpm install --frozen-lockfile
pnpm build:web
cargo run --locked -- demo
```

The demo's numbers are illustrative, not benchmark measurements. They demonstrate an OOM-like budget change, a latency threshold failure, and stable cells.

Analyze a schema 1 experiment bundle from a trusted evidence producer:

```sh
cargo run -- compare experiment.json
cargo run -- compare experiment.json --open
cargo run -- compare experiment.json --json
cargo run -- compare experiment.json --output evidence.html --html

# Validate a plan without contacting Docker
cargo run -- plan fixtures/resourcefitlens.plan.json
```

Use [the illustrative bundle](https://github.com/straumandi/resourcefitlens/blob/main/fixtures/illustrative.json) as the input-format example, not as performance evidence. The authenticated local browser can import another experiment bundle for analysis. Imported evidence cannot start a workload or container. `--output report.html --html` writes a self-contained HTML page that shows the JSON evidence and computed decisions; existing files are never overwritten.

CLI exit codes: **0** no newly observed regression under the policy, **1** at least one baseline-pass/candidate-fail cell, **2** invalid evidence, operational failure, any inconclusive cell, or a cancelled/failed capture. Inconclusive wins over regression. Both versions failing stays visible even though it is not a newly introduced regression. The code is the report's `verdict.exitCode`, which the human output, `--json` and the UI all show. `NO_COLOR` and piped output are supported; with `--json --open` the session link goes to stderr.

Evidence bundles record `plannedRepetitions` and `completion` (`complete`, `cancelled` or `failed`), so a partial run cannot pass. See [outcome semantics](docs/OUTCOMES.md) for the full decision tables and [CI usage](docs/CI.md) for a minimal workflow.

## Inspector

Run `cargo run -- demo` for the interactive source preview, or `pnpm dev:site` for its matching site. The app and site share a glacier-blue fitted-frame identity with coordinated light and dark themes. The original vector mark is in [assets/logo.svg](assets/logo.svg).

A resource-budget table leads to per-version repetitions, measured fields, validity reasons, termination state, and the policy behind each result. The experiment console leads from a readable comparison matrix to a focused finding and individual trial evidence. A sticky budget column and bounded table scrolling preserve the comparison on small screens. Passing, failing and inconclusive findings remain visually distinct. Both themes, keyboard search/tabs, visible focus and reviewed export are supported.

![ResourceFitLens experiment console in dark mode, with a budget matrix and selected trial evidence](assets/inspector-preview.webp)

<details>
<summary>See the matching project site</summary>

![ResourceFitLens project site and illustrative memory/CPU budget map](assets/site-preview.webp)

</details>

## Experimental Docker/k6 runner

The opt-in runner accepts two **already local** images and either a bounded built-in HTTP workload or your own k6 script under an explicit [workload contract](docs/WORKLOADS.md) (k6 built-in imports only, target injected as `__ENV.TARGET`, runner-owned rate/duration/summary, measured-only counters; preview its SHA-256 and risks with `plan`). It resolves images to immutable IDs, alternates baseline/candidate order, creates a labeled private network, enforces/inspects target limits, checks readiness, runs separate warmup and measured invocations, captures k6 summaries and final target state, and cleans only resources whose names and ownership labels match its ledger.

```sh
# Review the plan, source, Docker context, and local images first.
# Requires a compatible local engine and the digest-pinned k6 image (docs/DOCKER_PREFLIGHT.md).
cargo run -- run fixtures/resourcefitlens.plan.json --output experiment.json --trust

# After a crash: remove only that run's resources and find its partial evidence
cargo run -- cleanup --ledger experiment.owned.json
```

From an archive, use `bin/resourcefitlens` in place of `cargo run --` with your own plan file.

### Runs from the browser

```sh
mkdir runs
bin/resourcefitlens session --plan my.plan.json --output-dir runs --allow-runs
```

The session prints a local link; its `#session=…` fragment is the credential for that session. The inspector's **Run an experiment** panel shows the reviewed plan and its digest, starts it only after you confirm, follows its phases, cancels, and opens the evidence. Plans come only from the command line; the browser cannot name images, files or commands. Without `--allow-runs` plans are preview-only. See [run API](docs/RUN_API.md).

Ctrl+C or SIGTERM cancels a run: the in-flight target's final state is recorded, owned containers and the network are removed, and the experiment is saved as `cancelled` (never a pass). If the process is killed instead, `experiment.owned.json` and the inconclusive checkpoint `experiment.partial.json` remain; `cleanup` lists every resource it removed, found absent or left in place, and exits 2 if anything ambiguous remains.

See [RUNNER.md](docs/RUNNER.md) for the fixture build commands, exact limitations, cancellation, and evidence policy. No global prune, privileged mode, host mounts, production endpoint, or automatic image pull is used. Docker socket access remains powerful; target images execute code.

A limited real Docker Desktop arm64 smoke and [preflight/identity evidence](docs/DOCKER_PREFLIGHT.md) are recorded, but there is no complete controlled launch-platform validation matrix. Protocol-double tests additionally validate unsupported capabilities, pinned endpoints/IDs, replacement-daemon refusal, partial failures, cancellation, crash recovery, tampered ledgers, and plan side-effect boundaries. `pnpm test:engine` repeats the cancellation and crash cases on a real engine with before/after inventories ([last recording](docs/evidence/recovery-engine.json)). They **do not prove enforcement, workload accuracy, OOM capture, or performance validity**. Real-engine M0 validation remains a release gate.

## Evidence boundaries

Reports apply to the stated workload, host, images, and tested limits. They do not recommend production capacity or establish statistical significance. Imported bundles contain producer assertions about past enforcement and generator health; the analyzer cannot independently verify those assertions.

The initial runner does not collect peak memory, CPU throttling, host interference, or full generator utilization. It uses request completion and dropped-work signals as a limited generator health screen. Supporting services, resets, user-supplied k6 scripts and advanced statistics remain future work. An OOM before readiness is a setup failure in this runner, not a completed load trial.

## Architecture

```mermaid
flowchart TD
  Evidence["Versioned experiment bundle"] --> Engine["Rust validity and policy engine"]
  Plan["Reviewed bounded plan"] --> Runner["Experimental Docker and k6 runner"]
  Runner --> Evidence
  Engine --> CLI["CLI and portable exports"]
  Engine --> API["Authenticated evidence-only local API"]
  API --> UI["React budget and trial inspector"]
```

Rust/Tokio handle analysis, CLI, supervised Docker commands, cancellation, and a local Axum service. React/TypeScript, Vite, Tailwind, Radix dialogs, and TanStack Query power the app and static site. The shared report JSON Schema is generated from Rust. Files and an owned-resource ledger keep persistence explicit; no database or cloud service is required.

## Local and reviewable

The server binds to `127.0.0.1`, requires a per-session bearer credential, validates Host/Origin, and bounds requests. The credential is removed from the browser URL and absent from reports. No telemetry is included. Image IDs, workload/host descriptions, and diagnostics can contain sensitive information; review exports before sharing.

## Development

Use the pinned toolchain and `pnpm install --frozen-lockfile`, then `pnpm check`, `pnpm check:ui` and `pnpm check:security`. See [contributor onboarding](CONTRIBUTING.md), [compatibility and troubleshooting](docs/COMPATIBILITY.md), [support](SUPPORT.md) and [security reporting status](SECURITY.md).

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
pnpm typecheck
pnpm format:check
pnpm test:integration
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e

# Regenerate the explicitly illustrative UI report through Rust
pnpm demo:record
pnpm dev
pnpm dev:site
```

The project site builds to `apps/site/dist` at `/resourcefitlens/` (`PAGES_BASE` overrides it). It cannot run benchmarks in a visitor's browser. See [publishing](docs/PUBLISHING.md), [design](docs/DESIGN.md), [status](docs/STATUS.md), and [the full target implementation plan](docs/IMPLEMENTATION_PLAN.md).

## References and license

- [Docker resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)
- [Docker run](https://docs.docker.com/reference/cli/docker/container/run/)
- [k6 custom summaries](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/)

[MIT](LICENSE). Copyright © 2026 Andreas Armanious.

## Contributing and engineering

Start with [AGENTS.md](AGENTS.md), the [shared engineering standard](docs/engineering/STANDARD.md), and [tooling decisions](docs/engineering/TOOLING.md). Run `pnpm check`, `pnpm check:ui`, and `pnpm check:security` for the documented PR baseline. Agents submit draft PRs; Andi merges.

---

<p align="center">Made with ♥ by <a href="https://github.com/straumandi"><strong>Andreas Armanious</strong></a><br/><sub>Independent developer tools. Built with care.</sub></p>
