# PR #36 review follow-up — 25 October 2026

Acceptance: measured resource collection failure or premature EOF cannot become a
passing trial; retain partial observations and diagnostic causes. Sampler returns
samples plus error, runner preserves errors for both containers and refuses missing
required target memory. Finish both streams concurrently to reduce end-of-load
races. Protocol regressions cover HTTP failure only for target, target responses
without memory fields and EOF after three startup samples, as well as no stats and
saturation. These doubles demonstrate orchestration, not real Docker enforcement.

Verification: pnpm check passed (27 Rust,29 contract,11 integration tests) and
11 browser journeys passed. Local check:security blocked at actionlint ENOENT;
later scanners did not run. A current Docker probe failed because its Unix socket
is unavailable. Fresh real-engine smoke and Linux evidence are blocked pending CI;
previous native results predate this lifecycle change. Conservative EOF handling
can expose native availability races; it must not be advertised as verified until
fresh native evidence exists. Separate read-only review found no further defect.
