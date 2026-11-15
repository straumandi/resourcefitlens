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
| Node HTTP (`fixtures/http`)                                       | About 43 ms of extra CPU per request               | `node:24-alpine`                                            |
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

## Not established

- **Linux x64.** No Linux engine was available to this run. Repeat the commands above on a
  Linux host with Docker Engine and attach the evidence before release.
- **Controlled measurement hosts.** This was a shared developer machine. The ranges above are
  observed noise on it, not benchmark quality, overhead guarantees or thresholds for other hosts.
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
Keep the runner experimental and #11/#17 open until their full matrix and
controlled-host acceptance evidence exists. A future workflow definition being
present is not a passed run; link the actual candidate run and artifacts.

### 15 November 2026 local result

Packaged browser completion/cancellation against real Docker/k6 passed (2 tests).
The two-language CLI campaign failed its small-budget Node CPU regression
expectation: all trials passed, p95 1.1–62.3 ms versus a 150 ms SLO. Node and
Python unchanged pairs passed; subsequent scenarios were not reached. This is
a host-sensitive acceptance blocker, not a reason to change the verdict or relax
the assertion. Keep #11/#17 open pending fresh native Linux evidence and a
reviewed fixture/host calibration. Existing older evidence remains historical.
