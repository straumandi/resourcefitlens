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

---

# Dependency PR review - 15 November 2026

Acceptance: oxlint 1.91.0 is exercised with the existing rule configuration and exact-version policy; all required gates remain enforced.

The dependency bump omitted its reviewed version in `.engineering/policy.json`, so CI stopped before running the new tool. Update that pin after running the repository checks. Shared-file hashes, lint rules and check requirements stay intact. The main risk is a changed diagnostic or formatting behavior. Verification and remaining CI evidence are recorded below before push.

The cleanup protocol double now uses the test runner's exact Node executable.
Its env-based shebang selected a different PATH runtime (Node 26 while the runner
used Node 22), and under concurrent builds the 600 ms deadline expired before
it wrote its container ID. All cleanup/deadline assertions and budgets remain.

Oxlint 1.91 reports effect-scoped timer reassignment inside the async poller.
Use the same synchronous scheduling function for initial and subsequent polls;
the live guard, abort controller and timer cleanup remain in place.

One baseline run failed the saturated-generator protocol-double assertion (34/35
integration tests passed). It took 92.5 seconds under concurrent build load.
The isolated failing case passed in 8.9 seconds with the runner's Node directory
first in PATH. Pin that same runtime for all fake-Docker subprocesses instead of
letting their env shebang select Node 26 while the suite runs Node 22. Preserve
all validity/deadline assertions and add trial diagnostics on failure. Repeat
the full integration suite with this change; this is protocol evidence, not
real-engine performance or cgroup enforcement evidence.

Final verification: frozen install and full `pnpm check` passed locally, including
all 35 integration cases after the runtime correction. Integration duration was
73.5 seconds versus the earlier failed 92.5-second run on this macOS arm64 host;
load differed, so this is observed feedback time, not a controlled performance
comparison. Node 22.21.0 / pnpm 11.25.0 were used. `CI=1 pnpm check:ui` passed all
18 browser journeys (both themes, keyboard/mobile, axe, consent/cancellation,
recovery and stale plan tests). No snapshots or lint rules changed. Fresh Linux
browser/visual, security and real Docker/k6 engine gates remain required.

---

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
