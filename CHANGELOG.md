# Changelog

All notable changes to ResourceFitLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- Fixed: clients that speak MCP 2026-07-28, for example Google Antigravity, start the MCP server in another folder, and it did not find the project. Without `--root` it now asks these clients too which folder is open.
- New: a plugin for Google Antigravity with the MCP server and the skill. See [the MCP guide](docs/MCP.md#set-up).

## 0.3.3 - 2026-12-27

Summary: [release notes](docs/release-notes/v0.3.3.md).

- Fixed: a command whose output was not read to the end, for example `resourcefitlens compare … --json | head`, printed an error and ended with exit code 101. It now keeps its real exit code. If the output can't be written, for example because the disk is full, it says so and ends with exit code 2.
- Fixed: installed for all projects in VS Code, the MCP server started in the home folder and did not find the project. Without `--root` it now uses the folder that is open in the client, if the client says so. See [the MCP guide](docs/MCP.md#set-up).
- New: one-click installation for Cursor and VS Code, and an extension for Gemini CLI. The plugin for Claude Code also works as a Cursor plugin.

## 0.3.2 - 2026-12-26

Summary: [release notes](docs/release-notes/v0.3.2.md).

- Fixed: `run` stopped halfway and left its Docker network behind if its output was closed, for example by `2>&1 | head`. It now finishes and cleans up. `cleanup --ledger` removes what an earlier version left.
- Fixed: the local session ended with an error if its output was closed while it started, for example by a script that only reads the address.
- The MCP server is listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.straumandi/resourcefitlens`.

## 0.3.1 - 2026-12-26

Summary: [release notes](docs/release-notes/v0.3.1.md).

- New: `@straumandi/resourcefitlens` on npm, for npm, pnpm, Yarn and Bun. Try it with `npx @straumandi/resourcefitlens demo`. It is the same program as in the release archives.
- The Claude Code plugin starts the program through npm. You no longer have to install it first, but you need Node 22 or newer with npm.
- Linux: the documentation asked for glibc 2.39. The program also works with glibc 2.34 and newer, for example on Ubuntu 22.04 and Debian 12.

## 0.3.0 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.3.0.md).

- New: `resourcefitlens run --progress json` reports every trial and every step as one JSON object per line on stderr, so a coding agent can see where a long run is. `schema --contract progress` describes a line. Without the option, the output is the same as before. See [the runner guide](docs/RUNNER.md#progress-for-programs).
- New: a Claude Code plugin sets up the MCP server and the skill together. The program itself must be installed first. See [the MCP guide](docs/MCP.md#claude-code-plugin).
- The footer of the inspector is a page area of its own for screen readers.

## 0.2.0 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.2.0.md).

- **Changed format:** in `compare --brief` and the MCP tool `compare_releases`, a `stable` budget where every trial passed has only its limits and the median p95 of both releases (`baselineP95Ms`, `candidateP95Ms`), without `title`, `baseline` and `candidate`. `--budget` still shows everything. Every budget is still listed, and the full report (`compare --json`) is unchanged.

## 0.1.2 - 2026-12-24

Summary: [release notes](docs/release-notes/v0.1.2.md).

- New inspector layout. The first line says the whole result in one sentence, the list gives every memory and CPU limit its reason, and the selected limit shows the answer, every run and the next step without tabs. On phones the list and the answer take turns. Reports and command-line output are unchanged.
- The inspector shows code in the system's code font on macOS instead of the browser's fallback.

## 0.1.1 - 2026-12-23

Summary: [release notes](docs/release-notes/v0.1.1.md).

- Fixed: on macOS, a run could hang in the measured phase and end with "Docker operation timed out", although both releases were fine. A stats stream could inherit a pipe of the load generator and keep it open. Docker commands now start one after the other.
- `resourcefitlens mcp` serves read-only tools for coding agents: `check_plan` and `compare_releases`. It reads only inside the project folder and cannot run a plan. See docs/MCP.md.
- `compare --brief` prints a short JSON answer, and `--budget` shows the trials of one budget. `schema --contract brief` describes it.
- `resourcefitlens schema --contract plan` prints a JSON Schema for plan files, also committed as `packages/contracts/plan.schema.json`. Every option has help text.
- Input errors name the file that could not be opened or parsed, and `compare --output` confirms on stderr where the report was saved.

## 0.1.0 - 2026-12-22

First public release. Summary: [release notes](docs/release-notes/v0.1.0.md).

- The runner launches as **experimental**: README, runner docs and draft release notes now state what is proven on macOS arm64 and Linux x64 and why the label stays. Linux x64 real-engine evidence is recorded in docs/RELEASE_VALIDATION.md.
- Packaged release validation (`pnpm validate:release`) on real Node and Python services with recorded macOS evidence; terminal `compare` output now lists OOM-killed and failed-exit trials; export overwrite refusals name the file. See docs/RELEASE_VALIDATION.md.
- **Outcome semantics:** a trial whose target was OOM-killed or exited unsuccessfully is now `oom` / `target_failed` even when the load generator was unhealthy. Real-engine validation showed a crashing target leaves the generator with dropped work, which previously hid the crash as `inconclusive`. Generator health still gates every measurement-based outcome.
- Controlled real-engine validation suite (`pnpm test:validation`, fixtures/validation) with recorded Docker Desktop evidence.
- Pixel-exact visual baselines for 15 app/site views and launch states (run review, progress, lost connection, cleanup failure, cancelled capture, service down, long identifiers, empty search, export) in a digest-pinned Playwright container (`pnpm test:visual`), and the live journeys against the packaged binary (`pnpm test:packaged-ui`), both in CI. Accessibility record in docs/ACCESSIBILITY.md.
- Inspector **Run an experiment** panel for `session --allow-runs`: plan review with digest, explicit consent, live phases and trial counts, cancel, reload/connection-loss recovery, cleanup-failure details and one-click inspection of partial or final run evidence, labelled as a measured run.
- Local run API: `resourcefitlens session --plan <file> --output-dir <dir> [--allow-runs]` serves the inspector with plans validated at start. The browser can preview a plan (`/api/plans/{id}`) and, in an `--allow-runs` session, start it with consent bound to the plan digest, follow phases (`preparing` … `cleanup`, then `complete`/`failed`/`cancelled`/`cleanupFailed`), read partial evidence and cancel. One active run per session; Ctrl+C cancels and finishes cleanup before exit. See docs/RUN_API.md.
- User-supplied k6 workloads: a plan may name one k6 script (`workload.script`). It is validated before any Docker call (k6 built-in imports only, no hardcoded URLs, runner-owned options/summary, ≤ 64 KiB), previewed by `plan` with its SHA-256, imports and risks, and run with the target injected as `__ENV.TARGET`. Measured counters come from `scenario:measured` submetrics, so setup/teardown and warmup traffic are excluded. Every experiment records `workloadIdentity`. See docs/WORKLOADS.md.
- Ownership-safe recovery: the ledger is written atomically and durably before each resource exists, and a checkpoint of the experiment is saved after every trial. Ctrl+C and SIGTERM record the in-flight target's final state before cleanup. `cleanup` also removes labelled resources missing from the ledger, never removes ambiguous ones, reports `removed`/`absent`/`REMAINS` per resource, points to the partial evidence, and exits 2 when anything remains. Owned Docker resources now use the `resourcefitlens-<run-id>-` prefix and `dev.resourcefitlens.run` label.
- Inspector: a cancelled or failed capture is announced before any numbers with the trial count and recovery command; budget rows name their outcome to screen readers; trial errors are labelled.
- Runner samples target and generator containers during the measured phase (Docker Engine stats via `docker system dial-stdio`): sampled peak working set, CPU utilization and throttling per trial. A saturated or unobserved generator is no longer healthy. Measured-phase failures keep target state and samples.
- **Experiment format:** bundles now require `plannedRepetitions` and `completion` (`complete`, `cancelled`, `failed`); the runner records both. A group with fewer recorded trials than planned, or a cancelled/failed capture, is inconclusive and can never pass.
- **Report format:** reports carry one engine `verdict` (outcome, exit code, summary, counts) plus a per-group `reason` and planned/recorded trial counts. CLI exit codes, human output, `--json` and the UI read it.
- `compare --json --open` keeps stdout to the report; the session link goes to stderr.
- Documented outcome semantics (docs/OUTCOMES.md) and a minimal analysis-only CI workflow (docs/CI.md).
- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- The UI and illustrative sample are located relative to the installed binary instead of the build machine.
