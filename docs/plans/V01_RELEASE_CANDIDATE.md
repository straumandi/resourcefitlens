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

## Release campaign blocker

The new real packaged-browser journey passed completion in light mode and cancellation in dark mode against local Docker/k6 (two tests). It is distinct from the regular protocol suite (18 passed).

The broader two-language CLI campaign **failed** at `node-cpu-regression`: all three candidate trials passed at both 0.5 and 2 CPUs; observed p95 range was 1.1–62.3 ms against a 150 ms SLO. The expected small-budget regression was not reproduced. Unchanged Node/Python pairs passed before that assertion. Later Python regression/custom-workload/recovery scenarios were not reached. Failed evidence and recovery ledgers were retained outside the repository. No expectation, threshold or retry policy was changed. Fresh native Linux results and a documented host/fixture calibration decision are still needed for #11/#17. This PR advances verification, not a claim that those issues are complete.

Final ordinary browser result: 18 passed. Budget markup includes an explicit text separator between its memory/CPU spans, so its accessible label preserves the exact visible text. The inferred label and whitespace failures remain in local logs; no rules were disabled.
