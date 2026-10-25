# Experimental Docker/k6 adapter

This is an opt-in prototype behind `resourcefitlens run ... --trust`. **Full release validation is outstanding.** Main has a limited Linux CI smoke and a limited Docker Desktop arm64 preflight/identity smoke recorded in [DOCKER_PREFLIGHT.md](DOCKER_PREFLIGHT.md); the complete controlled release matrix remains outstanding. The automated protocol double checks orchestration behavior, not real enforcement or benchmark quality. Do not use this preview as a production release gate without validating it on your host.

## Supported preview path

One HTTP target per trial, no supporting services, no host mounts, no supplied workload scripts, and no persisted application state. A bounded built-in k6 constant-arrival-rate workload sends GET requests to the target's private-network alias. The selected local Unix-socket context is inspected and pinned before execution; remote contexts and platform emulation are rejected. This is not a sandbox for hostile images.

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

Commands are invoked as argument arrays, not shell strings, with deadlines and bounded output. Ctrl+C stops the active future and performs owned cleanup. Errors preserve the collected partial experiment, recorded with `completion: failed` or `cancelled` and the planned repetition count, so its analysis is inconclusive rather than a pass. A process crash can leave labeled resources and a ledger:

```sh
cargo run -- cleanup --ledger experiment.owned.json
```

The Docker ownership protocol deliberately retains the internal `headroom-<run-id>-` prefix and `dev.headroom.run` label for name/label ownership continuity. Ledgers must also contain a pinned endpoint/daemon; legacy ledgers require manual inspection before recovery. These are stable internal identifiers, not the displayed product name.

Cleanup validates UUID/name scope and matching `dev.headroom.run` labels before removing resources. It never uses global prune. If ownership or engine state is ambiguous, it stops instead of guessing. The cleanup command retains the ledger; a successfully completed runner removes it. Interrupted container-start operations and daemon failures still require real-engine crash/cancellation validation.

## Measurements and limits

- k6 1.0.0 custom summary: measured request count, error rate, per-trial p95, and dropped-iteration count where emitted.
- Target inspection: configured memory/NanoCPU limits and final `State.OOMKilled`/exit status.
- Generator health screen: no reported dropped iterations and at least 80% of the configured request count completed. This is a limited screen, not proof of spare host/generator capacity.
- Host description: Docker OS/architecture/operating-system/CPU/memory metadata, including VM descriptions when the engine exposes them.
- **Unavailable:** peak container memory, CPU utilization/throttling, full generator utilization, host contention, full image-signature verification, and raw distribution pooling. These are not fabricated.

A target OOM before readiness is a setup failure, not a completed measured trial. OOM during load may also make generator completion insufficient; the conservative policy can keep that trial inconclusive. A manual exit 137 without `OOMKilled=true` is a target failure. Future real-engine validation must preserve final evidence even when generator capture fails.

## Release gates

Validate actual CPU/memory enforcement, Docker Desktop/rootless behavior, warmup separation, OOM/manual-kill distinction, concurrent-host noise, saturation, cancellation, daemon loss, and recovery on controlled Linux runners. Do not promote the runner from experimental until those observations reproduce the intended fixture behavior. User-supplied k6 workloads, reset contracts, supporting services, stronger resource ledgers, and portable packaging remain later milestones.

Resource sampling during the measured phase, its units and validity rules are described in [RESOURCE_EVIDENCE.md](RESOURCE_EVIDENCE.md).
