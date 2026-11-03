# Browser setup → plan → run → cancel → inspect workflow (#13)

Built on the run API (#12, PR #42). Acceptance: image/workload/budget/policy inputs with
validation; context, identities, workload hash, phases, trials and warnings before an explicit
review-and-run; stage/progress and partial results with cancel, connection-loss/recovery and
cleanup-failure states; reuse of the matrix → cell → trial experience and themes with
illustrative samples kept apart; review/redact/save/reopen; keyboard, both themes, mobile/zoom
and real backend data; no arbitrary host-file browser.

Implemented: `packages/ui/Runs.tsx`, a **Run an experiment** panel in the inspector, shown only
for sessions that loaded plans. Review shows images as configured, workload (with script
SHA-256), budgets, policy, trial count and aggregate load time, risks and the plan digest to
compare with the terminal. Start requires a consent checkbox and sends the digest. Progress
polls once a second: phase steps (`aria-current`), trial count and the current
budget/variant/repetition (no ETA), pinned engine and image IDs after preflight, cancel,
a lost-connection notice while polling fails, cleanup failure with residual resources and the
recovery command, and the saved evidence file name. A reload recovers the newest run. Partial
or final evidence opens in the existing matrix → cell → trial inspector as "Measured run", and
the existing Export/Open evidence dialogs save and reopen it.

Not implemented (owner decision): choosing images, budgets, policy or scripts in the browser.
The #12 trust model only runs plans the CLI validated at start and the browser never names
images or paths; offering a picker needs a CLI-approved list of local images and scripts and a
new plan-composition endpoint. Plans are authored as files today (`resourcefitlens plan`
validates them without Docker).

Verification: three Playwright journeys against a real `session` process with the Docker
protocol double: review → keyboard consent → measuring → reload recovery → cancel →
cancelled evidence, both themes with axe and a 390 px layout; a completed run inspected as
measured evidence; an analysis-only session without a start control. `pnpm check`,
`pnpm check:ui`.
