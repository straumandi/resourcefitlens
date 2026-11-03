# PR #45 review fixes

Adapt workload SHA-256 formatting to sha2 0.11 and verify the exact digest against a known input. Preserve the lowercase 64-character identity used in reports.

Acceptance: targeted negative tests and the full baseline pass. UI behavior needs browser journeys; visual runner changes need real Docker cleanup and pinned visual comparison. Protocol doubles are not engine measurement evidence.

Verification: `pnpm install --frozen-lockfile` and `pnpm check` passed, including Rust workload digest regression tests and all 27 integration tests. No measurement policy or runner lifecycle changed. Required remote security, UI and real-engine gates remain pending for this revision.
