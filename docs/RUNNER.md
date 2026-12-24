# Experimental Docker/k6 adapter

The runner is opt-in, behind `resourcefitlens run ... --trust`. It enforces the declared limits and detects memory and CPU-quota regressions with real Docker and k6 on macOS arm64 and Linux x64; see [controlled validation](#controlled-real-engine-validation-11) and [packaged release validation](RELEASE_VALIDATION.md).

It is **experimental** because its overhead and noise have not been measured on dedicated benchmark hosts, its scope is one HTTP target on a local engine, and plans are written as files. Rely on OOM kills and clear threshold failures, not on small latency differences, and do not use it as your only release gate.

## Supported preview path

One HTTP target per trial, no supporting services, no host mounts, no persisted application state. The workload is either the bounded built-in k6 constant-arrival-rate workload, which sends GET requests to the target's private-network alias, or one user-supplied k6 script under the [workload contract](WORKLOADS.md). The selected local Unix-socket context is inspected and pinned before execution; remote contexts and platform emulation are rejected. This is not a sandbox for hostile images.

The runner requires locally available target images and the digest-pinned k6 1.0.0 image documented in [DOCKER_PREFLIGHT.md](DOCKER_PREFLIGHT.md). It never pulls. All images are resolved to immutable native-architecture identities before scheduling; actual k6 version is checked in a separate owned isolated probe. See that document for capability gates, bounded plan totals, metadata sidecars and the CLI/typed-client decision.

```sh
# Explicitly build/pull only when you intend to run the experiment.
docker build -t resourcefitlens-fixture:baseline --build-arg VARIANT=baseline fixtures/http
docker build -t resourcefitlens-fixture:candidate --build-arg VARIANT=candidate fixtures/http
docker pull grafana/k6@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279

cargo run -- plan fixtures/resourcefitlens.plan.json
cargo run -- run fixtures/resourcefitlens.plan.json --output experiment.json --trust
cargo run -- compare experiment.json --open
```

No claim is made that the fixture's CPU change must fail the default threshold on every host. Its purpose is controlled validation, not a universal timing assertion.

## Lifecycle and ownership

The plan is validated before Docker operations. The runner creates an ownership ledger beside the output (`experiment.owned.json`), a labeled private network, one limited target at a time, and separate generator containers. It alternates baseline/candidate order on successive repetitions.

Readiness uses bounded single-request probes. Optional warmup runs separately from measurement; target state survives, while generator connections/VUs are reset. Measured counters are therefore from the measured invocation only. Container CPU quotas are not dedicated cores. Memory/swap are set equal, which must be validated for the local engine/cgroup capabilities.

Commands are invoked as argument arrays, not shell strings, with deadlines and bounded output.

### Progress for programs

By default `run` prints the Docker context and one line per trial on stderr, for people. `run --progress json` prints one JSON object per line on stderr instead, and nothing else. Stdout has the same summary in both cases.

```json
{"elapsedMs":0,"event":"started","schemaVersion":1,"totalTrials":4}
{"elapsedMs":0,"event":"step","step":"preparing"}
{"elapsedMs":1563,"event":"trialStarted","trial":1,"totalTrials":4,"budget":{"id":"128-1","memoryMiB":128,"cpu":1.0},"variant":"baseline","repetition":1}
{"elapsedMs":4176,"event":"step","step":"measuring","trial":1}
{"elapsedMs":10714,"event":"trialFinished","trial":1,"outcome":"pass"}
{"elapsedMs":43002,"event":"step","step":"cleanup"}
{"elapsedMs":44308,"event":"cleanupFinished","complete":true,"residual":[]}
{"elapsedMs":44319,"event":"finished","exitCode":1,"completion":"complete"}
```

These are lines from a real run, with most of the steps left out. `resourcefitlens schema --contract progress` prints the JSON Schema of a line.

- Steps are `preparing`, `readiness`, `warmup`, `measuring`, `collecting` and `cleanup`. A `step` line is written when the step begins, so the last line says what is happening now.
- `elapsedMs` is measured. There is no percentage and no estimated end.
- `trialFinished` has the outcome of the report. A trial that was cancelled or could not be set up is `invalid`.
- `finished` is the last line, also when the plan is refused or `--trust` is missing. It has the exit code of the command and the error. A process that ended without it was killed; see [crash and daemon loss](#crash-and-daemon-loss). Wrong command-line options are still reported as plain text.
- Secrets from the environment and the home directory are redacted, as in the evidence. Docker context, engine and image identities are in `<output>.preflight.json`.
- If the reader closes the pipe, the run continues and still cleans up.
- `schemaVersion` changes when a reader would break. New fields and events can appear without that; ignore what you do not know.

### Durable recovery information

- **Ledger** (`<output>.owned.json`): run ID, pinned endpoint and daemon ID, and every container/network name, each recorded _before_ the resource is created. It is replaced atomically and durably (unique temporary file, `fsync`, rename, directory `fsync`), so a crash at any instant leaves either the previous or the new ledger, never a partial one or a stale temporary that blocks the next write.
- **Checkpoint** (`<output>.partial.json`): the experiment so far, rewritten the same way after every trial and saved with `completion: failed`, so it is inconclusive by design. The ledger names it.
- On a normal or cancelled ending the experiment is written to `--output` first; only then are the checkpoint and (after complete cleanup) the ledger removed. If the output cannot be written, both stay and the error names them.

### Cancellation

Ctrl+C or SIGTERM: scheduling stops and the in-flight Docker CLI calls are dropped; the in-flight trial's target is inspected so its final `OOMKilled`/exit state is recorded (as a cancelled, unmeasured trial) **before** cleanup removes it; owned resources are then removed with bounded (30 s per call) Docker operations; the experiment is saved with `completion: cancelled`. A cancelled experiment never passes.

A browser-started run (`session --allow-runs`, see [RUN_API.md](RUN_API.md)) follows the same order when the browser cancels it or the session receives Ctrl+C/SIGTERM; the session exits only after cleanup and the final save.

### Crash and daemon loss

A killed runner leaves the ledger, the checkpoint and possibly owned resources. A daemon that disappears or is replaced fails the run; resources it may still hold stay in the ledger. Recover on the same engine with:

```sh
resourcefitlens cleanup --ledger experiment.owned.json
```

### Ownership-safe cleanup

Cleanup refuses to start on a different daemon (ID check), with a ledger that names anything outside the run's `resourcefitlens-<run-id>-` prefix, or with an invalid run ID. It then:

1. removes each ledger container and every container labelled `dev.resourcefitlens.run=<run-id>` whose name has the prefix (covering resources created just before a crash), but only after inspecting that its label matches;
2. removes the run's network the same way;
3. re-lists everything carrying the run's label and reports what remains.

The command prints each resource as `removed`, `absent` or `REMAINS` with the reason, and points to the checkpoint. A labelled resource with a foreign name, a name with a foreign label, or a resource that exists but cannot be inspected is never removed: it is reported and the command exits 2. It never prunes and never touches unlabelled or other runs' resources. Repeating it is safe. The ledger is kept for review.

Real-engine evidence: `pnpm test:engine` interrupts real runs with SIGTERM during measurement, Ctrl+C during readiness, and SIGKILL during measurement and right after network creation, then compares complete before/after container and network inventories. The last recording (Docker Desktop, Engine 29.8.2, arm64, cgroup 2) is in [evidence/recovery-engine.json](evidence/recovery-engine.json). Restarting the daemon mid-run is **not** exercised automatically, because it would disrupt every other container on the host; daemon replacement is covered by the protocol double, and daemon loss leaves the ledger as described above.

## Measurements and limits

- k6 1.0.0 custom summary: measured request count, error rate, per-trial p95, and dropped-iteration count where emitted.
- Target inspection: configured memory/NanoCPU limits and final `State.OOMKilled`/exit status.
- Generator health screen: no reported dropped iterations and at least 80% of the configured request count completed. This is a limited screen, not proof of spare host/generator capacity.
- Host description: Docker OS/architecture/operating-system/CPU/memory metadata, including VM descriptions when the engine exposes them.
- Sampled target and generator resources during the measured phase ([resource evidence](RESOURCE_EVIDENCE.md)).
- **Unavailable:** full generator utilization beyond the sampled stream, host contention, full image-signature verification, and raw distribution pooling. These are not fabricated.

A target OOM before readiness is a setup failure, not a completed measured trial. An OOM kill or unsuccessful exit during load is a target failure whatever the generator saw; a manual exit 137 without `OOMKilled=true` is `target_failed`, never `oom`. A failed workload collection keeps the target's final state. All three were observed on a real engine (above).

## Controlled real-engine validation (#11)

`pnpm test:validation` builds the controlled targets in `fixtures/validation` (one image per behavior, built from `VALIDATION_BASE`, default `node:24-alpine`), runs paired experiments through the real CLI and checks each verdict. The last recording ([evidence/validation-engine.json](evidence/validation-engine.json)) is Docker Desktop, Engine 29.8.2, arm64, cgroup 2, on a shared developer machine:

| Scenario (baseline → candidate)                      | Observed on the real engine                                                                                      |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| CPU quota: light → about 15 ms CPU per request, 36/s | `regression` at 0.5 CPU (CFS throttling recorded, candidate p95 up to about 400 ms); `stable` at 2 CPUs          |
| Memory limit: light → retains 4 MiB per request      | `regression` at 128 MiB: every candidate trial `oom` with `OOMKilled=true`, exit 137; `stable` at 512 MiB        |
| Self-inflicted SIGKILL → exit 1 crash                | `both_fail`: exit 137 with `OOMKilled=false` and exit 1 are both `target_failed`, never `oom`                    |
| Light → `/health` never ready                        | Setup failure: no measured trial, capture `failed`, exit 2                                                       |
| Light → 1.5 s responses at 100/s                     | Generator saturated (dropped work): candidate trials `inconclusive`, exit 2                                      |
| User script that sends no request                    | Zero measured requests: every trial `inconclusive`, exit 2                                                       |
| User script that throws at load                      | Collection failure: trial error kept with the target's final state (`OOMKilled=false`, exit 0), capture `failed` |
| Same image on both sides                             | `stable`; p95 across six trials 0.8–3.9 ms on this host, recorded as observed noise                              |

Two findings changed the product. Node as a container's PID 1 ignores a self-sent SIGKILL (the kernel protects a namespace's init), so the fixture runs the server under a shell. And a crashing target left the generator with dropped work, which read as `inconclusive` because generator health was checked first; the target's terminal state now comes first ([outcome semantics](OUTCOMES.md)).

The same eight scenarios pass on Linux x64 ([evidence/validation-engine-linux.json](evidence/validation-engine-linux.json), [CI run](https://github.com/straumandi/resourcefitlens/actions/runs/50910067317); Ubuntu 24.04, Engine 28.0.4, cgroup 2, 2 CPUs), with the current fixture: 25 ms of CPU per request at 11/s, `regression` at 0.25 CPU and `stable` at 1 CPU.

Limits of this evidence: shared hosts (a developer Mac and a CI runner), not controlled measurement hosts, so latencies show that limits act, not benchmark quality or thresholds for other machines. Rootless setups and daemon restarts are not covered. Malformed or missing k6 summaries are covered by the protocol double (`tests/integration.test.mjs`), not here. Locally the suite is opt-in; in CI it runs in the `Release candidate validation` workflow, not on every PR.

## Release gates

Enforcement, OOM versus manual kill, saturation and cancellation are reproduced on Docker Desktop and Linux. Before the experimental label can go, the runner still needs measured overhead and concurrent-host noise on controlled hosts, and recovery and daemon-loss runs on Linux. Reset contracts for stateful targets, supporting services, stronger resource ledgers, and portable packaging remain later milestones.

Resource sampling during the measured phase, its units and validity rules are described in [RESOURCE_EVIDENCE.md](RESOURCE_EVIDENCE.md).
