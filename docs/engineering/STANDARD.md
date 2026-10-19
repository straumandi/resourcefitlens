# Engineering standard

Version 1.0.0. Applies to ModuleLens, CacheWhy, and Headroom. Andi chose agent-authored draft PRs, owner merges, risk-based verification, and Oxc after comparing alternatives.

## Working model

Keep AGENTS.md short and navigable. Acceptance criteria, repository-local documentation, real fixtures, deterministic checks, and useful failure output make the environment workable for agents. An agent implements one bounded change, verifies it, reviews the diff, and leaves a draft PR with evidence. Andi merges. Never publish a release or Pages, enable auto-merge, or change visibility as a side effect of a green check.

For substantial tasks, write a small plan with acceptance criteria and risk areas in docs/plans. Leave a handoff there when interrupted: branch/commit, what works, known failures, next action, and reproduction commands. Preserve unrelated changes and use a separate branch/worktree for independent tasks. Stop repeating an unsuccessful approach after a bounded investigation; preserve the failure and explain what is blocked.

## Design

Use a small modular application. Keep pure comparison and policy logic separate from filesystem, process, HTTP, resolver, and Docker orchestration. Use feature-oriented UI components with local UI state and explicit server state. Add an abstraction when it represents a real boundary or removes meaningful duplication. Design patterns are tools, not deliverables.

Represent outcomes explicitly with Rust enums and TypeScript discriminated unions where callers distinguish them. Unknown evidence, invalid input, failed operations, unsupported integrations, cancellation, and success must remain distinguishable. Validate untrusted inputs at boundaries, preserve error causes, bound process time/output/concurrency, and clean up only resources the operation owns. Changes to trust, parsing, process lifecycle, or cleanup need negative tests.

The Rust report JSON Schema is canonical. `pnpm check:contracts` compares freshly emitted schema with the committed schema, ignoring object-key order only. Consumer TypeScript types are currently handwritten: generated types and full frontend runtime validation remain follow-up work. Do not describe the current schema check as complete end-to-end contract validation.

## Commands and evidence

Run `pnpm install --frozen-lockfile` with the packageManager version and the pinned Rust toolchain. `pnpm check` runs policy/tooling consistency, formatting, lint, TypeScript checking, Rust format/Clippy/tests/build, schema drift checks, frontend production builds, and real adapter/API integrations. Build outputs exist before the local server tests start. `pnpm check:ui` runs browser journeys, including the existing themes, keyboard, mobile and axe checks. Install the matching Playwright Chromium first. `pnpm check:security` runs actionlint, zizmor, Gitleaks, JS dependency auditing and Rust advisory scanning; see TOOLING.md for installation.

Baseline and UI checks run on every PR for now. Heavy external-engine checks depend on changed risk areas; see PROJECT.md. This deliberately avoids an untested path classifier. A future docs-only optimization needs negative tests proving ambiguous/policy/shared changes broaden checks. Do not use editable PR labels to waive checks.

CI's always-running `quality-gate` fails if baseline, browser, security, or an applicable engine job fails, is cancelled, is missing, or unexpectedly skips. A server-side required-check rule still needs owner configuration; a YAML job alone does not enforce merges. The maintainer should require `quality-gate`, disallow force pushes/deletion on main, and resolve review conversations where the GitHub plan supports this. Do not require the PR author to approve their own work.

Tests need observable assertions, relevant failure cases and actual tool boundaries. Protocol doubles cannot prove Docker enforcement or resolver behavior. Never update snapshots, weaken an assertion, skip a test, or catch a failure just to make CI green. `forbidOnly`, zero automatic retries, and flaky-test failure prevent hidden focus/retry success. Investigate an uncertain failure on the same base/toolchain before assigning blame. A baseline failure explains attribution; it does not waive a required gate.

Coverage is diagnostic, not a universal percentage target. Add property tests to critical comparison invariants and fuzzing to untrusted parsers when a useful corpus exists; do not add ceremonial tests. Record missing evidence in the PR and keep it draft. Every recurring defect should produce a useful test, check, or runbook improvement.

## Maintenance and updates

Pin tool versions and commit lockfiles. Dependabot proposes dependency/action updates weekly; evaluate compatibility, upstream changes, rule coverage, security, and migration cost before merging. A new tool needs an ADR or TOOLING.md entry comparing credible alternatives and a repository trial. Reassess selected tools when evidence changes. Do not add competing general linters or redundant state/build layers.

All three repos vendor the same versioned common agent contract and shared configs. `check:policy` detects accidental local drift against reviewed hashes. Coordinated standard changes update all repos through draft PRs; an editable local checksum is not a security boundary or proof of remote synchronization. Owner review remains necessary for policy/workflow/check changes.

Track outstanding release gates and known limitations in PROJECT.md. Scanner errors fail rather than count as clean scans. An advisory exception requires owner review, affected scope, justification, expiry, and a tracked follow-up; do not add arbitrary license allowlists. Publishing stays manual and separate from PR credentials.
