# Faster CI

Acceptance: a pull request gets the same guarantees in clearly less time, no check runs twice, and `quality-gate` still rejects every failed, skipped or missing job.

## What ran twice

- The live browser journeys: first with the debug program, then again with the packaged one. All journeys now run once, with the packaged program that users get. `pnpm check:ui` still runs them locally without packaging.
- Setup steps, copied into every job. They are one local action, `.github/actions/setup`.
- After a merge, CI ran in full on main when a lockfile changed, only to fill caches. `warm-caches.yml` now only builds.

## What changed

- `check`, `browser`, `visual` and `security` run at the same time.
- Jobs of a few seconds (`quality-gate`, `scope`) use GitHub-hosted runners, which start in 2 seconds. Sengi needed 9 to 82 seconds.
- Journeys run with two workers on production builds instead of the development servers.
- The program and its Rust tests compile in one step.
- Integration tests: one file at a time, because parallel fake engines starved each other.
- Debug information in development builds is reduced to line numbers. Backtraces stay useful, and there is less to build and cache.
- Journeys take review screenshots only when a folder for them is set. The pixel baselines in `tests/visual` compare images; these screenshots were never compared.
- `zizmor` checks all of `.github`, no longer only the workflows. It asked for a wait before dependency updates, so Dependabot now waits 7 days. Security updates do not wait.
- The two engine workloads (built-in and k6 script) run on separate machines, so they cannot disturb each other. They start after the short `scope` job, no longer after the whole baseline.
- `engine-validation.yml` is gone. It was a manual copy of the `engine` job and had never run.
- `tests/visual/` and three text files count as harmless in `tools/engine-risk.mjs`: they are not part of the program or the Docker trials.
- `release-validation.yml` stays. It runs only when release tools change, and its campaign runs nowhere else.

## Tests

- `pnpm test:release-browser` (packaged inspector, real Docker) had expected old texts since the redesign in #104. This pull request started it again, because it changes release tools, and it failed. The test now matches the inspector. It then found that the footer was not a landmark, which is fixed. The release procedure now runs this workflow before the tag.

No assertion was dropped.

- The layout matrix is two tests, one per theme, so that two workers can share it.

## Measured

Sengi runners with 2 CPUs, engine on GitHub-hosted `ubuntu-24.04`, 24 December 2026, with warm caches.

| Job               | Before               | After                      |
| ----------------- | -------------------- | -------------------------- |
| baseline: `check` | 255 s (one job)      | 77 s                       |
| `browser`         | in `check`           | 94 s                       |
| `visual`          | in `check`           | 63 s                       |
| `engine`          | 212 s, after `check` | 119 s, after `scope` (7 s) |
| `security`        | 38 s                 | 24 s                       |
| Whole run         | 516 s                | 144 s                      |

With empty caches, the slowest job took 195 s.

All jobs together: 508 s of machine time, before 514 s. The gain is the shorter wait.

## Risks

- Two workers could make a journey flaky. All journeys were repeated four times without a failure, and `failOnFlakyTests` stays on.
- The gate's rules changed. Its tests cover each job with a failed, cancelled, skipped and missing result. In the first run of this branch a failed `security` job also made the real gate fail.
- `zizmor` prefers `$/` for the local action, but actionlint 1.7.12 cannot read it (rhysd/actionlint#711). The lines carry an explained exception until it can.
