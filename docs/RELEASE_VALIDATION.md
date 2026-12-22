# Packaged release validation on real services (#17)

`pnpm validate:release` extracts the archive built by `pnpm package` into a path with spaces
and drives **only the packaged binary** against a real local Docker engine, with two services
in different languages. Evidence: [evidence/release-validation-macos.json](evidence/release-validation-macos.json)
and the experiment bundles in [evidence/release-validation/](evidence/release-validation/).

```sh
docker build -t resourcefitlens-fixture:baseline fixtures/http
docker build --build-arg VARIANT=candidate -t resourcefitlens-fixture:candidate fixtures/http
docker build -t resourcefitlens-python:baseline fixtures/services/python
docker build --build-arg VARIANT=candidate -t resourcefitlens-python:candidate fixtures/services/python
docker pull grafana/k6@sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279
pnpm package
pnpm validate:release --out docs/evidence/release-validation-macos.json
```

## Services

| Service                                                           | Candidate change                                   | Base image                                                  |
| ----------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| Node HTTP (`fixtures/http`)                                       | 25 ms of process CPU per request                   | `node:24-alpine`                                            |
| Python orders (`fixtures/services/python`, standard library only) | Retains 2 MiB per request in a never-evicted cache | `python:3.13-alpine` (`sha256:bf12ecc0…0741` when recorded) |

## Recorded on macOS arm64, Docker Desktop 29.8.2 (cgroup 2, 14 CPUs)

| Scenario                           | Result with the packaged binary                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Node unchanged pair                | `stable`, p95 0.4–0.5 ms across six trials (observed noise on this host)                                      |
| Python unchanged pair              | `stable`, p95 0.5–0.7 ms                                                                                      |
| Node CPU regression, 13 req/s      | `regression` at 0.5 CPU (p95 up to about 530 ms); `stable` at 2 CPUs                                          |
| Python memory regression, 20 req/s | `regression` at 128 MiB (every candidate trial `oom`, `OOMKilled=true`); `stable` at 512 MiB                  |
| User k6 script (`orders.js`)       | Runs against the Python service; two requests per iteration, measured counters exclude setup                  |
| Image not present locally          | Refused before anything is created, exit 2: "Local image … unavailable; provision it explicitly …"            |
| Ctrl+C while measuring             | Evidence saved as `cancelled`, every owned resource removed, ledger removed (a later `cleanup` finds nothing) |
| Offline report and export          | Every bundle compares again without Docker; JSON and HTML exports contain no local paths                      |
| Run through `session --allow-runs` | Started through the run API, phases `preparing → … → cleanup → complete`, evidence fetched                    |

Every scenario also checks that no container or network owned by the tool remains. The
browser workflow itself (review, consent, progress, cancel, inspect) runs against the packaged
binary in `pnpm test:packaged-ui`; with the Docker protocol double, not a real engine.

The Python memory scenario first came out `inconclusive`: every candidate trial was OOM-killed,
but the dying target left the generator with dropped work. That confirmed, in a second
language, the outcome-precedence fix from #11 (terminal target state before generator health),
which this validation includes.

## Recorded on Linux x64, Docker Engine 28.0.4 (Ubuntu 24.04, cgroup 2, 2 CPUs)

Recorded 21 December 2026 by the [`Release candidate validation` run](https://github.com/straumandi/resourcefitlens/actions/runs/50910067317) of PR #71 on a
shared CI runner. Evidence: [evidence/release-validation-linux.json](evidence/release-validation-linux.json)
and [evidence/validation-engine-linux.json](evidence/validation-engine-linux.json). The
"shared developer host" note inside the second file is fixed text written by the test tool.

| Scenario                           | Result with the packaged binary                                            |
| ---------------------------------- | -------------------------------------------------------------------------- |
| Node unchanged pair                | `stable`, p95 0.6–0.7 ms                                                   |
| Python unchanged pair              | `stable`, p95 0.7–0.8 ms                                                   |
| Node CPU regression, 11 req/s      | `regression` at 0.25 CPU (p95 up to 571.8 ms); `stable` at 1 CPU           |
| Python memory regression, 20 req/s | `regression` at 128 MiB (every candidate trial `oom`); `stable` at 512 MiB |
| User k6 script (`orders.js`)       | `stable`, p95 0.7–0.9 ms                                                   |
| Image not present locally          | Refused, exit 2                                                            |
| Ctrl+C while measuring             | Evidence saved as `cancelled`, ledger removed after cleanup                |
| Run through `session --allow-runs` | Completed through every phase, evidence fetched                            |

The same run passed all eight controlled scenarios and both packaged browser journeys
(complete a run; reload and cancel another) with real Docker and k6.

## Not established

- **Controlled measurement hosts.** These were a shared developer machine and a shared CI runner. The
  ranges above are observed noise on them, not benchmark quality, overhead guarantees or thresholds for other hosts.
- **Rootless, remote and other architectures** stay unsupported (preflight refuses them); see
  [compatibility](COMPATIBILITY.md).

## Independent first-use review — 26 October 2026

A reviewer with no prior context, only the macOS arm64 archive and two local images
(`resourcefitlens-python:baseline` and `:candidate`), verified and extracted the archive,
wrote and validated a plan from the packaged docs, ran it, and reached a conclusion about a
minute after extracting: the candidate used about 7x the memory (sampled peak 93.8 MiB against
13.4 MiB) but stayed within 128 MiB. A follow-up plan started from the browser API at 64 MiB
showed the regression: the candidate trial was `oom` with `OOMKilled=true` and exit 137. Offline
compare and HTML export worked, the export refused to overwrite, and no container or network of
the tool remained.

Findings and resolution:

| Finding                                                                                      | Resolution                                                                                                                        |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The README never mentions `session`; RUN_API.md does not say where the credential comes from | Fixed: README "Runs from the browser" section; RUN_API.md names the link fragment                                                 |
| README examples use `cargo run --`                                                           | Fixed: the runner section says to use `bin/resourcefitlens` from an archive (the analysis quick start already used archive paths) |
| "HTML export is a standalone readable JSON evidence document" was confusing                  | Reworded                                                                                                                          |
| A garbled sentence in RUNNER.md                                                              | Fixed                                                                                                                             |
| Human `compare` output hid OOM and exit evidence                                             | Fixed: each budget lists OOM-killed and failed exits per variant (test in `outcomes.test.mjs`)                                    |
| Refusing to overwrite an export printed only "File exists (os error 17)"                     | Fixed: the message names the file and the fix (assertion in `integration.test.mjs`)                                               |
| Session shutdown said "cancelling the active run" with no active run                         | Fixed: printed only when a run is active                                                                                          |
| Event `sequence` numbers skip                                                                | Documented: they are run revisions, which also count non-event changes                                                            |
| Plans with one repetition validate without a warning                                         | Not changed: the policy decides how many valid trials it needs; one-trial plans are allowed for quick checks                      |
| Old protocol-double processes from test runs were still running on the machine               | Fixed separately: straumandi/resourcefitlens#54                                                                                   |

## Fresh Linux and packaged-browser campaign

The `Release candidate validation` workflow runs on a native Ubuntu x64 runner for PRs
changing this campaign or its packaging boundary and can be run manually for
future candidates. It builds and smoke-tests the archive, provisions the declared
Node/Python fixtures and pinned k6 image, runs the controlled failure corpus and
two-language campaign, then exercises the **packaged browser with real Docker**.
Artifacts retain the scenarios/bundles and browser screenshots/traces.

`pnpm test:release-browser` is opt-in: use an idle supported local engine and the
provisioned `resourcefitlens-fixture:baseline`/k6 images after `pnpm package`.
It requires keyboard consent, follows actual measured progress, completes a run,
reloads/cancels another, inspects conservative evidence, checks both themes/axe
and mobile layouts, and verifies cleanup. Existing ordinary `@live` browser tests
continue to use protocol doubles; they are not relabelled as engine evidence.

A successful shared CI campaign establishes behavior on that recorded host, not
controlled-host noise, measurement overhead or universal sizing thresholds.
Keep the runner experimental until controlled-host acceptance evidence exists; the
owner accepted launching v0.1 with that label on 22 December 2026. A future workflow definition being
present is not a passed run; link the actual candidate run and artifacts.

### 15 November 2026 local result

Packaged browser completion/cancellation against real Docker/k6 passed (2 tests).
The two-language CLI campaign failed its small-budget Node CPU regression
expectation: all trials passed, p95 1.1–62.3 ms versus a 150 ms SLO. Node and
Python unchanged pairs passed; subsequent scenarios were not reached. This was
a host-sensitive fixture calibration defect (fixed loop iterations varied across
hosts) combined with the 2-CPU budget exceeding `cpus - 1` on a 2-CPU Linux runner.

### 22 November 2026 calibration and local result

- **Host-independent CPU fixture and 2-CPU host compatibility:** `fixtures/http/server.mjs`
  and `fixtures/validation/server.mjs` now measure 25 ms of process CPU time
  (`process.cpuUsage()`) per candidate request instead of a host-dependent iteration
  count, and both `tests/validation.test.mjs` and `tools/release-validation.mjs`
  compare `0.25 CPU` against `1 CPU` at 11 req/s (preserving the 4x ratio and all
  SLOs while fitting `cpu <= cpus - 1` on a 2-CPU Ubuntu runner as well as macOS).
- **Early-exit target sampling:** when a limit-verified target dies during measurement
  (`OOMKilled=true` or nonzero exit) before the ~1 s Docker stats stream emits a sample
  and no stream error occurred, `targetResources` stays honestly unavailable
  (`samples: 0`, `peakWorkingSetMiB: null`) instead of masking the observed terminal
  target failure as a collection error. Surviving targets without samples and any
  stats stream error remain `Invalid`.
- **macOS arm64 (Docker Desktop 29.9.2, cgroup 2, 14 CPUs):**
  - `pnpm test:validation`: all 8 controlled scenarios passed (`cpu-quota` regression at
    0.25 CPU with p95 470–705 ms and 38–47 throttled periods, stable at 1 CPU;
    `memory-limit`; `exit-codes` both-fail with `oomKilled=false`; `readiness`;
    `saturation`; `zero-traffic`; `collection-failure`; `unchanged-pair`).
  - `pnpm validate:release`: all 8 scenarios passed on the packaged binary (`node-unchanged`
    p95 0.5–0.8 ms, `python-unchanged` p95 0.5–0.9 ms, `node-cpu-regression` regression
    at 0.25 CPU up to 554.4 ms and stable at 1 CPU, `python-memory-regression` OOM at
    128 MiB and stable at 512 MiB, `python-user-workload`, `missing-image`,
    `cancel-and-recover`, `session-api-run`).
  - `CI=1 pnpm test:release-browser`: both packaged real-engine browser journeys passed
    (light completion, dark reload/cancellation).
- Native Linux x64 CI (`Release candidate validation`) runs on the PR head; controlled
  measurement hosts and owner acceptance remain separate gates and the runner stays
  experimental.
