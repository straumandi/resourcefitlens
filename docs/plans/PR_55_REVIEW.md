# PR #55 review fixes

Release validation ignored nonzero Docker exits, so an unavailable daemon could look like an empty inventory. Bound the command and fail closed on spawn errors and nonzero exits; test missing CLI, successful empty inventory and daemon failure.

Acceptance: targeted negative tests and the full baseline pass. UI behavior needs browser journeys; visual runner changes need real Docker cleanup and pinned visual comparison. Protocol doubles are not engine measurement evidence.

Verification: frozen pnpm install and full `pnpm check` passed (34 integration tests). The new policy-tool regression distinguishes a missing Docker executable, a successful empty inventory and a nonzero daemon failure. The full packaged measurement campaign was not rerun; recorded measurements remain historical evidence, and this patch changes only the validation command boundary. Remote required checks remain pending.
