# PR #50 review fixes

Clear plan and consent when selecting a different plan. A pending or failed preview must never leave a previous plan startable. Poll sequentially, abort on unmount and reject older status revisions.

Acceptance: targeted negative tests and the full baseline pass. UI behavior needs browser journeys; visual runner changes need real Docker cleanup and pinned visual comparison. Protocol doubles are not engine measurement evidence.

Verification: frozen pnpm install and full `pnpm check` passed (33 integration tests). `pnpm check:ui` passed all 15 Chromium journeys, including delayed/refused plan selection, explicit consent, live progress, cancel/reload, both themes, axe, keyboard use and mobile layout. Browser run tests use the Docker protocol double, not engine measurements. Remote security/engine gates remain required.
