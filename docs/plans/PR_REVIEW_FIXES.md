# PR review fixes — 26 October 2026

## Acceptance criteria

Review the current PR diff for introduced correctness and security defects in cancellation, durable evidence, and ownership-safe recovery. Reproduce confirmed findings, add focused regression coverage, and push only related fixes to the existing PR branch. Preserve unrelated work and leave owner merge decisions unchanged.

## Approach and risks

Read repository policy, PR context, CI and existing tests; seek a separate review pass. Check evidence and negative cases at I/O boundaries, especially cancellation, containment, bounded work and stale evidence. Keep generated contracts canonical. Avoid speculative rewrites.

## Verification and handoff

Run the documented baseline and browser checks on final code, plus real adapter/engine checks for changed risk areas. Record exact results and any blockers here before pushing. Existing CI was green at review start; this does not establish correctness of subsequent fixes.

## Confirmed findings and fixes

- A cancellation checkpoint failure returned before cleanup and final output. Preserve the error, always attempt cleanup and final save, retain the ledger, and report a recovery command.
- Final evidence was not synced before deleting durable recovery files. Sync the new file and parent directory first; propagate directory sync failures from atomic replacement.
- Regression coverage includes a planted directory at the checkpoint path, using both the Docker protocol double and a real engine during measurement.

## Verification result

- `pnpm install --frozen-lockfile`: passed with pnpm 11.25.0.
- `pnpm check`: passed, including Rust 36 tests, generated contracts, and 23 integration tests.
- `pnpm check:ui`: passed, 11 tests, including both themes, keyboard, responsive layouts and axe.
- `pnpm test:engine`: passed on Docker Engine 29.8.2, five real scenarios: SIGTERM during measurement, cancellation checkpoint failure, Ctrl+C during readiness, SIGKILL during measurement, SIGKILL after network creation. Exact before/after inventories confirmed unrelated resources survived.
- `pnpm format:check` and `git diff --check`: passed after documentation updates.
- `pnpm check:security`: blocked locally at `actionlint --version` (ENOENT); subsequent scanners did not run. GitHub must verify the pushed commit.
- Separate review and self-review completed.

Remaining limits: a real power-loss event and daemon restart were not induced. Linux validation is delegated to CI. No owner merge or release action was taken.

## CI follow-up: atomic protocol-double state

The first pushed run failed in the normal Docker-double integration (GitHub run 40246411131). Concurrent stats processes could parse the state file between truncation and completion of `writeFileSync`, yielding an empty/partial JSON response and missing samples. A paused-writer reproduction matched the CI failure; no check was retried to establish success.

Every fake state publication now writes a sibling temporary file and atomically renames it. A regression holds a write incomplete while an actual separate fake stats process reads the prior snapshot: it deterministically fails against the prior fake with `SyntaxError: Unexpected end of JSON input`, and passes with atomic publication. Failure diagnostics include saved trial errors before temporary evidence is removed. Existing exact sample counts and validity assertions are unchanged; real-engine behavior and production code are unchanged by this follow-up.

`pnpm check` passed again with 24 integration tests; the final integration command, lint, formatting and separate review cover the final diagnostics change. The earlier 11 browser tests and five real-engine scenarios cover the unchanged production implementation. GitHub must verify the follow-up commit.

### Detached fixture lifecycle and final verification

Crash tests also left their held fake generator processes running after ledger cleanup. The held client now exits when its container is removed or the fixture state disappears. State mutations from the recovery test and the PID-bearing readiness marker are published atomically too. The test proves the process is alive before cleanup and absent after cleanup, rather than counting an unrelated parser crash as successful lifecycle cleanup.

One intermediate redundant integration run returned Rust exit 101 from the redaction test with no captured stderr. This result was not relabelled as success: the isolated diagnostic case passed, a subsequent full `pnpm check` passed, and the final 24-test integration suite, lint and formatting all passed. The assertion now captures stderr for any recurrence; the original exit 101 remains unattributed. No validity assertion, timeout, retry policy or CI requirement was relaxed.
