# Trust PR review

Review the actual PR diff, fix demonstrated failures, add boundary regressions, and run the baseline and relevant browser/engine checks before pushing.

API errors echoed an arbitrarily long unknown field name, violating the generated 4096-unit error contract. Sanitize and bound every error at the response constructor; test a 5000-character supplementary-Unicode key through the real API.

Verified: pnpm check passed (20 Rust tests, 29 contract tests and 8 API/trust integrations); pnpm check:ui passed 10/10; pnpm audit --audit-level high passed. Full security validation remains in GitHub CI because the pinned scanner binaries are unavailable locally.
