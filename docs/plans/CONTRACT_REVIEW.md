# Contract PR review follow-up

## Acceptance and approach

Review the issue #4 diff against its actual PR base and fix demonstrated boundary failures. Preserve generated contracts and the rebuildlens stack. Add regressions for each behavior fix, run the baseline and UI suites, then update the existing draft PR.

## Findings

- Response caps checked string length only after buffering the full body. Read bytes incrementally, cancel at the transport budget, and classify malformed JSON as a contract error.
- Optional health booleans displayed omitted fields as No/undefined. Both null and omitted evidence now display Unknown.
- Browser validation accepted request counts outside portable JSON precision and exit codes outside Rust i32. The canonical schema now declares those bounds, and Rust rejects unsafe request counts.

## Verification

Passed `pnpm check`: 12 Rust tests, 29 contract/response tests and 3 integrations. Passed `pnpm check:ui`: 10 journeys, including omitted health evidence. Passed the real Docker/k6 smoke: 6 measured trials, inspected limits, generated experiment validation, and owned-resource cleanup.

Passed `pnpm audit --audit-level high` in all three repos. Full local `pnpm check:security` is blocked by missing pinned scanner binaries (`actionlint` is not installed); the shared installer supports Linux x64 only. GitHub CI must confirm the security gate for the pushed revisions.
