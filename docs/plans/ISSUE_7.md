# Docker context/identity/capability boundary (#7)

Base: origin/main. Scope excludes #16 outcome/exit-code work.

Acceptance: visible pinned local context; immutable targets and generator/native
architecture; pinned and actual k6 contract; Engine/VM/cgroup/capacity metadata;
CLI vs typed-client decision; pure bounded plan with total work; safe failures.

Approach: a preflight boundary validates Docker JSON, pins the socket for all
engine commands, resolves IDs before scheduling and records a diagnostic sidecar.
Use owned execution only for the actual k6 version probe, then normal trials.
The recovery ledger records the original endpoint/daemon. No model outcome or
report schema change is needed; portable imported evidence remains analysis-only.

Risks: an advertised capability/HostConfig is not measurement-time enforcement;
local Unix proxy and trusted-image boundaries remain. Runtime version probing
necessarily creates an owned transient container, unlike read-only static
preflight. Rootless/remote/emulated execution is unsupported. Sidecars/ledgers
have local identifiers; review sharing. Legacy ledger recovery now requires
manual inspection. Linux x64 and broader engine versions need actual evidence.

Verification: pnpm check; pnpm check:ui; pnpm check:security; real Docker Desktop
identity/capability smoke with six trials, required metrics, native image IDs,
matching inspected quotas/memory/swap and owned cleanup. Commands and evidence
are in docs/DOCKER_PREFLIGHT.md and docs/evidence/docker-preflight.

Final local evidence (macOS arm64): `pnpm check` passed (including 11 integration
and trust tests), `pnpm check:ui` passed 10 journeys across themes/mobile/keyboard/
axe. Real Docker Desktop 4.95.0 / Engine 29.8.2 / API 1.56 / cgroup 2 native arm64
produced six measured trials; required metrics and inspected memory/swap/CPU/image
identity passed. An independent run-label query found no owned containers/networks
and the successful runner removed its ledger. Sanitized artifacts are committed.
Separate review strengthened endpoint assertions and replacement-daemon refusal/
recovery coverage. `pnpm check:security` blocked at missing actionlint (ENOENT), so
later scanners did not run. Linux x64 and the broader enforcement/lifecycle release
matrix remain blocked/unrun; neither the supported range guard nor protocol double
is evidence those combinations were measured. Keep runner experimental and PR draft.
