# Run API shutdown review

An interrupt left HTTP starts enabled while shutdown cancelled existing runs and drained their supervisors. A new start during cleanup could escape that snapshot. Serialize the shutdown boundary with start and task registration, refuse later starts, and prune completed supervisor handles so a long session has bounded retained tasks.

Acceptance: no start after shutdown; accepted runs remain awaited; existing auth, cancellation, ownership and engine tests retain their assertions. Verify the full baseline and real Docker/k6 smoke.

Verification: frozen pnpm install and the full `pnpm check` passed (33 API/orchestration integration tests, including shutdown, consent/auth and cleanup). `pnpm test:engine` passed all three real Docker/k6 scenarios: interruption/crash recovery, measured-only custom workloads and browser-started cancellation; unrelated resources remained unchanged. The new Rust regression proves a session refuses starts after shutdown. Remote security/browser/engine checks remain required.

Stack compatibility: encode plan digests per byte, preserving lowercase 64-character SHA-256 with both the existing sha2 and the independent sha2 0.11 upgrade in PR #45. The digest regression and strict Clippy pass.
