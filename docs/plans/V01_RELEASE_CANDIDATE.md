# v0.1 release candidate - 15 November 2026

Tracks #18; the release tracker and actual publication remain separate owner gates.

## Acceptance

- Verify archive and inventory checksums before extracting or executing the package. The embedded and sidecar inventory must match.
- Scan every installed file for build-machine paths; reject symlinks and bound scan work. Record source commit/tree and dirty state in the inventory.
- Keep the existing product scope, package versions, compatibility gates and required checks. Run baseline, browser/site, native package smoke and history security checks on the candidate.
- Refresh release evidence and owner-operated steps. Publishing, visibility changes, history rewriting and security-intake setup stay pending.

## Approach and risk

Use the existing release helper boundary and smoke scripts, with shared regression cases for tampered or missing inventories and a path leak outside the binary. Product behavior is unchanged. These are local artifact checks, not attestations, signing or proof of arbitrary past evidence. The packaging dependency closure and linked user documentation must remain usable.

## Product focus

Advance #11/#17 with a manual Linux x64 real-engine release campaign and fresh local evidence. Keep #13/#14 acceptance and controlled-host claims distinct from smoke/protocol coverage; the runner remains experimental.

## Verification and handoff

Local environment: macOS arm64, pnpm 11.25.0, Node 26.3.0, pinned Rust 1.99.1.

Passed: frozen install; `pnpm check` (including real supported tool/CLI integrations); six new artifact regression tests; native package and smoke; pinned Gitleaks 8.30.1 full fetched history and extracted-package scans. Workflow checks: actionlint 1.7.12 and zizmor 1.31.1 passed offline. Browser suites rebuild production assets and include both themes, phone widths, keyboard and expanded axe tags. Final clean-commit package and packaged browser results are recorded in the PR.

No visibility, publication, tag, release, Pages, history rewrite or security settings were changed. Final native Linux CI, owner security-intake verification, author-history decision execution and public download/site smoke remain required. New draft PRs do not close the publication issues.

## Accessibility regression found during acceptance

The broader real-engine axe run found a WCAG 2.5.3 label/content mismatch missed
by the old tag filter (which included 2.1 AA but omitted 2.1 A). The creator link
now derives its name from visible content and a named heart image. Budget labels include the exact visible memory/CPU text, and
resolver cards retain their visible text in their natural accessible names;
status remains available. Ordinary journeys now include the omitted A tags.
No rule, tolerance, retry or snapshot was disabled to pass this work. Live UI
checks must run after rebuilding production assets; a stale-bundle failure was
preserved separately and is not the corrected source result.

## Release campaign calibration and verification (22 November 2026)

On 15 November 2026 the two-language CLI campaign failed at `node-cpu-regression` on macOS arm64 (p95 1.1–62.3 ms vs 150 ms SLO because fixed `Math.sin` iteration counts were host-speed dependent), and the first native Linux `linux-release` CI run failed on two controlled scenarios (`cpu-two` exceeded `cpus - 1` on a 2-CPU `ubuntu-24.04` runner and reported bare `ENOENT`; `exit-codes` died before the first ~1 s `docker stats` tick and converted an observed exit-137 target failure into a target-sampling error).

Resolved on this branch without weakening any SLO, assertion, or retry policy:

- `fixtures/http/server.mjs` and `fixtures/validation/server.mjs` burn 25 ms of process CPU time (`process.cpuUsage()`) per candidate request, and the CPU-quota scenarios compare `0.25 CPU` vs `1 CPU` at 11 req/s (same 4x ratio, fits `cpu <= cpus - 1` on 2-CPU Linux runners and macOS). Both validation scripts now surface `run.status` and `run.stderr` if `experiment.json` is not written.
- `runner::finalize_sampling` distinguishes an empty stats stream on a limit-verified target that exited abnormally (`OOMKilled=true` or `exitCode != 0`) from stream errors or surviving targets without observations (which remain `Invalid`), with unit tests for all cases.
- Fresh macOS arm64 results (Docker Desktop 29.9.2, cgroup 2, 14 CPUs, Node 22.21.0, Rust 1.99.1): `pnpm check` passed; `pnpm test:validation` passed 8/8 scenarios; `LENS_RELEASE_CLEAN=1 pnpm package` + `pnpm smoke:package` passed 6/6; `pnpm validate:release` passed 8/8 scenarios (`node-cpu-regression` up to 554.4 ms at 0.25 CPU, stable at 1 CPU; `python-memory-regression` OOM at 128 MiB, stable at 512 MiB); `pnpm check:ui` passed 18/18; `CI=1 pnpm test:packaged-ui` passed 7/7; `CI=1 pnpm test:release-browser` passed 2/2.
- Fresh native Linux CI (`check`, `security`, `engine`, `quality-gate`, and `linux-release`) runs on the pushed PR head. Controlled measurement hosts and owner publication steps remain open; the runner stays experimental.
