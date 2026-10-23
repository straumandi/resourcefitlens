# Release packaging

Issue #6. Branch `feat/release-packaging` from `main`. Same design as the ModuleLens and RebuildLens #6 changes.

## Acceptance criteria

- The binary locates the UI and illustrative sample relative to its installed path (`share/resourcefitlens`) or a source checkout, never `CARGO_MANIFEST_DIR`; unit tests cover installed, checkout and missing layouts with spaces and non-ASCII paths. `APP_ASSETS` keeps working for a checkout root.
- `pnpm package` builds a locked release archive per required platform with UI and examples, a CycloneDX inventory and SHA256 checksums. Build-machine paths are remapped out of the binary.
- `pnpm smoke:package` verifies the checksum first, then runs the packaged CLI and UI from an unrelated directory with no Node, Rust, pnpm or Docker on `PATH`, including a read-only installation and uninstall.
- CI builds and smoke-tests the Linux x64 archive on every PR inside the gated `check` job. An owner-triggered workflow builds both platforms and can create only a draft release from a tag.
- RELEASING.md documents the tooling comparison, prerequisites, npm launcher approach, name availability, procedure and rollback.

## Not done here (owner actions)

Reserving npm/crates.io names, running the release workflow, publishing a release, and npm launcher packages. macOS arm64 evidence is local (including a real Docker/k6 `run` from the packaged binary) plus the manual release workflow; PR CI covers Linux x64 only.
