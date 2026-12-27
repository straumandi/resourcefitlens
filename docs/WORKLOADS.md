# Workloads

A plan uses either the built-in workload (`"requestPath": "/work"`: one GET per iteration) or one user-supplied k6 script (`"workload": {"script": "checkout.js"}`), never both. The built-in workload stays the quickest way to try the product. [fixtures/workloads](../fixtures/workloads) contains complete example scripts and plans: `checkout.js` uses GET requests, while `create-order.js` sends a JSON POST and checks the fixture's response. Preview the latter with `cargo run -- plan fixtures/workloads/create-order.plan.json`.

## The script contract

Most existing k6 scripts need small changes. ResourceFitLens owns everything that must be identical for both versions, so the comparison is fair and bounded.

| The script provides                                                                                    | The runner provides                                                                                                                             |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `export default function (data)`: one iteration, any number of requests                                | `options`: a `constant-arrival-rate` scenario named `measured` with the plan's iterations/s and duration, 20–50 VUs, 30 s setup/teardown limits |
| Optional `export function setup()` and `teardown()`                                                    | `handleSummary`, and thresholds that produce `scenario:measured` submetrics                                                                     |
| Requests to `` `${__ENV.TARGET}/path` ``                                                               | `TARGET=http://target:<port>`, the private network alias of the variant under test                                                              |
| Imports from `k6`, `k6/http`, `k6/metrics`, `k6/crypto`, `k6/encoding`, `k6/execution`, `k6/data` only | The pinned k6 1.0.0 image (`grafana/k6@sha256:f212…`), read-only, all capabilities dropped                                                      |

**Refused before any Docker operation**, with the rule named: remote (`https://…`), relative or npm imports, `require`/dynamic imports of anything else; exporting `options` or `handleSummary`; any literal `http://`, `https://`, `ws://` or `wss://` URL (hardcoded external targets); scripts that never use `__ENV.TARGET`; `open()` data files; `__ENV.K6_*` configuration; control characters; non-UTF-8 text; scripts over 64 KiB (bundles are not supported). The script must be a regular file inside the plan's folder; absolute paths, `..` and symlinks are refused. The check is conservative text matching, not a JavaScript parser: a valid script that trips a rule (for example a URL inside a comment) needs rewording.

## Phases and counters

1. **Readiness** uses the built-in single-request probe against `healthPath`. Your script does not run.
2. **Warmup** (optional) runs your script for `warmupSeconds` in its own k6 run. Its numbers are discarded; the target keeps its warm state.
3. **Measurement** runs your script again for `durationSeconds`. Only `scenario:measured` submetrics are recorded: requests, iterations, p95 latency and error rate. `setup()` and `teardown()` requests carry no scenario tag, so they are excluded. Verified on a real engine: a run with 7 setup requests, 20 measured requests and 1 teardown request reported 20.

`setup()` and `teardown()` run once per warmup run and once per measured run, against the variant under test. **Data and reset:** the target container is created fresh for every trial and removed afterwards, so no application state survives between trials or variants. A target with external state (databases, caches) is not supported yet.

Generator health compares completed measured **iterations** with the scheduled `iterations/s × duration`; dropped iterations or less than 80 % completion mark the trial's generator unhealthy, and the trial cannot pass.

## Preview and consent

`resourcefitlens plan <plan.json>` validates the script without contacting Docker and prints its name, SHA-256, size, imports, whether it has `setup`/`teardown`, the number of k6 runs, scheduled iterations, and the risks. `run --trust` re-reads and re-validates the same file and records its identity. Review the script before `--trust`: **it is code**. It runs in the generator container with access to the target network, no host mounts and no added capabilities. Outbound network access is not restricted: literal-URL checks do not prevent a script from constructing an external address. Consent and containers are not a security sandbox.

## Recorded identity

Every experiment produced by the runner carries `workloadIdentity`: kind (`builtin` or `script`), script name, SHA-256 and size, the generator image ID, k6 version, iterations/s, measured and warmup seconds, and the phase policy. The inspector shows it under **Workload**. Imported evidence can never supply a script: bundles are analysis-only, and only a plan file passed to `run --trust` executes anything.

## Failures

A script that throws at load time, or a k6 run that exits non-zero, fails that trial with the bounded, redacted k6 diagnostic; the experiment is saved as `failed` (never a pass) and owned resources are removed. Logs are bounded (2 MiB stdout, 1 MiB stderr) and each k6 run has a deadline of its duration plus 30 s. Cancellation and crash recovery follow [RUNNER.md](RUNNER.md).

Evidence: `tests/workloads.test.mjs` (contract and runner wiring), `pnpm test:engine` on a real engine (example workload with measured-only counters, broken script), recorded in [evidence/workload-engine.json](evidence/workload-engine.json); the CI `engine` job runs the example workload plan on Linux.
