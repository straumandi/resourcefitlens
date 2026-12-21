# Security dependency update - 21 December 2026

Acceptance: `pnpm check:security` passes again on `main`'s dependency set, with every
required check unchanged and no advisory ignored.

The PR gate started failing on every branch because of advisories published after the
last merge, not because of a repository change.

- `serde_json` 1.0.154 -> 1.0.157: RUSTSEC-2026-0649, RUSTSEC-2026-0650 (stack overflow
  while parsing untrusted input) and RUSTSEC-2026-0659. This code ships in the binary.
- `pin-project-lite` 0.2.17 -> 0.2.19: the old version was yanked, which `deny.toml` rejects.
- The rest of the open Dependabot Cargo group (patch updates), so one lockfile change is
  reviewed instead of two.
- `vite` 8.3.5 -> 8.3.8: critical advisory GHSA-p4f5-76q4-ffq7 (dev server only, fixed in
  8.3.7). 8.3.8 is the version RebuildLens already runs; 8.4.x is left to the regular
  dependency update.
