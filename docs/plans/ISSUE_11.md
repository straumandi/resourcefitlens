# Controlled real-engine validation (#11)

Acceptance: controlled stable, memory- and CPU-regression services with paired, repeated
trials under declared limits; actual constraints shown; OOMKilled distinguished from manual
exit 137, crashes and setup/readiness failure; terminal target state kept when collection
fails; zero traffic, readiness timeout, generator saturation, malformed/missing summaries,
both-fail and noisy both-pass exercised; controlled hosts for regression claims; Linux and
macOS Docker Desktop evidence; docs reconciled; experimental labels kept until the gate holds.

Approach: one small HTTP target with build-time modes (fixtures/validation) so baseline and
candidate differ only in the behavior under test, and an opt-in suite (`pnpm test:validation`)
that runs paired experiments through the real CLI, asserts each verdict, checks that nothing
owned remains, and records evidence. Scenario loads were calibrated on the engine, not guessed.

Findings: Node as PID 1 ignores a self-sent SIGKILL, so the fixture runs under a shell. A
crash left the generator with dropped work and read as `inconclusive`; target terminal state
now precedes generator health (model.rs, OUTCOMES.md, unit test). At 40 req/s the CPU
candidate also saturated the generator (correctly inconclusive); 36 req/s exceeds the
0.5 CPU quota without dropping work on this host.

Not covered (remaining for #11/#17): Linux engines (this machine has Docker Desktop arm64
only), a controlled measurement host, rootless/remote exclusions on a real engine, and
malformed/missing k6 summaries on a real engine (protocol double only). The suite is not in
CI: shared runners are not controlled hosts and the run takes several minutes.

Verification: `VALIDATION_BASE=<local node image> pnpm test:validation` (8 scenarios passed,
docs/evidence/validation-engine.json); `cargo test`; `pnpm check`.
