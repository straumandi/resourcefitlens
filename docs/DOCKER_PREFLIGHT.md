# Docker boundary and adapter decision (#7)

The runner remains experimental. Context/image/capability preflight and the
committed Docker Desktop arm64 identity smoke narrow its accepted inputs; they
are not proof of full benchmark validity or Linux support. Native Linux x64
validation, saturation/host interference, OOM under load, daemon failure during
collection, and full cancellation/recovery release gates remain outstanding.

## Selection, identity and failure behavior

`plan` is pure validation: no Docker calls, container/network creation, pulls or
files written. It prints trial count, aggregate measured/warmup time, scheduled
requests and maximum readiness attempts before `run --trust`. Bounds are 1–24
budgets, 1–10 repetitions (at least policy minimum), at most 120 total trials,
1–120 seconds measured, 0–30 seconds warmup, 1–200 requests/s, and at most 3600
aggregate measured plus warmup seconds. Readiness/setup/cleanup add bounded work;
CPU quotas do not reserve cores.

After explicit trust the runner reads `docker context show` and inspects that
named context. Only `unix:///` endpoints are accepted. `DOCKER_CONTEXT` may select
a local context; DOCKER_HOST/API_VERSION/DEFAULT_PLATFORM/TLS overrides are
rejected. Remote TCP/SSH contexts and Windows pipes are unsupported. All later
calls use the pinned `--host` socket with overriding environment variables removed;
changing ambient context cannot redirect the experiment or cleanup. The daemon
ID is checked again before trials and cleanup. A replacement daemon stops the run
and preserves the ledger; recover only after restoring/verifying the original
engine. A socket proxy deliberately forwarding elsewhere is outside this local
endpoint trust boundary.

Read-only preflight rejects missing/inaccessible daemon or images, wrong image
OS/architecture, unknown cgroup/limits and insufficient VM resources before any
container/network exists. No automatic pulls or platform emulation occur. The
acceptance gate recognizes Docker 24–29/API 1.43–1.56, Linux cgroup 1/2, native
arm64/amd64, advertised memory/swap/CFS quota/period support and non-rootless
engines. These are validation bounds, **not a tested version matrix**: the actual
local evidence is Docker Desktop 4.95.0 / Engine 29.8.2 / API 1.56 / cgroup 2 /
arm64 only. Other accepted combinations need real verification before support
claims. Unknown capability fields fail closed. Each target's image, Memory,
MemorySwap and NanoCpus are inspected against the request before readiness/load.
Inspection and advertised support do not prove workload-time kernel enforcement.

One CPU and at least 25% VM memory are kept outside each target budget for the
separate generator/engine. Oversized budgets fail with guidance to increase Desktop
resources or lower the budget. This guard cannot establish spare generator/host
capacity; host interference and utilization remain unavailable.

Target image IDs, repository digests (empty for an unpushed local build is valid),
OS and architecture are inspected once. Trials use the immutable IDs and explicit
native `--platform`, so later tag changes cannot switch the run. Target repository
digests describe local metadata; they are not registry-signature verification.
The generator is selected by the official k6 1.0.0 multi-platform index digest:

```text
grafana/k6@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279
```

The registry manifest was checked with `docker buildx imagetools inspect
grafana/k6:1.0.0` (read-only). Its arm64 manifest is
`sha256:0cf6787531f8e24e8f4b68dd6d0552f287d4c4d2c7b0712087d0d1c69e419afe`;
amd64 is `sha256:72f3a1dc3499819a5c608883f46e4ad8f464ba433969c45bcc97500f7e6a58dc`.
Provision the index explicitly; the runner uses `--pull=never`:

```sh
docker pull grafana/k6@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279
```

A separate **trusted execution gate** runs that resolved ID's `version` in an
owned, read-only, network-disabled `--rm` container and requires k6 v1.0.0.
This actual-version probe necessarily creates a transient container; it is not
part of side-effect-free plan/read-only preflight. A mismatch cleans the probe
and prevents networks, targets and measurement. The script contract is k6 1.0.0
`handleSummary` JSON on stdout, logs on stderr, with `metrics.*.values` request
count, `p(95)`, failure/check rates. Missing/invalid required metrics fail capture;
no empty measurement can silently pass. Generator utilization remains unknown.

## Recording and recovery

The experiment's host summary records context, Engine/API, architecture, VM
capacity and cgroup. A paired `experiment.preflight.json` records the run ID,
redacted local endpoint, daemon identity, kernel/OS, enforcement capabilities,
all three immutable image identities/digests and the validated k6 version.
This diagnostic sidecar is not an imported report contract or an execution input.
Keep it with the experiment when reviewing provenance. Review local identifiers
and repository names before sharing either file.

The private ownership ledger contains the original unredacted socket and daemon
identity for safe recovery. Never publish it as a portable report. Cleanup stays
on that socket and checks daemon identity plus resource name/label ownership.
Older ledgers without a pinned endpoint/daemon are refused with manual inspection
guidance: a name/label alone does not prove which daemon owns a past experiment.
Daemon loss or incomplete cleanup retains the ledger; no global prune is used.

## CLI bridge versus typed Engine client

| Need                         | Current CLI boundary                                                  | Typed Engine client (e.g. Bollard)                                       |
| ---------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Context selection            | Docker's context resolver, then explicit socket pin                   | Must implement/verify context and TLS/config precedence                  |
| Image/limit/state inspection | Bounded JSON, explicit validation, real Engine smoke                  | Strong response models; still needs runtime capability validation        |
| Stats/events                 | Could stream CLI JSON with bounded parsing                            | Typed streaming APIs fit future sampling/events better                   |
| Cancellation                 | Current bounded subprocesses + ledger cleanup; daemon identity pinned | Cancels HTTP streams, but doesn't cancel remote containers automatically |
| Cleanup/daemon loss          | Same socket, identity and ownership checks, retained ledger           | Same ownership/recovery obligations; library alone cannot prove cleanup  |
| Cost / compatibility         | Existing dependency; no new runtime/service                           | New Rust dependency graph, version/API/socket compatibility work         |

Decision: retain and harden the CLI bridge for this bounded preflight scope.
A rewrite now would add context/config and cancellation compatibility work without
adding currently missing measurements. Reconsider a typed adapter when actual
stats/events collection needs streaming ownership; prove it against both native
Linux and Docker Desktop then. This is fit/correctness/maintenance reasoning, not
a claim the CLI is inherently safer. No generic registry/trait layer was added.

Primary references: [Docker contexts](https://docs.docker.com/engine/manage-resources/contexts/),
[Engine API](https://docs.docker.com/reference/api/engine/version/v1.56/),
[k6 custom summaries](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/).

## Reproduction and evidence

Build fixtures with distinct tags to avoid changing another experiment's tags:

```sh
docker build -t resourcefitlens-issue7:baseline --build-arg VARIANT=baseline fixtures/http
docker build -t resourcefitlens-issue7:candidate --build-arg VARIANT=candidate fixtures/http
cargo build --locked
target/debug/resourcefitlens plan docs/evidence/docker-preflight/plan.json
target/debug/resourcefitlens run docs/evidence/docker-preflight/plan.json --output /tmp/issue7-experiment.json --trust
```

Use a fresh output path. The committed plan uses 128 MiB/1 CPU, 3 repetitions per
variant, 1s warmup and 2s measured at 10 requests/s. Sanitized real outputs and a
cleanup/identity verification result are adjacent. No user images, caches,
containers or networks are pruned. Fixture images are intentionally left for
review; only per-run owned resources are removed by the runner.
