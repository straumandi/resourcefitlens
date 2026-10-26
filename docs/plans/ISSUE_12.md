# Authorized experiment planning, progress and cancellation APIs (#12)

Acceptance: typed session/capability, normalized-plan preview, explicit start, run state and
progress, trial evidence and cancel operations on the same runner; requests bound to the fixed
session, daemon and validated plan/workload identity; plan-specific consent; no shell strings,
mounts, contexts or host paths from the browser; preparing/readiness/warmup/measuring/
collecting/cleanup and terminal states without invented progress; bounded runs and event
buffers, reconnect, session isolation; cancellation and shutdown on the owned-resource
lifecycle, with failed cleanup visible.

Approach: a new `session --plan … --output-dir … [--allow-runs]` command loads and validates
plans once (`runs.rs`). The browser refers to them as `plan-N` and must echo a SHA-256 digest of
the normalized plan plus script hash with `consent: true`; without `--allow-runs` the session is
analysis-only. `runner::run` now takes a cancellation future and a progress callback
(`Event::Pinned/Trial/Stage/Evidence/Cleaned`); the CLI passes Ctrl+C/SIGTERM and a terminal
printer, the session passes a `CancellationToken` and a recorder. Status is polled (`revision`,
64-event ring), which survives disconnects without server-side subscriptions. Terminal phase is
derived once (`finished_phase`): any residual resource or cleanup error is `cleanupFailed`.
One active run per session; the 16 most recent runs are kept. On Ctrl+C/SIGTERM the server
cancels active runs and waits for cleanup and the final save before exiting. The Docker context
and endpoint are selected once when an `--allow-runs` session starts, so switching contexts
later cannot move its runs; each run then repeats preflight on that endpoint and pins the
daemon ID, so a replaced daemon is detected rather than assumed.

Alternatives: server-sent events were rejected for now: polling a bounded snapshot is simpler
to bound, replays naturally after reconnect and needs no per-client buffers. Plan upload from
the browser was rejected: it would turn the browser into a file and image selector.

Risks: the session credential now authorizes execution in `--allow-runs` sessions (threat model
updated). The illustrative sample remains the session's `/api/report` until #13 adds the
browser workflow. A runner panic is reported as `cleanupFailed` with the recovery command, since
cleanup may not have run.

Verification: `cargo test` (digest binding, refusals, terminal-phase precedence, bounded
events); `tests/runs.test.mjs` with the protocol double (analysis-only and demo sessions,
refused requests make no Docker call, extra/oversized/malformed bodies, auth and cross-site,
complete run with phases/context/evidence/clean output folder, busy session, cross-session
isolation, cancel and idempotent cancel, residual resource → `cleanupFailed` with kept ledger,
SIGTERM shutdown cancels and cleans up before exit, invalid plan/output folder at start);
`pnpm test:engine` on Docker Desktop 29.8.2 arm64 including a browser-started run cancelled
while measuring (docs/evidence/session-engine.json); `pnpm check`; `pnpm check:ui`.
