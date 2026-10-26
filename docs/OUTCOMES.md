# Outcome semantics

One pure engine (`crates/resourcefitlens/src/model.rs`, `analyze`) turns an evidence bundle into every displayed and automated decision. The CLI's human output, `--json`, its exit code and the browser UI all read the same report. None of them recompute decisions.

Decisions are made in four layers, each with its own vocabulary.

## 1. Trial: validity first, then measurement

Each trial is classified in this order. The first match wins.

| Evidence                                            | Outcome            | Counts toward the policy |
| --------------------------------------------------- | ------------------ | ------------------------ |
| `error` present (setup or collection failed)        | `invalid`          | no                       |
| Limits not verified                                 | `inconclusive`     | no                       |
| `oomKilled: true`                                   | `oom`              | yes, as a failure        |
| Nonzero exit code (137 alone is not OOM)            | `target_failed`    | yes, as a failure        |
| Generator health unknown or unhealthy               | `inconclusive`     | no                       |
| Final target state missing                          | `inconclusive`     | no                       |
| Zero or missing requests, missing p95 or error rate | `inconclusive`     | no                       |
| p95 > `p95MaxMs` or error rate > `errorRateMax`     | `threshold_failed` | yes, as a failure        |
| Otherwise                                           | `pass`             | yes                      |

The target's terminal state comes before generator health: Docker observes an OOM kill or an unsuccessful exit directly, and a dying target routinely leaves the generator with dropped or failed requests. On a real engine an exit-1 crash otherwise read as `inconclusive` instead of `target_failed` ([validation evidence](evidence/validation-engine.json)). Generator health still gates every measurement-based outcome.

Thresholds are inclusive. A p95 exactly at `p95MaxMs` passes, and an error rate exactly at `errorRateMax` passes.

## 2. Group: one version at one budget

| Condition, checked in order                     | Outcome                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| Fewer trials recorded than `plannedRepetitions` | `inconclusive`, even if the recorded trials would already decide it |
| Valid trials < `minValidTrials`                 | `inconclusive`                                                      |
| Failed valid trials > `allowedFailures`         | `fail`                                                              |
| Otherwise                                       | `pass`                                                              |

Every group carries a `reason` and its `plannedTrials` / `recordedTrials` / `validTrials` / `failedTrials`. A bundle is rejected outright when `minValidTrials > plannedRepetitions`, when a trial's repetition exceeds the plan, or when it contains duplicate variant/budget/repetition trials, unknown budgets, non-finite or out-of-range metrics, unknown fields or another schema version.

## 3. Cell: baseline versus candidate

| Baseline | Candidate                           | Cell                                         |
| -------- | ----------------------------------- | -------------------------------------------- |
| pass     | fail                                | `regression`                                 |
| fail     | pass                                | `improved`                                   |
| pass     | pass                                | `stable` (not statistical equivalence)       |
| fail     | fail                                | `both_fail` (not a newly introduced failure) |
| any      | inconclusive, or inconclusive / any | `inconclusive`                               |

## 4. Verdict: the whole report

| Condition, checked in order                      | Verdict        | Exit |
| ------------------------------------------------ | -------------- | ---- |
| `completion` is `cancelled` or `failed`          | `inconclusive` | 2    |
| Any cell `inconclusive`                          | `inconclusive` | 2    |
| Any cell `regression`                            | `regression`   | 1    |
| Otherwise (including `both_fail` and `improved`) | `pass`         | 0    |

Inconclusive wins over regression, so an incomplete run cannot look like a narrower failure. `verdict.regressions` still counts the regressing cells. Invalid input and operational failures also exit 2, with nothing on stdout and the reason on stderr.

## Aggregation and limits

- A group's latency is the **median of per-trial p95 values** over valid trials. It is not a pooled request percentile, and trials are not merged.
- The policy is the configured threshold-and-repetition rule above. No statistical significance, production capacity or absence of leaks is inferred.
- Imported evidence holds producer assertions (limits verified, generator healthy, completion). The analyzer cannot independently verify past enforcement.
