# Changelog

All notable changes to ResourceFitLens are recorded here. Versions follow [Semantic Versioning](https://semver.org/). The release procedure is in [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- Runner samples target and generator containers during the measured phase (Docker Engine stats via `docker system dial-stdio`): sampled peak working set, CPU utilization and throttling per trial. A saturated or unobserved generator is no longer healthy. Measured-phase failures keep target state and samples.
- Self-contained release archives for macOS arm64 and Linux x64 with a CycloneDX inventory and SHA256 checksums, smoke-tested outside the checkout.
- The UI and illustrative sample are located relative to the installed binary instead of the build machine.
