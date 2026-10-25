# Changelog

All notable changes to ResourceFitLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- **Experiment format:** bundles now require `plannedRepetitions` and `completion` (`complete`, `cancelled`, `failed`); the runner records both. A group with fewer recorded trials than planned, or a cancelled/failed capture, is inconclusive and can never pass.
- **Report format:** reports carry one engine `verdict` (outcome, exit code, summary, counts) plus a per-group `reason` and planned/recorded trial counts. CLI exit codes, human output, `--json` and the UI read it.
- `compare --json --open` keeps stdout to the report; the session link goes to stderr.
- Documented outcome semantics (docs/OUTCOMES.md) and a minimal analysis-only CI workflow (docs/CI.md).
- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- The UI and illustrative sample are located relative to the installed binary instead of the build machine.
