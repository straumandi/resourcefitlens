# ResourceFitLens engineering profile

Pure policy evaluation and Docker/k6 orchestration are separate layers. Imported evidence contains producer assertions; analysis cannot independently prove past enforcement. Keep uncertainty visible and the sample explicitly illustrative.

Highest-risk surfaces: true cgroup enforcement; generator/host validity; OOM attribution; readiness and warmup/measurement boundaries; target identity; cancellation/daemon failure and owned-resource cleanup. A fake Docker protocol validates orchestration behavior, not real enforcement or benchmark quality. Runner/limit/lifecycle changes need real-engine evidence before their PR may be considered complete.

Trial, group and cell outcomes and the variant are Rust enums generated into TypeScript unions. The report and imported experiment bundle are versioned and validated against the generated contract in the browser; see docs/plans/GENERATED_CONTRACTS.md.

Known outstanding release gate from the earlier preview: actual Docker enforcement/measurement/cancellation validation was not performed. Verify current status rather than copying old pass claims. No green gate may be invented to promote the experimental runner.

CI now requires a real Docker/k6 smoke when runner, contracts, shared tooling/policy, fixtures, dependencies or unknown paths change. UI/prose-only changes omit Docker. Missing diff information broadens checks; renames are treated as separate deleted/added paths. The smoke checks six measured trials and inspected limits. It does not replace OOM-under-load, cancellation, host-interference and recovery release validation.

Trust boundaries, redaction and residual risks: [THREAT_MODEL.md](THREAT_MODEL.md). New endpoints, inputs and exports update it with their tests.
