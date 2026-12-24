# Engineering standard

Version 1.3.0. Applies to ModuleLens, RebuildLens, and ResourceFitLens. Andi chose agent-authored draft PRs, owner merges, risk-based verification, and Oxc after comparing alternatives.

## Working model

Keep AGENTS.md short and navigable. Acceptance criteria, repository-local documentation, real fixtures, deterministic checks, and useful failure output make the environment workable for agents. An agent implements one bounded change, verifies it, reviews the diff, and leaves a draft PR with evidence. Andi merges. Never publish a release or Pages, enable auto-merge, or change visibility as a side effect of a green check.

For substantial tasks, write a small plan with acceptance criteria and risk areas in docs/plans. Leave a handoff there when interrupted: branch/commit, what works, known failures, next action, and reproduction commands. Preserve unrelated changes and use a separate branch/worktree for independent tasks. Stop repeating an unsuccessful approach after a bounded investigation; preserve the failure and explain what is blocked.

## Design

Use a small modular application. Keep pure comparison and policy logic separate from filesystem, process, HTTP, resolver, and Docker orchestration. Use feature-oriented UI components with local UI state and explicit server state. Add an abstraction when it represents a real boundary or removes meaningful duplication. Design patterns are tools, not deliverables.

Represent outcomes explicitly with Rust enums and TypeScript discriminated unions where callers distinguish them. Unknown evidence, invalid input, failed operations, unsupported integrations, cancellation, and success must remain distinguishable. Validate untrusted inputs at boundaries, preserve error causes, bound process time/output/concurrency, and clean up only resources the operation owns. Changes to trust, parsing, process lifecycle, or cleanup need negative tests.

The Rust JSON Schemas are canonical: `<binary> schema --contract report` for the portable report and `--contract api` for local API and recorded-example payloads. `pnpm contracts:generate` writes both schemas, TypeScript types and ahead-of-time validators to `packages/contracts`; `pnpm check:contracts` regenerates them from the built binary and fails on any difference. Browser code parses every API response, imported report and bundled example through the generated validators before use and shows an actionable error otherwise; never cast boundary data. Rust reads worker and imported data into `deny_unknown_fields` types. Reports carry a pinned `schemaVersion`; readers reject other versions instead of guessing. Contract tests exercise real CLI/API output and reject missing or unknown fields, invalid enums, non-finite or out-of-range numbers and oversized nested payloads.

## Commands and evidence

Run `pnpm install --frozen-lockfile` with the packageManager version and the pinned Rust toolchain. `pnpm check` runs policy/tooling consistency, formatting, lint, TypeScript checking, Rust format/Clippy/tests/build, schema drift checks, frontend production builds, and real adapter/API integrations. Build outputs exist before the local server tests start. `pnpm check:ui` runs browser journeys, including the existing themes, keyboard, mobile and axe checks, on production builds and the debug program. `pnpm test:packaged-ui` runs the same journeys on the release archive. Install the matching Playwright Chromium first. `pnpm check:security` runs actionlint, zizmor, Gitleaks, JS dependency auditing and Rust advisory scanning; see TOOLING.md for installation.

CI runs every check once per PR, in parallel jobs: `check` (`pnpm check`), `browser` (release archive, smoke test and all journeys on the packaged program), `visual` and `security`. A merge does not repeat them on main; `warm-caches.yml` only rebuilds caches when a cache key changed. These jobs run on every PR for now. Heavy external-engine checks depend on changed risk areas; see PROJECT.md. This deliberately avoids an untested path classifier. A future docs-only optimization needs negative tests proving ambiguous/policy/shared changes broaden checks. Do not use editable PR labels to waive checks.

CI's always-running `quality-gate` fails if the check, browser, visual, security, or an applicable engine job fails, is cancelled, is missing, or unexpectedly skips. A YAML job alone does not enforce merges, so each repository has an active "Protect main" ruleset on the default branch: changes arrive through a PR, `quality-gate` (GitHub Actions) must pass, review conversations must be resolved, and force pushes and deletion are blocked, with no bypass actors. It requires zero approvals so the PR author never approves their own work; Andi's merge remains the review decision. Rulesets are owner-administered repository settings, not files in this standard: record the verified rules and date in VALIDATION.md, and re-verify them after any change to the gate's job name.

Tests need observable assertions, relevant failure cases and actual tool boundaries. Protocol doubles cannot prove Docker enforcement or resolver behavior. Never update snapshots, weaken an assertion, skip a test, or catch a failure just to make CI green. `forbidOnly`, zero automatic retries, and flaky-test failure prevent hidden focus/retry success. Investigate an uncertain failure on the same base/toolchain before assigning blame. A baseline failure explains attribution; it does not waive a required gate.

Coverage is diagnostic, not a universal percentage target. Add property tests to critical comparison invariants and fuzzing to untrusted parsers when a useful corpus exists; do not add ceremonial tests. Record missing evidence in the PR and keep it draft. Every recurring defect should produce a useful test, check, or runbook improvement.

## Speed and resource use

Slow feedback and wasted machines are defects with the same standing as failing tests. An agent that notices a slow or resource-hungry step (a test, build, install, package, container, local tool or CI job) measures it and fixes it proactively, in the change at hand or a linked follow-up PR, without waiting for a request. Typical fixes: remove redundant installs and builds, cache safely by lockfile/toolchain key, run independent jobs or steps in parallel, replace sleeps with event- or condition-based waits, shrink fixtures and durations to what the assertion needs, and run expensive real-engine or emulated checks only where the risk classification requires them.

Every process, container, server or temporary directory a tool starts has an owner that removes it on success, failure, timeout and interrupt: name containers and remove them on exit, and never leave a timeout that kills only the client while the workload keeps running. An orphan found on a shared machine is reported, and removed when the agent is permitted to; never remove resources another session may still own without checking that they are idle.

A PR that changes speed or resource use records before/after timings or peak usage and the machine they come from. Speed never justifies weaker assertions, lower coverage, skipped or relabelled required checks, or nondeterminism such as retries.

## Maintenance and updates

Pin tool versions and commit lockfiles. Dependabot proposes dependency/action updates weekly; evaluate compatibility, upstream changes, rule coverage, security, and migration cost before merging. A new tool needs an ADR or TOOLING.md entry comparing credible alternatives and a repository trial. Reassess selected tools when evidence changes. Do not add competing general linters or redundant state/build layers.

All three repos vendor the same versioned common agent contract and shared configs. `check:policy` detects accidental local drift against reviewed hashes. Coordinated standard changes update all repos through draft PRs; an editable local checksum is not a security boundary or proof of remote synchronization. Owner review remains necessary for policy/workflow/check changes.

To change the standard: make the edit once, copy the byte-identical shared files listed in `.engineering/policy.json` into each repo on its own branch, then update their hashes. A changed rule, unlike a clarification, also bumps the version in policy.json, STANDARD.md and AGENTS.common.md. Keep AGENTS.md the exact generated concatenation that `check:policy` expects. With the three branches checked out side by side, run `node tools/check-policy.mjs --against <sibling> --against <sibling>` in each; it fails on a different version, tool pin, shared file set or file content. File one draft PR per repo, each linking the other two, and merge them together so main never disagrees for long.

Track outstanding release gates and known limitations in PROJECT.md. Scanner errors fail rather than count as clean scans. An advisory exception requires owner review, affected scope, justification, expiry, and a tracked follow-up; do not add arbitrary license allowlists. Publishing stays manual and separate from PR credentials.
