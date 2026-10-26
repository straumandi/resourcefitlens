# Ownership-safe cancellation, daemon loss and crash recovery (#9)

Acceptance: durable atomic ledger and partial-result checkpoints; ordered cancellation that
preserves evidence; Ctrl+C/SIGTERM, kill during create/start/measure, daemon disconnect and
failed cleanup exercised with exact residual resources and a safe recovery command; ownership
by recorded identity and label, conservative on ambiguity, idempotent, never global; terminal
target/OOM state preserved before deletion; duplicate cleanup, missing/tampered ledger, label
mismatch and resources created just before a crash covered.

Approach: `atomic_write` (unique temp, fsync, rename, directory fsync) for the ledger and a new
`<output>.partial.json` checkpoint rewritten after each trial with `completion: failed`.
Cancellation (Ctrl+C or SIGTERM) drops the work future, inspects the in-flight target and
records it as a cancelled trial, then cleans up and saves the experiment as `cancelled`. The
output is written before the checkpoint and ledger are removed. Cleanup returns a report
(removed / absent / residual), discovers labelled resources missing from the ledger, refuses
ledgers naming foreign resources, never removes label/name mismatches, and re-lists the run's
label at the end. Owned names and labels now use `resourcefitlens-` / `dev.resourcefitlens.run`.

Risks: daemon restart mid-run is not exercised on the real engine because it would stop other
workloads on the host; it is covered by the protocol double (replacement daemon) and by the
ledger being retained. A container started by Docker after the CLI call was killed is still
discovered by label. Linux real-engine runs are not recorded locally. Docker socket access
remains powerful; this is not a sandbox.

Verification: `cargo test`; `node --test tests/recovery.test.mjs` (protocol double: SIGTERM and
SIGINT during measurement, SIGKILL then conservative cleanup with unrelated, other-run,
late-labelled and ambiguous resources, idempotence, tampered/mismatched/missing/invalid
ledgers, output write failure keeps the checkpoint and ledger); updated integration and trust
tests; `pnpm test:engine` on Docker Desktop 29.8.2 arm64 (SIGTERM during measurement, Ctrl+C
during readiness, SIGKILL during measurement and after network creation, full before/after
inventories; recorded in docs/evidence/recovery-engine.json); `pnpm check`; `pnpm check:ui`.
