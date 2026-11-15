# Dependency PR review - 15 November 2026

Acceptance: oxfmt 0.76.0 is exercised with the existing rule configuration and exact-version policy; all required gates remain enforced.

The dependency bump omitted its reviewed version in `.engineering/policy.json`, so CI stopped before running the new tool. Update only that pin after running the repository checks. Shared-file hashes, lint rules and check requirements stay intact. The main risk is a changed diagnostic or formatting behavior. Verification and remaining CI evidence are recorded below before push.

The cleanup protocol double now uses the test runner's exact Node executable.
Its env-based shebang selected a different PATH runtime (Node 26 while the runner
used Node 22), and under concurrent builds the 600 ms deadline expired before
it wrote its container ID. All cleanup/deadline assertions and budgets remain.

Verification: frozen pnpm install and full `pnpm check` passed locally (macOS arm64,
Node 22.21.0), including Rust tests/build, contracts, production builds and the
real tool/API integration suites. The final cleanup test change additionally
passed `pnpm check:policy`; formatting passed. No visual snapshots were changed.
Browser, security and applicable Linux engine gates still require fresh CI;
no new real Docker/k6 run was performed locally for this tooling change.
