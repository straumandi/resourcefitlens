# Compatibility and troubleshooting

This is the supported **preview surface**, not a production benchmark certification.
No GitHub release is published as of 25 October 2026. Use a checksum-verified
archive from a reviewed CI run or build one with the pinned checkout toolchain.

| Surface                | Established scope                                                                                 | Boundary                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Portable analysis      | schema 1 experiment/report; versioned Rust-generated validators                                   | Missing/unknown metrics or enforcement/generator validity remain inconclusive                                             |
| Packaged app           | macOS arm64, Linux x64 glibc 2.39+ archive layouts                                                | No native Windows, Intel macOS, musl or npm/crates distribution                                                           |
| Analysis prerequisites | Extracted binary/UI/examples only                                                                 | No Node, Rust, pnpm or Docker needed                                                                                      |
| Contributor toolchain  | Rust 1.99.1, pnpm 11.25.0, Node >=22.16; actual check versions in release record                  | Lockfiles are authoritative; use frozen installs                                                                          |
| Experimental workload  | built-in HTTP GET or one user k6 script ([contract](WORKLOADS.md)), one isolated target, k6 1.0.0 | No script bundles/remote imports/data files, support services, stateful-target resets, full host or generator utilization |
| Docker                 | locally available images; inspected configured memory/CPU and final target state                  | Protocol doubles do not prove enforcement; rootless/Desktop/Linux variants need their real gates                          |
| Browser                | pinned Playwright 1.64.1 Chromium/axe journeys, both themes/mobile/keyboard                       | Browser runs inspect evidence; they cannot schedule experiments                                                           |

The pending context/identity/capability PR (#34) has a limited Docker Desktop arm64
smoke and a stricter k6 digest contract. It is **not part of this main-based docs
branch**. Likewise #16 outcome work remains separate. Read the exact checked-out
runner documentation; do not assume an open PR is already installed.

## Symptoms and next steps

| Symptom                                | Next step                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Archive checksum fails                 | Stop before extraction/execution; obtain the complete archive and its matching checksums from the same reviewed run                                             |
| Binary will not start on Linux         | Check x64/glibc 2.39+ and archive target; other libc/architectures are not supported                                                                            |
| Browser assets missing                 | Keep bin/ and share/ together; reinstall/extract the full archive. In source use pnpm build:web. APP_ASSETS must point at a trusted share directory or checkout |
| Local session is unauthorized          | Open the fresh link printed by that process; keep its fragment/sessionStorage credential private. A report contains no session credential                       |
| Newer schema/unknown fields            | Use the matching CLI/browser build and schema-1 evidence; do not remove fields until a report happens to pass                                                   |
| Inconclusive or zero requests          | Inspect trial validity reasons; do not relabel missing metrics, unknown limits or generator health as a pass                                                    |
| Docker unavailable/image missing       | Analysis and plan still work. For trusted run, start the intended local daemon and provision reviewed images explicitly; the runner never silently pulls        |
| Readiness failed                       | Inspect target startup and the health path in an isolated fixture; no measured trial is established by a failed probe                                           |
| Cleanup incomplete                     | Retain the private owned.json ledger and inspect names/labels/context before the documented cleanup command; never global-prune unrelated resources             |
| Both variants fail                     | This is not a newly introduced regression; inspect the tested policy and per-trial evidence                                                                     |
| Peak memory/CPU/host contention absent | Sampled peak working set and CPU/throttling come from the Docker stats stream; missing samples stay unavailable, and samples are not exact application peaks    |

Exit codes for the checked-out CLI: 0 means no newly observed regression, 1 means
at least one baseline-pass/candidate-fail cell, 2 means invalid input, operational
failure, any inconclusive cell or a cancelled/failed capture. Both-fail is visible
at exit 0; 0 is not proof all cells pass. See [outcome semantics](OUTCOMES.md).

The built-in fixture example is safe only on a reviewed isolated development
engine. Images execute code; consent and containers are not a security sandbox.
Use [support](../SUPPORT.md) and [security status](../SECURITY.md) with redacted,
synthetic reproductions.
