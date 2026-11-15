# Playwright 1.65.0 dependency review

Acceptance: browser journeys and the visual suite launch the Chromium bundled with Playwright 1.65.0. The official noble linux/amd64 manifest is pinned by digest. A package/image version mismatch fails before Docker starts. Container ownership and cleanup regressions still pass. No baseline is rewritten merely to pass a new browser.

CI failed all visual cases before launch because the dependency PR kept the 1.64.1 image. Inspect the official registry manifest, pin the matching 1.65.0 image and add a fail-fast package check. Run baseline and UI checks locally; native Linux visual comparison and any resulting diffs still require review. Verification is recorded below before push.

The cleanup protocol double now uses the test runner's exact Node executable.
Its env-based shebang selected a different PATH runtime (Node 26 while the runner
used Node 22), and under concurrent builds the 600 ms deadline expired before
it wrote its container ID. All cleanup/deadline assertions and budgets remain.

Verification: frozen install and full `pnpm check` passed locally on macOS arm64 /
Node 22.21.0. The final cleanup-test change passed `pnpm check:policy` and format
checks. Required fresh Linux CI (browser/visual, security, and engine when
applicable) remains pending. No snapshots were rewritten.
