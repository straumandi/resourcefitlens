# Implementation status

This is a main-based packaged preview, not a published release. Date and exact
check evidence live in [the release record](RELEASE_CHECK_RECORD.md); that record
must be refreshed for each final release commit rather than copying old test counts.

## Available

- Rust schema-1 evidence comparison, JSON/portable HTML export, side-effect-free
  plan validation and a local authenticated evidence inspector.
- Generated browser types/validators from canonical Rust schemas; strict boundary
  validation, body/text limits, escaped exports and redacted runner diagnostics.
- One engine verdict (`verdict.outcome`/`exitCode`/`summary`) drives CLI human
  output, `--json`, exit codes and the UI; bundles record planned repetitions and
  capture completion so partial or cancelled runs cannot pass. See
  [outcome semantics](OUTCOMES.md) and [CI usage](CI.md).
- Illustrative sample, per-budget/version/trial evidence, honest median-of-trial-p95,
  keyboard/tabs/search/export and both themes/mobile layouts.
- Experimental trusted Docker/k6 built-in HTTP runner: local images, target IDs,
  readiness, separate warmup/measurement, inspected configured limits/final state,
  partial output and owned-resource ledger cleanup.
- Ownership-safe lifecycle (#9): durable atomic ledger and per-trial checkpoint,
  Ctrl+C/SIGTERM cancellation that records the in-flight target's final state,
  label-discovered conservative cleanup with an exact residual inventory, and
  real-engine fault injection (`pnpm test:engine`). See [runner](RUNNER.md).
- User-supplied k6 workloads (#8) under an explicit, validated contract with
  plan-time identity/risk preview, measured-only counters and recorded workload
  identity. See [workloads](WORKLOADS.md).
- Measured-phase target and generator resource samples from the Docker Engine stats
  stream (sampled peak working set, CPU utilization, throttling) and a
  generator-saturation validity rule. See [resource evidence](RESOURCE_EVIDENCE.md).
- Controlled real-engine validation (#11, `pnpm test:validation`): CPU-quota and
  memory-limit regressions, OOMKilled versus exit 137 and crashes, readiness failure,
  generator saturation, zero traffic, collection failure and a stable pair, observed on
  Docker Desktop arm64. See [runner](RUNNER.md#controlled-real-engine-validation-11).
- Browser-startable experiments API (#12): `session --plan … --output-dir … --allow-runs`
  offers CLI-validated plans by ID, starts one only with consent for its digest,
  reports phase/trial progress without invented ETA, cancels through the runner's
  ordered cleanup and surfaces leftovers as `cleanupFailed`. See [run API](RUN_API.md).
- Release UI states (#14): pinned visual baselines ([visual testing](VISUAL_TESTING.md)),
  live journeys against the packaged binary, keyboard-only and focus-restoration
  checks and an [accessibility record](ACCESSIBILITY.md).
- Browser run workflow (#13): the inspector's **Run an experiment** panel reviews a
  CLI-loaded plan (images, workload identity, budgets, policy, trials, risks, digest),
  starts it only after explicit consent, shows phases and trial counts without an
  ETA, cancels, survives a reload or lost connection, and opens partial or final
  evidence as a measured run. Plans are authored as files; choosing images, budgets
  and policy in the browser is not implemented.
- Docker preflight and pinned endpoint/daemon identity checks; see
  [preflight/identity evidence](DOCKER_PREFLIGHT.md).
- Self-contained macOS arm64/Linux x64 archive tooling, inventories/checksums,
  extracted-install smoke, manual draft-release workflow and manual-only Pages.
- [Compatibility/troubleshooting](COMPATIBILITY.md), contributor/support/conduct
  guidance and non-sensitive bug/feature forms. Private security intake is blocked
  until the owner verifies a route; see [SECURITY.md](../SECURITY.md).

## Evidence limits and pending work

Main's successful Linux CI smoke and the limited Docker Desktop arm64
preflight/identity smoke are limited real-engine evidence. Protocol-double checks
validate calls/ownership, not performance or enforcement; illustrative values are
not measurements. Sampled peak working set and CPU/throttling are stats-stream
samples, not exact application peaks or proof of enforcement.

Full host/generator utilization, stateful-target
reset/support services, in-browser plan authoring, controlled-host noise and Linux runs of the
[controlled validation](RUNNER.md#controlled-real-engine-validation-11),
an automated daemon-restart drill, Linux real-engine recovery runs and a complete
launch-platform matrix remain
release work. Rootless/Desktop variants and other versions require real evidence.
A configured quota is not proof of measurement-time enforcement. The runner stays
experimental and does not recommend production capacity or statistical significance.

## Release gates

No release, npm/crates package or Pages publication was performed by this task.
The repository remains private. Before public launch, verify both final platform
artifacts, private security intake, complete real-engine evidence and distribution
license/notice requirements, then obtain the owner's separate publication decision.
The [implementation plan](IMPLEMENTATION_PLAN.md) is the broader roadmap; commands
and endpoints there may be proposals. Use README/--help for current commands.
