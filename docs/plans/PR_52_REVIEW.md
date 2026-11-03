# PR #52 review fixes

Use Docker container IDs recorded for this invocation for cleanup, never a name that may belong to another invocation. Bound cleanup, validate deadlines and stop the attached client on timeout. Keep visual baselines unchanged.

Acceptance: targeted negative tests and the full baseline pass. UI behavior needs browser journeys; visual runner changes need real Docker cleanup and pinned visual comparison. Protocol doubles are not engine measurement evidence.

Verification: frozen pnpm install and full `pnpm check` passed before and after refreshing the parent stack. The first post-merge run had a protocol-double workload failure (32/33 passed) during concurrent verification; its log is retained in the review evidence. A full isolated post-merge run passed all 33 integration tests (62 seconds). Final lint and all six cleanup regressions passed. The rebuilt browser suite passed all 16 journeys, including plan selection and keyboard focus.

Visual limitation: the first emulated run was killed with SIGKILL (cause unknown); the isolated run passed eight views then stalled and was stopped via SIGTERM (143). Its owned container was removed. No baselines changed. Full pixel comparison must pass on native Linux CI; keep this PR draft while that evidence is missing. The same shared cleanup runner passed real deadline removal and 17/15 visual views in ModuleLens/RebuildLens respectively.

Stack refresh retains both appended browser tests and includes the reviewed shutdown and plan-consent fixes. An earlier browser run was started before the production rebuild and exercised the old bundle; the 16-pass result above is against the rebuilt application.
