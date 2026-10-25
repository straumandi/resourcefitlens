# ResourceFitLens rename

Owner decision: 18 October 2026. WorkloadLens is already used by a SQL workload-analysis project; the owner selected ResourceFitLens as the alternative. Apply the rename to draft PR #2.

## Acceptance criteria

- Rename the displayed product, CLI/crate/workspace, project instructions, exports, docs, banner, tests, and fixture-plan file to ResourceFitLens/resourcefitlens.
- Update workflow executable paths and fixture image names together; do not change measured or illustrative experiment values, report schemas, outcome rules, or runner scheduling.
- Docker ownership names use the `resourcefitlens-<run-id>-` prefix and the `dev.resourcefitlens.run` label (changed in #9 while the project is private). Ledgers from earlier previews are not recognized; inspect their resources manually.
- The owner renamed the GitHub repository to `straumandi/resourcefitlens`; align links, Pages routing, and browser checks with its new name.
- Preserve identical reviewed shared engineering files/hashes across the three projects.
- Remove previous-brand raster screenshots; new browser review artifacts must come from the running application.

## Verification and handoff

Local frozen install, shared-policy consistency, four engine-risk/quality-gate tests, Oxfmt, Oxlint, strict TypeScript, and both production builds passed. Dependency versions remain unchanged.

Current-commit Rust, API/protocol integrations, browser checks, workflow/security checks, and the real Docker/k6 smoke must run in GitHub CI; the local environment lacks Rust, browser, and Docker executables. Earlier CI evidence is not evidence for the rename. Do not weaken or skip the real-engine gate. Keep PR #2 draft. No merge, deployment, public release, or visibility change is authorized by this rename.

Initial rename CI caught two Rust formatting differences caused by the longer fixture path. Applied the exact rustfmt line wrapping and reran the required checks on a follow-up commit; no behavior or gate changes.

Owner repository rename confirmed on 18 October 2026. Follow-up updates repository URLs, Pages base, matching browser-test routes, and PR metadata. Both repositories remain private; no Pages deployment is performed. Current-commit CI is the validation authority for this follow-up.
