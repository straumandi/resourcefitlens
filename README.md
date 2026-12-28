![ResourceFitLens — Ship the change. Know its limits.](assets/banner.svg)

<p align="center"><strong>Check what changes under your resource budget.</strong><br/>A Rust comparison engine and local browser inspector for before/after release experiments.</p>

<p align="center"><a href="#get-started">Get started</a> · <a href="docs/STATUS.md">What works</a> · <a href="docs/RUNNER.md">Experimental runner</a> · <a href="docs/IMPLEMENTATION_PLAN.md">Full roadmap</a></p>

> **Version 0.3.3.** [Download](https://github.com/straumandi/resourcefitlens/releases/tag/v0.3.3) a self-contained archive for macOS on Apple Silicon or Linux x64. It is also [on npm](https://www.npmjs.com/package/@straumandi/resourcefitlens). Comparing evidence, exporting reports and the inspector work without Docker. The Docker/k6 runner detects real memory and CPU-limit regressions on macOS arm64 and Linux x64, and is labelled **experimental** because its own measurement overhead has not been quantified yet. [What is proven, and what is not](#experimental-dockerk6-runner). The bundled sample is illustrative.

## One release question

A candidate can pass functional tests yet fail a deployment budget that worked before. ResourceFitLens compares paired trials under declared memory/CPU budgets, with a transparent threshold and repetition policy. Select a limit to inspect every trial behind its outcome.

| Baseline                 | Candidate | Interpretation                                              |
| ------------------------ | --------- | ----------------------------------------------------------- |
| Pass                     | Fail      | Regression under this tested workload and budget            |
| Fail                     | Fail      | Both versions fail; no newly introduced failure established |
| Fail                     | Pass      | Improvement under the tested policy                         |
| Pass                     | Pass      | Both pass; statistical equivalence is not established       |
| Missing/invalid evidence | Any       | Inconclusive until enough valid repetitions exist           |

Missing metrics, zero requests, unknown resource enforcement, or an unhealthy/unknown generator cannot pass. OOM requires explicit container-state evidence; exit code 137 alone is classified as target failure. A median of per-trial p95 values is named as such, never called a pooled percentile.

## Get started

### With npm, pnpm, Yarn or Bun

```sh
npx @straumandi/resourcefitlens demo                  # opens the illustrative example in your browser
npm install --save-dev @straumandi/resourcefitlens    # or: pnpm add -D, yarn add -D, bun add -d
npx resourcefitlens plan my.plan.json                 # or: pnpm exec, yarn, bunx
```

This needs Node 22 or newer on **macOS on Apple Silicon** or **Linux x64** (glibc 2.34 or newer, not Alpine). It is the same program as in the release archive, without install scripts. To have `resourcefitlens` on your `PATH` for every project, use `npm install --global @straumandi/resourcefitlens`.

### From a release archive

Archives for **macOS on Apple Silicon** and **Linux x64** (glibc 2.34 or newer) contain the binary, the browser UI and the examples, and need nothing else installed. Download, verify and extract:

```sh
# macOS on Apple Silicon. On Linux x64 use resourcefitlens-0.3.3-x86_64-unknown-linux-gnu and sha256sum -c.
name=resourcefitlens-0.3.3-aarch64-apple-darwin
curl -fLO "https://github.com/straumandi/resourcefitlens/releases/download/v0.3.3/$name.{tar.gz,cdx.json,SHA256SUMS}"
shasum -a 256 -c "$name.SHA256SUMS"
tar -xzf "$name.tar.gz"
cd "$name"
```

Open the illustrative demo in your browser:

```sh
bin/resourcefitlens demo
```

The archives are not signed or notarized by Apple. If you download with a browser instead of `curl`, macOS blocks the program with "Not Opened". After the checksum passes, run `xattr -d com.apple.quarantine resourcefitlens-0.3.3-aarch64-apple-darwin.tar.gz` and extract again.

After closing the demo session with Ctrl+C, try the archive's own examples (no source
tools or Docker needed):

```sh
./bin/resourcefitlens --version
./bin/resourcefitlens compare share/resourcefitlens/examples/illustrative.json --json > comparison.json
./bin/resourcefitlens plan share/resourcefitlens/examples/resourcefitlens.plan.json
./bin/resourcefitlens compare share/resourcefitlens/examples/illustrative.json --output evidence.html --html
```

Both compare examples return **1** because the illustrative input includes regressions;
that expected status is not an installation failure. Plan returns 0 without Docker.
Since 0.1.1, `resourcefitlens schema --contract plan` prints the JSON Schema of a plan file.
Export refuses an existing file (exit 2); choose a fresh path.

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

## Use with AI agents

**As a Claude Code plugin.** This sets up the MCP tools and the skill below for all your projects. It gets the program from npm, so you only need Node 22 or newer with npm. It cannot start an experiment. In Claude Code:

```text
/plugin marketplace add straumandi/resourcefitlens
/plugin install resourcefitlens@resourcefitlens
```

**In other editors and agents.** Install the server for [Cursor](https://cursor.com/install-mcp?name=resourcefitlens&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzdHJhdW1hbmRpL3Jlc291cmNlZml0bGVucyIsIm1jcCJdfQ%3D%3D) or [VS Code](https://vscode.dev/redirect/mcp/install?name=resourcefitlens&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40straumandi%2Fresourcefitlens%22%2C%22mcp%22%5D%7D) with one click, or as a Gemini CLI extension with `gemini extensions install https://github.com/straumandi/resourcefitlens`. It is also in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.straumandi/resourcefitlens`. The server works on the folder that is open in the editor.

[![resourcefitlens on Glama](https://glama.ai/mcp/servers/straumandi/resourcefitlens/badges/score.svg)](https://glama.ai/mcp/servers/straumandi/resourcefitlens) The server is also listed on [Glama](https://glama.ai/mcp/servers/straumandi/resourcefitlens).

[![ResourceFitLens MCP server](https://mcprush.com/badge/resourcefitlens-mcp/card.svg)](https://mcprush.com/to/resourcefitlens-mcp?ref=badge)

**As MCP tools** (since 0.1.1). `resourcefitlens mcp` lets an agent check a plan while it writes one and read the evidence of a finished run. It never contacts Docker and cannot run a plan. Register it from the project folder:

```sh
claude mcp add resourcefitlens -- npx -y @straumandi/resourcefitlens mcp    # Claude Code
codex mcp add resourcefitlens -- npx -y @straumandi/resourcefitlens mcp     # Codex
```

Other clients and the exact limits are in [the MCP guide](docs/MCP.md).

**As commands.** The commands take no interactive input. `compare --brief` prints a short JSON answer, `--json` the full versioned report, and diagnostics go to stderr. `resourcefitlens schema` prints the JSON Schemas, and the exit code is the verdict.

**As a skill.** [`skills/resourcefitlens/SKILL.md`](https://github.com/straumandi/resourcefitlens/blob/main/skills/resourcefitlens/SKILL.md) tells an agent which command to run, how to read the result and what it must not conclude. Copy the folder into your agent's skills directory (for Claude Code, `.claude/skills/`), or use the third-party [`skills`](https://github.com/vercel-labs/skills) installer, which also supports Codex, Cursor and others:

```sh
npx skills add straumandi/resourcefitlens
```

The skill does not install the program itself. `compare` and `plan` start nothing. `run` starts containers from your images, so it needs `--trust`; let the agent add it only after you reviewed the plan.

## Inspector

Run `cargo run -- demo` for the interactive source preview, or `pnpm dev:site` for its matching site. The app and site share a glacier-blue fitted-frame identity with coordinated light and dark themes. The original vector mark is in [assets/logo.svg](assets/logo.svg).

The first line says what happened in one sentence. Below it, every memory and CPU limit has its result; choose one to see why it failed, every run of both releases, and what to do next. Results without enough evidence stay visibly undecided. Search with Ctrl/Cmd+K, open your own evidence, and review an export before you share it. It works with the keyboard and on a phone.

![ResourceFitLens inspector: the result in one sentence, the list of limits, and every run at the selected limit](assets/inspector-preview.webp)

<details>
<summary>See the matching project site</summary>

![ResourceFitLens project site and illustrative memory/CPU budget map](assets/site-preview.webp)

</details>

## Experimental Docker/k6 runner

**What works today.** Tested with real Docker and k6 on macOS arm64 (Docker Desktop) and Linux x64 (Docker Engine), using the packaged binary:

| A candidate that…                     | Under the small budget                            | Under the larger budget |
| ------------------------------------- | ------------------------------------------------- | ----------------------- |
| keeps 2 MiB per request (Python)      | 128 MiB: every trial OOM-killed, **regression**   | 512 MiB: stable         |
| burns 25 ms of CPU per request (Node) | 0.25 CPU: throttled, p95 over SLO, **regression** | 1 CPU: stable           |
| is identical to the baseline          | not run                                           | stable                  |

The same runs cover custom k6 scripts, cancellation with cleanup, and starting, following and cancelling a run from the browser. Each trial records sampled memory, CPU use and throttling. Failed readiness, an overloaded load generator and missing traffic come out as inconclusive, never as a pass.

**Why it is still experimental:**

- **Timing precision is not established.** The runner's own overhead and noise have not been measured on dedicated benchmark hosts. Trust an OOM kill or a clear threshold failure; do not read meaning into small latency differences, and do not make it your only release gate.
- **The scope is narrow.** One HTTP service per trial, on a local Docker engine. No databases or other supporting services, no remote or rootless engines.
- **Plans are files.** The browser reviews and runs a plan; it cannot create one yet.

The label covers the runner only, not the comparison engine, exports or inspector. Full evidence: [release validation](docs/RELEASE_VALIDATION.md) and [runner](docs/RUNNER.md).

### How a run works

The opt-in runner accepts two **already local** images and either a bounded built-in HTTP workload or your own k6 script under an explicit [workload contract](docs/WORKLOADS.md) (k6 built-in imports only, target injected as `__ENV.TARGET`, runner-owned rate/duration/summary, measured-only counters; preview its SHA-256 and risks with `plan`). It resolves images to immutable IDs, alternates baseline/candidate order, creates a labeled private network, enforces/inspects target limits, checks readiness, runs separate warmup and measured invocations, captures k6 summaries and final target state, and cleans only resources whose names and ownership labels match its ledger.

```sh
# Review the plan, source, Docker context, and local images first.
# Requires a compatible local engine and the digest-pinned k6 image (docs/DOCKER_PREFLIGHT.md).
cargo run -- run fixtures/resourcefitlens.plan.json --output experiment.json --trust

# After a crash: remove only that run's resources and find its partial evidence
cargo run -- cleanup --ledger experiment.owned.json
```

From an archive, use `bin/resourcefitlens` in place of `cargo run --`. Copy `share/resourcefitlens/examples/resourcefitlens.plan.json`, set `baseline` and `candidate` to two images you have locally, set `port`, `healthPath` and `requestPath` for your service, and pull the load generator once:

```sh
docker pull grafana/k6@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279
bin/resourcefitlens plan my.plan.json                                # check it; starts nothing
bin/resourcefitlens run my.plan.json --output experiment.json --trust
bin/resourcefitlens compare experiment.json --open
```

### Runs from the browser

```sh
mkdir runs
bin/resourcefitlens session --plan my.plan.json --output-dir runs --allow-runs
```

The session prints a local link; its `#session=…` fragment is the credential for that session. The inspector's **Run an experiment** panel shows the reviewed plan and its digest, starts it only after you confirm, follows its phases, cancels, and opens the evidence. Plans come only from the command line; the browser cannot name images, files or commands. Without `--allow-runs` plans are preview-only. See [run API](docs/RUN_API.md).

Ctrl+C or SIGTERM cancels a run: the in-flight target's final state is recorded, owned containers and the network are removed, and the experiment is saved as `cancelled` (never a pass). If the process is killed instead, `experiment.owned.json` and the inconclusive checkpoint `experiment.partial.json` remain; `cleanup` lists every resource it removed, found absent or left in place, and exits 2 if anything ambiguous remains.

See [RUNNER.md](docs/RUNNER.md) for the fixture build commands, exact limitations, cancellation, and evidence policy. No global prune, privileged mode, host mounts, production endpoint, or automatic image pull is used. Docker socket access remains powerful; target images execute code.

Recovery after a killed process is tested on a real engine on macOS arm64 only ([last recording](docs/evidence/recovery-engine.json), repeat with `pnpm test:engine`). Refusal of unsupported engines, replaced daemons and tampered ledgers is tested with a Docker protocol double.

## Evidence boundaries

Reports apply to the stated workload, host, images, and tested limits. They do not recommend production capacity or establish statistical significance. Imported bundles contain producer assertions about past enforcement and generator health; the analyzer cannot independently verify those assertions.

Peak memory, CPU use and throttling are samples from Docker's stats stream, not exact application peaks ([details](docs/RESOURCE_EVIDENCE.md)). Interference from other work on the host is not measured. Supporting services, state resets between trials and advanced statistics are not implemented. An OOM before readiness is a setup failure in this runner, not a completed load trial.

## Architecture

```mermaid
flowchart TD
  Evidence["Versioned experiment bundle"] --> Engine["Rust validity and policy engine"]
  Plan["Reviewed bounded plan"] --> Runner["Experimental Docker and k6 runner"]
  Runner --> Evidence
  Engine --> CLI["CLI and portable exports"]
  Engine --> API["Authenticated evidence-only local API"]
  API --> UI["React inspector"]
```

Rust/Tokio handle analysis, CLI, supervised Docker commands, cancellation, and a local Axum service. React/TypeScript, Vite, Tailwind, Radix dialogs, and TanStack Query power the app and static site. The shared report JSON Schema is generated from Rust. Files and an owned-resource ledger keep persistence explicit; no database or cloud service is required.

## Local and reviewable

The server binds to `127.0.0.1`, requires a per-session bearer credential, validates Host/Origin, and bounds requests. The credential is removed from the browser URL and absent from reports. No telemetry is included. Image IDs, workload/host descriptions, and diagnostics can contain sensitive information; review exports before sharing.

## Development

Use the pinned toolchain and `pnpm install --frozen-lockfile`, then `pnpm check`, `pnpm check:ui` and `pnpm check:security`. See [contributor onboarding](CONTRIBUTING.md), [compatibility and troubleshooting](docs/COMPATIBILITY.md), [support](SUPPORT.md) and [security reporting](SECURITY.md).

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
