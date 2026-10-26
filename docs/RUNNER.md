# Experimental Docker/k6 adapter

This is an opt-in prototype behind `resourcefitlens run ... --trust`. **Full release validation is outstanding.** Main has a limited Linux CI smoke and a limited Docker Desktop arm64 preflight/identity smoke recorded in [DOCKER_PREFLIGHT.md](DOCKER_PREFLIGHT.md); the complete controlled release matrix remains outstanding. The automated protocol double checks orchestration behavior, not real enforcement or benchmark quality. Do not use this preview as a production release gate without validating it on your host.

## Supported preview path

One HTTP target per trial, no supporting services, no host mounts, no persisted application state. Either the bounded built-in k6 constant-arrival-rate workload sends GET requests to the target's private-network alias. The selected local Unix-socket context is inspected and pinned before execution; remote contexts and platform emulation are rejected. This is not a sandbox for hostile images. or one user-supplied k6 script under the [workload contract](WORKLOADS.md).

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
- **Unavailable:** peak container memory, CPU utilization/throttling, full generator utilization, host contention, full image-signature verification, and raw distribution pooling. These are not fabricated.

A target OOM before readiness is a setup failure, not a completed measured trial. OOM during load may also make generator completion insufficient; the conservative policy can keep that trial inconclusive. A manual exit 137 without `OOMKilled=true` is a target failure. Future real-engine validation must preserve final evidence even when generator capture fails.

## Release gates

Validate actual CPU/memory enforcement, Docker Desktop/rootless behavior, warmup separation, OOM/manual-kill distinction, concurrent-host noise, saturation, cancellation, daemon loss, and recovery on controlled Linux runners. Do not promote the runner from experimental until those observations reproduce the intended fixture behavior. Reset contracts for stateful targets, supporting services, stronger resource ledgers, and portable packaging remain later milestones.

Resource sampling during the measured phase, its units and validity rules are described in [RESOURCE_EVIDENCE.md](RESOURCE_EVIDENCE.md).
