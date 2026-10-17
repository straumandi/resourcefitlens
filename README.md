# Headroom

**Check whether your next release needs more RAM or CPU.**

Headroom is a proposed open-source local and CI tool that runs two application versions under the same workload and a matrix of resource limits. It reports where each version passes, slows down, fails, or runs out of memory.

> **Status: planning.** There is no installable application yet. All commands, configuration, and results below describe the proposed interface and are illustrative.

**Publication plan:** incubate in a private repository. The owner will decide when useful functionality is ready for a public open-source release.

See the [full implementation plan](docs/IMPLEMENTATION_PLAN.md) for technology tradeoffs, experiment contracts, measurement policy, local backend interfaces, UI/UX, milestones, and acceptance criteria.

## The problem

A release can pass functional tests while needing more memory, spending more CPU per request, or failing under the existing deployment budget. Teams can assemble container limits, load generators, and measurement scripts themselves, but maintaining comparable trials and interpreting the results is repetitive work.

Headroom should provide one reproducible answer: “Under this workload and these limits, what changed between our previous release and this one?”

## Intended experience

```sh
# Proposed interface — not implemented
headroom compare --config headroom.yaml --open
```

```yaml
# Proposed configuration — not an implemented schema
version: 1
baseline:
  image: example/api:previous
candidate:
  image: example/api:candidate
workload:
  type: k6
  script: ./load/smoke.js
budgets:
  memory: [256MiB, 512MiB, 1GiB]
  cpu: [0.5, 1.0]
trials:
  warmup: 20s
  duration: 60s
  repetitions: 5
thresholds:
  error_rate_max: 0.01
  p95_latency_ms_max: 300
```

Illustrative report for one workload:

| Budget | Previous release | Candidate |
| --- | --- | --- |
| 256 MiB / 1 CPU | Pass | Container OOM termination |
| 512 MiB / 1 CPU | Pass | Pass; higher p95 latency |
| 1 GiB / 1 CPU | Pass | Pass |

The result is evidence about the tested workload and host. It is not a universal production capacity recommendation or a guarantee that all memory leaks have been found.

## Initial audience and scope

Start with Linux containerized HTTP services and existing k6 workloads. Any implementation language can participate: Rust, Go, Java, Python, Node, and others.

Version one runs one target service at a time with declared supporting services. CPU limits represent container CPU quotas, not dedicated physical cores. Docker Desktop results carry an explicit VM context. Remote clusters, Windows containers, GPU workloads, and automatic production right-sizing come later, if justified.

## Required behavior

- Resolve baseline and candidate image references to immutable digests and preserve the configuration used.
- Execute a repeatable matrix with health checks, warmup, measured runs, cancellation, and cleanup.
- Reuse a developer-supplied workload; provide small examples without pretending that a generated smoke test represents production.
- Record error rate, latency distributions, throughput, peak observed memory, container termination reasons, and available CPU/throttling evidence.
- Separate application failures, workload failures, unhealthy setup, and unavailable metrics.
- Preserve trial results and host metadata instead of hiding variability in a single score.
- Export terminal, JSON, and local browser reports; produce a deterministic CI outcome from declared policies.

## Proposed architecture

```mermaid
flowchart TD
  Config["Images + workload + budget matrix"] --> Runner["Rust trial orchestrator"]
  Runner --> Target["Isolated target containers"]
  Runner --> Load["Separate k6 load generator"]
  Target --> Evidence["Metrics + health + exit evidence"]
  Load --> Evidence
  Evidence --> Compare["Comparison engine"]
  Compare --> Report["CLI / JSON / local browser report"]
```

Selected core and frontend direction: Rust, with React + TypeScript. The owner chose this after comparing Rust, Go, and TypeScript/Node backends. Individual libraries and execution-adapter details remain subject to implementation validation.

Starting stack:

- **Rust + Tokio:** orchestration, process supervision, cancellation, trial scheduling, and deterministic report generation. Rust is the selected implementation language; measured applications can use any supported language.
- **Docker Engine API:** enforce limits, inspect container state, collect available stats, and manage labeled resources. Docker socket access is powerful; document its implications and support rootless setups where practical.
- **k6 adapter:** reuse established workload scripts and thresholds. Keep the workload process outside the target's resource budget.
- **React + TypeScript + Vite:** an accessible comparison matrix and per-trial evidence view, bundled for local use.
- **Local versioned JSON bundles:** preserve raw trial evidence and derived results without introducing a hosted database.

## Measurement methodology

1. Validate image availability, Docker capability, host capacity, workload, and health check configuration.
2. Record CPU, memory, architecture, operating system, virtualization, Docker version, image digests, and test configuration.
3. Run baseline and candidate sequentially on the same host. Alternate their order across repetitions to reduce order bias.
4. Reset declared fixtures, warm up each trial, then measure for the configured interval. Keep supporting service versions fixed.
5. Check that the load generator itself is not saturated. Mark trials inconclusive when setup or host interference invalidates them.
6. Report per-trial data, dispersion, threshold outcomes, and the aggregation policy. Require enough valid repetitions before declaring a regression.

An OOM finding requires container/cgroup evidence; a process exiting with code 137 alone is insufficient. Memory sampling can miss short peaks. A smaller working set under one request mix does not establish a safe production limit. Supporting services and shared host resources can still create contention and must be described.

## Implementation roadmap

### 0. Validate the experiment

- Prepare a stable HTTP fixture, an allocation regression, and a CPU regression.
- Demonstrate resource enforcement and distinguish OOM from manual termination.
- **Exit criterion:** repeated baseline/candidate trials recover the deliberately introduced regression and show raw evidence.

### 1. Build the reliable runner

- Implement config validation, health readiness, labeled resource lifecycle, cancellation, timeouts, cleanup, and immutable run manifests.
- Add k6 workload execution and structured metric ingestion.
- **Exit criterion:** failed and cancelled runs leave no unintended resources and clearly explain their failure stage.

### 2. Build comparisons and CI output

- Implement budget matrix evaluation, declared thresholds, repetition policy, and inconclusive outcomes.
- Export machine-readable results with a stable schema and concise human summaries.
- **Exit criterion:** identical evidence produces identical decisions and missing evidence cannot silently pass.

### 3. Build the full local UI

- Show baseline/candidate outcomes per budget, with latency/error/memory details and individual repetitions.
- Provide filters, light/dark themes, accessible chart alternatives, cancellation, and report export.
- **Exit criterion:** every matrix cell links to the measurements and policy behind it.

### 4. Release and validate on real services

- Publish checksummed binaries, example workloads, supported platform documentation, and CI recipes.
- Trial on services in at least two implementation languages.
- Add workload adapters or supporting-service orchestration after the HTTP/k6 path is dependable.

## Testing strategy

Test lifecycle failures, unready services, metric gaps, malformed load results, unavailable cgroups, image failures, host noise, Docker Desktop metadata, OOM attribution, and cancellation. Use controlled regression fixtures for the measurement engine and browser tests for matrix-to-evidence navigation. Keep actual benchmark trials separate from ordinary unit-test CI.

## Existing tools and differentiation

Docker already enforces resource constraints; k6 already generates load and evaluates thresholds. Kubernetes tools including Kruize and Goldilocks address resource optimization and recommendations. Headroom should focus on a developer-controlled, before/after release comparison under explicit budgets, with low setup effort and inspectable trial evidence.

- [Docker: resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)
- [k6: thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/)
- [Kruize Autotune](https://github.com/kruize/autotune)
- [Goldilocks](https://github.com/FairwindsOps/goldilocks)

## Non-goals for the first release

- Automatically changing production resource limits or cloud infrastructure.
- Replacing observability, profiling, or all load-testing platforms.
- Estimating cloud bills from laptop measurements.
- Claiming general capacity from one workload or one hardware configuration.
- Executing untrusted images safely without an appropriate isolation environment.

## Contribution and privacy

Useful contributions include reproducible workloads, controlled regressions, engine compatibility reports, and examples of actionable release findings. Keep secrets out of image arguments, workload scripts, exported logs, and reports. Never run measurements against production by default.

## License

MIT. See [LICENSE](LICENSE).
