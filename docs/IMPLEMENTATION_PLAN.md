# ResourceFitLens implementation plan

Status: the initial evidence-comparison source preview is implemented; the Docker/k6 runner is experimental and awaits real-engine validation. See [STATUS.md](STATUS.md) for current scope and [RELEASE_CHECK_RECORD.md](RELEASE_CHECK_RECORD.md) for dated evidence. This is the target roadmap, not installed capability. This document preserves the broader target; unimplemented commands and endpoints remain proposed.

## 1. Product contract

ResourceFitLens compares two versions of an application under the same declared workload and a matrix of CPU/memory limits. It explains where each version passes, slows down, fails, or has an evidenced out-of-memory termination.

The first complete application includes a Rust CLI/runner, a Docker execution adapter, a k6 workload adapter, a local browser interface, saved reports, and CI decisions. It needs no hosted service, account, or application instrumentation agent.

**First successful journey:** select two container images, reuse a supported workload, review the trial matrix, run the comparison, open a changed cell, inspect its individual trials and measurements, and export a reproducible report.

The product answers “what happened under these test conditions?” It cannot infer universal production capacity, prove the absence of leaks, or replace profiling from one benchmark.

## 2. Owner decisions and remaining recommendations

| Decision                    | Status                                                     | Consequence                                                                  |
| --------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Repository visibility       | Owner selected private incubation                          | Only the owner decides when useful functionality is ready to publish         |
| Runner and backend language | Owner selected Rust after comparing Go and TypeScript/Node | Rust powers orchestration, resource ownership, and shared report logic       |
| Frontend stack              | Owner selected React + TypeScript                          | Use Vite, Tailwind, and shadcn/ui for the local browser interface            |
| First execution environment | Proposed: local Linux containers through Docker Engine     | Declare Docker Desktop/VM context and supported resource capabilities        |
| First workload              | Proposed: HTTP through a documented k6 contract            | Reuse workload logic while enforcing measurable, comparable trial phases     |
| Application shape           | Proposed: CLI + local browser UI                           | Same experiment and report engine for interactive use and CI                 |
| Visual direction            | Proposed: budget matrix + trial evidence                   | Lead with the observed release difference rather than a monitoring dashboard |

The owner selected Rust and the React frontend direction after reviewing alternatives. Docker/k6 integration details, individual library versions, measurement defaults, and release targets remain recommendations to validate after the first working trial.

## 3. Technology decisions and tradeoffs

### Rust application core

Use Rust for configuration validation, trial planning, Docker lifecycle, cancellation, metrics ingestion, comparison policies, report generation, and the local service. Candidate libraries are `clap`, Tokio, Axum, `serde`, `serde_json`, `schemars`, and `tracing`. Evaluate `bollard` as the Docker client against the required Engine API capabilities; keep it behind a small adapter. Pin compatible versions during bootstrap.

Rust fits explicit ownership of trial resources and a reusable deterministic comparison engine. It does not make the measured application faster or remove benchmark noise. A Go implementation could also fit orchestration well; Rust adds native packaging work but aligns with the owner's interest and keeps the core consistent with the other proposed tools.

Avoid spawning shell commands for every measurement in the complete application. A small Docker CLI prototype can validate the experiment first, followed by a typed Engine adapter with explicit compatibility and error handling.

### Docker Engine execution adapter

Use Docker's actual memory/CPU enforcement, container state, available stats, and event evidence. Negotiate supported API versions and record daemon identity/capabilities. Use local Unix sockets or a reviewed Windows named-pipe path; support authenticated remote contexts later rather than accidentally sending experiments to an unexpected daemon.

Docker Desktop runs Linux containers in a VM. Record that context and its resource budget. Rootless engines and cgroup configurations can expose different capabilities; mark unavailable enforcement or metrics explicitly. CPU quota is not a dedicated physical core, and container memory use is not identical to application heap allocation.

### k6 workload adapter

Use a pinned k6 runner image or a verified installed k6 binary, recording its version/digest and script identity. A containerized generator keeps installation simpler, while a native generator may be useful for measurement control. Validate both against the same adapter contract before advertising both.

The first adapter supports documented script exports, target-URL injection, deterministic test data, bounded output, and an explicit measurement phase. Existing scripts may need a small adaptation. Do not promise arbitrary scripts will work unchanged: scripts can embed remote targets, custom setup, thresholds, output handlers, or incompatible scenarios.

### Frontend and storage

Use React + TypeScript + Vite, Tailwind CSS + shadcn/ui, TanStack Query for task/report state, and local React state for selection and filters. A client-rendered local app needs no SSR or external host. Bundle its static assets with the Rust executable.

Start with immutable JSON run manifests, individual trial results, and bounded time-series/evidence files in the OS application-data directory. Derived summaries must link to the raw evidence that produced them. Defer SQLite until run-history queries justify it.

## 4. Architecture and repository structure

```mermaid
flowchart TD
  CLI["Rust CLI"] --> Planner["Validated experiment plan"]
  UI["React browser UI"] --> API["Local Axum service"]
  API --> Planner
  Planner --> Runner["Sequential trial orchestrator"]
  Runner --> Target["Budget-limited target + fixed support services"]
  Runner --> Load["Separate k6 generator"]
  Target --> Evidence["State + stats + events"]
  Load --> Evidence
  Evidence --> Compare["Validity checks + policy engine"]
  Compare --> Reports["Local report / JSON / HTML / CI result"]
```

Keep scheduling, Docker access, workload execution, and comparison policies behind independent interfaces. The frontend displays engine decisions rather than implementing a second set of regression rules.

| Proposed path        | Responsibility                                                |
| -------------------- | ------------------------------------------------------------- |
| `crates/model`       | Experiment, trial, evidence, and report contracts             |
| `crates/config`      | Configuration parsing, validation, and plan generation        |
| `crates/runner`      | Scheduling, resource ledger, deadlines, cancellation          |
| `crates/docker`      | Engine capability checks, lifecycle, and metrics adapter      |
| `crates/compare`     | Trial validity and deterministic decision policies            |
| `crates/server`      | Session API, progress stream, static UI serving               |
| `crates/cli`         | Compare, inspect, report, and owned-resource cleanup commands |
| `packages/contracts` | Generated frontend types and runtime validation               |
| `apps/web`           | Budget matrix and trial inspection interface                  |
| `workloads/k6`       | Adapter contract and example workloads                        |
| `fixtures/services`  | Stable, memory-regression, and CPU-regression services        |
| `packaging`          | Binary archives, runner assets, clean-machine checks          |

Use Cargo and a small pnpm workspace. Build target fixture images separately; do not turn ordinary unit-test CI into an uncontrolled benchmark farm.

## 5. Configuration and observation contracts

An `ExperimentPlan` contains baseline/candidate immutable image identities, target command/ports, readiness checks, supporting services, workload identity, target injection method, resource matrix, phase durations, repetition/order policy, thresholds, limits, and reset behavior.

Store the fully validated plan with its schema version and fingerprint. Validate units and ranges before execution: memory bytes versus display units, CPU quota semantics, positive durations, nonempty budgets, run-count bounds, and forbidden conflicting options.

Proposed configuration accepts YAML for ergonomics and serializes a normalized JSON manifest. Select a maintained YAML parser during bootstrap, reject unknown fields, and avoid executable configuration as the default. Keep secrets in runtime references with explicit allowlisting; never persist their values in the normalized report.

Each `TrialObservation` records variant, budget, repetition, order, host context, supporting-service identities, timestamps, readiness outcome, phase boundaries, load metrics, resource observations, container state/events, validity, and evidence IDs.

A `CellComparison` contains baseline/candidate trial summaries, individual outcomes, dispersion, threshold decisions, missing evidence, and a plain-language explanation. A `RunReport` includes schema/tool versions, experiment fingerprint, all cells, policies, and limitations.

### Outcome vocabulary

| Outcome             | Meaning                                                                              |
| ------------------- | ------------------------------------------------------------------------------------ |
| Pass                | Valid measured trials satisfy the declared policy                                    |
| Threshold failure   | Valid trials violate latency, error, or other declared limits                        |
| OOM termination     | Available container/cgroup evidence supports an out-of-memory event                  |
| Application failure | The target exited or failed health checks for another observed reason                |
| Invalid trial       | Setup, generator saturation, phase errors, or interference invalidate interpretation |
| Inconclusive        | Insufficient valid evidence or unresolved variability prevents the required decision |
| Cancelled           | The operation ended before completing the planned experiment                         |

Keep “both versions fail” separate from “candidate regressed.” A baseline that already fails does not establish a newly introduced defect. Missing metrics and zero-request runs must not silently pass.

## 6. Experiment execution and measurement policy

### Preflight and trial lifecycle

1. Show the intended Docker context, images, workload target, resource matrix, estimated trial count, and declared destructive reset operations.
2. Resolve images to immutable identifiers; preserve platform/architecture information. Validate engine capabilities and available host/VM capacity.
3. Allocate labeled resources and a private test network. Start fixed supporting services and reset declared test data for the trial.
4. Start one target variant with the selected limits and confirm readiness within a bounded timeout.
5. Warm up, then execute the measured workload with an explicit phase boundary.
6. Collect workload metrics, target stats, available throttling/event evidence, and generator diagnostics.
7. Finalize the trial, inspect target termination/state, and remove owned resources according to the retention setting.
8. Repeat for the paired variant and remaining budgets/repetitions. Preserve order and timing in the report.

Use sequential target trials initially to avoid baseline/candidate competing with each other. Alternate their order across repetitions using a recorded schedule. Keep support service versions and test-data resets identical; isolate durable state or mark comparisons invalid when resets cannot be verified.

### Warmup and measured traffic

The workload contract must define whether the generator runs a tagged warmup/measurement sequence or two controlled invocations. Two invocations can reset connections, VUs, and script setup; one invocation can mix phases unless metrics are separated correctly. Pick and document one verified strategy for the first adapter.

Record the target state carried from warmup into measurement. Validate measured-only counters and latency distributions using a fixture with intentionally different warmup latency. Existing script thresholds that cover the entire run cannot substitute for measurement-phase results.

k6 custom summaries are an available output mechanism, but the adapter must preserve/compose supported user output behavior rather than silently overwrite it. Version and validate the emitted metrics contract. Use bounded time-series collection only where needed, with explicit retention and sampling limits.

### Fairness and uncertainty

Keep the load generator outside the target's CPU/memory limits. They still share host resources, so record generator utilization, scheduling/dropped-work signals, and available host context. A generator bottleneck can hide an application regression. Readiness, reset, health, and load-generation failures are distinct stages.

Report peak observed container memory with the metric definition and sampling interval. Short spikes can be missed. Compare resource observations across equivalent phases and engine/cgroup semantics. Exit code 137 alone does not establish OOM; retain container state and available kernel/cgroup evidence.

Do not average p95 latency values and call the result a global p95. Present per-trial percentiles and their distribution, or merge compatible raw distributions with a justified method. Keep CPU throttling, quota, elapsed time, and CPU utilization separate.

### Initial decision policy

Use transparent configurable thresholds and repeated trials, not an opaque performance score. The first release should support an explicit minimum valid-trial count and a declared allowed-failure count per cell. Missing trials and invalid trials remain visible and affect whether the policy is decidable.

For baseline/candidate deltas, report an explicitly named statistic such as median of per-trial p95 values, plus all repetitions and dispersion. This statistic is not a pooled request percentile. Relative regression gates should require both a configurable absolute tolerance and relative tolerance to avoid tiny-baseline artifacts, and remain optional until validated on noisy fixtures.

Separate operational policy from statistical claims: passing a configured repetition policy is not proof of statistical significance. Do not add confidence percentages or capacity recommendations without a defined method and adequate evidence.

## 7. Local API, resource ownership, and cancellation

Proposed commands:

```sh
# Intended interface; not implemented
resourcefitlens compare --config resourcefitlens.yaml --open
resourcefitlens plan --config resourcefitlens.yaml
resourcefitlens inspect run-id
resourcefitlens export run-id --format html --output report.html
resourcefitlens cleanup --run run-id
```

| Operation     | Proposed local API                  | Behavior                                                          |
| ------------- | ----------------------------------- | ----------------------------------------------------------------- |
| Session       | `GET /api/session`                  | Selected project, engine context, capabilities                    |
| Validate plan | `POST /api/plans`                   | Return normalized matrix and warnings without starting containers |
| Start         | `POST /api/runs`                    | Execute an explicitly reviewed experiment plan                    |
| State         | `GET /api/runs/:id`                 | Progress, current trial, and partial outcomes                     |
| Progress      | `GET /api/runs/:id/events`          | Authenticated bounded event stream                                |
| Cancel        | `DELETE /api/runs/:id`              | Stop scheduling, terminate owned work, preserve evidence          |
| Trial         | `GET /api/runs/:id/trials/:trialId` | Measurements, logs, validity and provenance                       |
| Export        | `POST /api/runs/:id/exports`        | Write a reviewed report with the requested redaction              |

Bind to loopback, require a random session credential, validate Host/Origin, and expose only approved plan/report/evidence IDs. Use authenticated fetch streaming or a reviewed cookie/CSRF design. Browser requests cannot choose arbitrary host commands, mounts, Docker contexts, or file paths.

Maintain an atomic resource ledger with run/trial IDs and labels for every created container, network, and volume. Cleanup is idempotent and scoped to proven ownership. Never use global prune or delete a developer's preexisting volume. If the process crashes, a later cleanup command reconciles the ledger with labels and reports ambiguity instead of guessing.

Cancellation first stops new trials, then gracefully stops owned generators/targets, applies a bounded termination fallback, records partial observations, and performs owned cleanup. Preserve a manifest even when cleanup fails and show exact leftover resources. Keep temporary artifacts only under explicit retention settings.

## 8. UI/UX design

### Information architecture and first-run flow

Main views: experiment setup, run progress, comparison matrix, cell/trial detail, local history, export, and compatibility/settings. Begin with a sample experiment and a clear two-image/workload selection, not an empty monitoring dashboard.

```mermaid
flowchart TD
  Setup["Select images + supported workload"] --> Plan["Review budgets and trial count"]
  Plan --> Check{"Preflight valid?"}
  Check -->|No| Fix["Explain capability or setup issue"]
  Fix --> Setup
  Check -->|Yes| Run["Run paired trials with progress"]
  Run --> Matrix["Compare budget outcomes"]
  Matrix --> Cell["Inspect changed cell and repetitions"]
  Cell --> Export["Review evidence and export"]
```

### Core screens

| Screen         | Primary information                                        | Main action                  |
| -------------- | ---------------------------------------------------------- | ---------------------------- |
| Setup          | Baseline/candidate images, workload, engine context        | Validate plan                |
| Plan review    | CPU/memory budgets, repetitions, phases, total trials      | Start comparison             |
| Progress       | Active phase, trial completion, partial matrix, validity   | Cancel safely                |
| Matrix         | Before/after outcome per budget with textual labels        | Open a changed cell          |
| Cell detail    | Individual repetitions, latency/errors/memory and policy   | Inspect a trial              |
| Trial detail   | Phase boundaries, measurements, logs, termination evidence | Copy explanation or evidence |
| Export/history | Run identity, environment, redaction, saved reports        | Save/reopen report           |

The matrix leads with the release question: “At which tested budgets did behavior change?” Show baseline and candidate explicitly, with unknown/invalid/cancelled outcomes distinct from threshold failure. Avoid a green cell that hides a failed repetition or missing data.

Use a fixed summary near the matrix: workload identity, target request pattern, host/VM context, image identities, and validity warnings. A smaller passing budget is the smallest tested passing budget under this workload, not a production resource recommendation.

### Visual system and interactions

Use a restrained developer-tool layout, neutral surfaces, one accent, and semantic success/warning/error/unknown tokens. Support light/dark/system themes and system fonts. Use monospace for limits, image digests, IDs, and metric values; use readable prose for explanations.

Allow sorting/filtering by changed outcome, budget, metric, and validity. Use a table before adding complex charts. Small per-trial plots can reveal variability, but retain the underlying values and units. Do not interpolate through missing observations or present an averaged percentile as an observed request distribution.

On wide screens, combine the matrix with a detail panel; on narrow screens, navigate between matrix and cell/trial views. Preserve selection and filters. Show progress by completed planned trials and current stage; do not invent an exact ETA from one early trial.

### Required states and accessibility

Cover missing Docker, unsupported limits, absent workload/image, readiness timeout, no measured traffic, target crash, generator saturation, OOM evidence, metric gaps, cancellation, partial matrix, stale saved report, and cleanup failure. Provide a next action and preserve usable evidence in each case.

Target WCAG 2.2 AA behavior with semantic tables, clear units, text alongside color, visible focus, keyboard cell navigation, announced progress, reduced motion, and readable zoom. Charts require tabular alternatives. Test the full matrix-to-evidence journey without a mouse in both themes.

## 9. Trust, privacy, and experiment boundaries

Container images and load scripts execute code. Docker daemon access is powerful, and containers alone are not a guarantee of safe execution for hostile images. Document prerequisites without suggesting experiments should run against production.

Default plans disallow privileged mode, Docker-socket mounts in targets, host namespaces, and arbitrary writable host mounts. Scope workload/script access to declared files and test-network endpoints. Restricting the target URL does not by itself sandbox a script's network access; document enforcement capabilities and limitations.

Explicitly review pulls, endpoint choices, reset operations, and required secret references before starting. No silent production target, global cleanup, cloud provisioning, or resource resizing. Support private-registry authentication without exporting credential values.

Keep reports local with no telemetry/uploads by default. Logs, URLs, headers, image references, and environment metadata can contain sensitive information. Bound collection, escape terminal/HTML output, preview redaction, and omit secrets/source by default. Imported reports must never trigger containers, commands, or network requests.

## 10. Milestones and acceptance gates

| Milestone                    | Deliverable                                                    | Acceptance gate                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| M0: Experiment proof         | Stable and controlled memory/CPU regression fixtures           | Limits are enforced, OOM differs from manual kill, generator bottlenecks are visible, repeated trials recover a known regression |
| M1: Bootstrap and contracts  | Cargo/pnpm setup, schemas, normalized config, resource ledger  | Fresh checkout builds and invalid plans fail before side effects                                                                 |
| M2: Reliable terminal runner | One paired budget, readiness, phases, metrics, cancellation    | Same workload and reset policy used for both variants; owned resources cleaned on normal/failure paths                           |
| M3: Matrix and comparison    | Budget scheduling, repetitions, validity, policies, JSON       | Missing metrics cannot pass; per-trial results reproduce the displayed decision                                                  |
| M4: Full local application   | Setup, progress, matrix, evidence, themes, export              | A user completes the successful journey with real backend data using keyboard and mouse                                          |
| M5: Reliability and CI       | Crash recovery, owned cleanup, stable exit codes, CI artifacts | Cancelled/crashed runs preserve evidence and cannot prune unrelated resources                                                    |
| M6: Packaging beta           | Prebuilt binaries/UI, pinned workload runner, examples         | Clean supported environments run a sample without Rust installed; engine prerequisites are explicit                              |
| M7: Release readiness        | Real-service trials and measured noise/overhead documentation  | Findings reproduced in at least two target languages; publication remains the owner's choice                                     |

M0 is the go/no-go gate: if the benchmark setup cannot distinguish a controlled regression from generator or host effects, narrow the supported experiment before building a polished dashboard.

### First implementation batch

1. Build a small stable HTTP fixture and candidate variants with controlled allocation/CPU changes.
2. Run one paired experiment under a verified memory limit with a fixed k6 workload.
3. Prove phase-separated metrics, readiness handling, and OOM evidence; add a manual-kill counterexample.
4. Write a versioned trial manifest with raw evidence and explicit validity.
5. Print one terminal comparison with all repetitions and a transparent policy.
6. Implement owned-resource cleanup and cancellation before expanding the matrix or UI.

## 11. Validation strategy

Use unit tests for units/configuration, validity, and policy rules; Engine integration tests for lifecycle/resource enforcement; controlled workload fixtures for measurement behavior; and Playwright for browser-to-backend journeys. Expected outcomes must be grounded in deliberate fixture changes and real Engine/k6 observations.

Required cases include unchanged baseline/candidate, controlled memory/CPU regression, manual exit 137, proven OOM, readiness timeout, zero requests, saturated generator, dropped work, bad phase tagging, missing summary, incompatible k6 output, metric gaps, support-service state contamination, changing image tag, Docker Desktop context, unsupported rootless capability, run cancellation, daemon disconnect, crash recovery, cleanup failure, malformed saved report, and sensitive export redaction.

Exercise both versions failing and both versions passing with noisy latency so the tool does not invent a regression. Test the exact aggregation and minimum-valid-trial policy independently of charts. Do not use strict timing assertions in shared CI as proof of benchmark quality.

Maintain a supported Docker/k6/platform matrix. Run measurement validation on controlled runners separately from ordinary test CI; document what shared runners cannot establish. Verify installation and asset integrity on clean supported machines.

## 12. Release criteria and later owner choices

A useful first release runs reproducible declared experiments, handles lifecycle failures safely, explains a changed budget outcome, and preserves the evidence needed to reproduce it. It needs the full local workflow, accessible UI, honest validity states, exports, cancellation, packaging, and compatibility documentation.

Revisit with the owner after the first paired trial: containerized versus native generator; initial policy defaults; supporting-service scope; operating-system priorities; CI integration; whether history warrants SQLite; and whether advanced regression statistics improve decisions enough to justify complexity.

Keep the repository private during incubation. Completing a milestone does not authorize a visibility change. Cluster optimization, automatic production sizing, GPU workloads, cloud-cost estimates, and remote hosted orchestration remain later product decisions.

## 13. Primary references

- [Docker resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)
- [Docker Engine API](https://docs.docker.com/reference/api/engine/)
- [Docker rootless mode](https://docs.docker.com/engine/security/rootless/)
- [k6 scenarios](https://grafana.com/docs/k6/latest/using-k6/scenarios/)
- [k6 custom summaries](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/)
- [k6 thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/)
- [Bollard](https://docs.rs/bollard/latest/bollard/)
- [Axum](https://docs.rs/axum/latest/axum/)
- [Kruize Autotune](https://github.com/kruize/autotune)
- [Goldilocks](https://github.com/FairwindsOps/goldilocks)
