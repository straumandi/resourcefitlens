# Browser-started experiments: the local run API

`resourcefitlens session` serves the inspector with plans the CLI has already read and validated. The browser can preview them and, only when the session was started with `--allow-runs`, start one after explicit consent for that exact plan. Runs use the same runner, preflight, ownership ledger, cancellation and cleanup as `run --trust` ([RUNNER.md](RUNNER.md)).

```sh
mkdir runs
resourcefitlens session --plan fixtures/resourcefitlens.plan.json --output-dir runs --allow-runs
```

- `--plan` (repeat for up to 16): read once at start, including any workload script. Later file edits are not seen; restart the session to offer a changed plan. Invalid plans stop the command before it serves anything.
- `--output-dir`: an existing folder. Each run writes `run-<id>.json` (evidence), `run-<id>.preflight.json` (redacted engine/image metadata) and, while it runs, `run-<id>.owned.json` (ledger) and `run-<id>.partial.json` (checkpoint).
- `--allow-runs`: without it the session is analysis-only and plans are preview-only. The terminal prints each plan's ID and digest prefix so you can compare it with what the browser shows. The Docker context is selected once, at start, and every run uses it; a remote context is refused before anything is served.

Closing the browser does not stop a run; reopen the session link and list the runs. **Ctrl+C or SIGTERM** cancels an active run, waits for its cleanup and final save, then exits.

## Operations

All routes require the session bearer credential (the `#session=…` fragment of the link the command prints; the inspector reads it for you) and same-origin requests, like `/api/report` ([threat model](engineering/THREAT_MODEL.md)). Bodies and responses are typed by the generated contract (`pnpm contracts:generate`); errors are `{ "error": "…" }`.

| Route                         | Purpose                                                                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/session`            | `capability` (`analysis` or `experiments`) with the reason, the offered plans (`id`, `name`, `digest`, `totalTrials`) and `maxActiveRuns` (1).                         |
| `GET /api/plans/{id}`         | Normalized plan preview: images as configured, budgets, policy, workload identity (script SHA-256, imports, setup/teardown), aggregate time and risks. No Docker call. |
| `POST /api/runs`              | `{ "planId", "planDigest", "consent": true }` → `202` with the run status. Nothing else is accepted.                                                                   |
| `GET /api/runs`               | This session's runs, newest last (the 16 most recent).                                                                                                                 |
| `GET /api/runs/{id}`          | Run status (below).                                                                                                                                                    |
| `GET /api/runs/{id}/evidence` | The evidence recorded so far, analyzed into a report. `404` until the first trial ends.                                                                                |
| `POST /api/runs/{id}/cancel`  | Requests cancellation; repeating it is harmless. `409` once the run has finished.                                                                                      |

Refusals: analysis-only session `403`; `consent` not `true` `400`; unknown plan or run `404`; a digest that is not the plan's current digest, a second active run, or cancelling a finished run `409`; unknown fields or wrong types `422`; bodies over 16 KiB `413`.

The digest is SHA-256 over the normalized plan and its workload script hash, so consent covers every field that affects execution. Images are previewed as configured; their immutable IDs appear in the run's `context` once preflight pins them, before any target starts.

## Run status

`phase` is one of `preparing`, `readiness`, `warmup`, `measuring`, `collecting`, `cleanup` (active) or `complete`, `failed`, `cancelled`, `cleanupFailed` (terminal). There is no progress fraction or ETA: `completedTrials` of `totalTrials` and `current` (budget, variant, repetition) are what the runner actually knows.

- `context`: Docker context, Engine/API version, OS, architecture, cgroup version, capacity and immutable baseline/candidate/generator image IDs, after preflight.
- `cancelRequested`, `error` (redacted, terminal-safe), `output` (evidence file name once saved).
- `residual`: owned resources still present after cleanup. Any residual resource or cleanup error makes the run `cleanupFailed`, whatever the evidence says; `error` then includes the `resourcefitlens cleanup --ledger …` recovery command and the ledger is kept.
- `revision` increases with every change; `events` keeps the 64 most recent progress events. Each `sequence` is the `revision` at which the event happened, so it increases but can skip numbers that belong to non-event changes such as recorded evidence, so a client that reconnects can tell what it missed.

While a run is active, its evidence report reads `completion: failed`, exactly as its checkpoint would after a crash; the run's `phase` says it is still going. A cancelled or failed run is inconclusive and can never pass.

## Limits

- One active run per session: trials are sequential and a second run would perturb the first. Separate sessions are separate processes with separate credentials; one cannot see or cancel another's runs.
- The browser never supplies plans, images, paths, mounts, Docker contexts or commands. It names a plan by session-local ID only.
- The inspector uses this API for its **Run an experiment** panel (#13): review the plan and its digest, consent, start, follow phases and trial counts, cancel, recover after a reload, and inspect the evidence so far or the final evidence as a measured run.
