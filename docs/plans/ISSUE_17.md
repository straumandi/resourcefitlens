# Packaged end-to-end experiments on real services and launch platforms (#17)

Builds on the run API and browser workflow (#42, #50) and includes the outcome-precedence
fix from #11 (#49), which this validation independently confirmed in a second language.

Acceptance: two reproducible open services in different languages with stable and
controlled candidate changes; full packaged CLI and browser flow on Linux x64 and Apple
Silicon; repeated unchanged and regression experiments on controlled hosts with observed
noise; custom-workload onboarding, setup errors, cancellation/recovery, offline inspection and
privacy-default exports; exact capabilities; another developer's first use without a checkout.

Done on macOS arm64 (Docker Desktop 29.8.2): `pnpm validate:release` drives only the packaged
binary across a Node service (CPU regression) and a Python service (memory regression),
unchanged pairs for noise, a user k6 script, a missing-image setup error, Ctrl+C with
cleanup, offline compare and exports checked for local paths, and a run through the session
API. Experiment bundles and a summary are recorded. An independent reviewer reached a correct
conclusion from the archive in about a minute; their findings are fixed or documented in
docs/RELEASE_VALIDATION.md.

Not done: Linux x64 (no Linux engine here) and controlled measurement hosts. Both are listed as
release gates; the commands are reproducible as written.

Verification: `pnpm package`, `pnpm validate:release`, `pnpm check`, `pnpm check:ui`.
