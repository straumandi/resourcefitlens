# Release-quality UI states, keyboard flows and visual regression checks (#14)

Stacked on the browser run workflow (#13), whose run states are launch-specific.

Acceptance: keep the visual direction and a short first journey; cover no data, loading and
progress, partial/unsupported evidence, backend/operation failure, cancellation, stale results,
long identifiers, empty search and export with a next action; both themes, keyboard-only,
focus restoration and announcements, reduced motion, zoom and mobile with a documented manual
pass; deterministic baselines in a pinned environment with reviewed diffs; real backend and the
packaged application.

Approach: port ModuleLens's reviewed tooling (digest-pinned Playwright image, `tools/visual.mjs`,
`playwright.visual.config.ts`, `tools/packaged-ui.mjs`) rather than design a second one. Visual
states mock every `/api` response with fixed data and a fixed clock. Live journeys are tagged
`@live` and rerun against the extracted release archive in CI.

Coverage map: no data → the illustrative sample is labelled; loading → existing status line;
progress → `run-measuring-light`; partial evidence → "Inspect evidence so far" and the cancelled
capture notice; backend failure → `service-down-dark` and the lost-connection state; cancellation
→ `cancelled-light`, `run-connection-lost-dark` (cancelling); cleanup failure →
`run-cleanup-failed-dark`; long identifiers, empty search and export each have a baseline. A run
report is labelled "Measured run" so it is never mistaken for the sample.

Not done: a human screen-reader and forced-colours pass (recorded as release follow-ups);
export download failure has no distinct UI state (the browser owns the download).

Verification: `pnpm test:visual` (15 baselines, pinned container), `pnpm check:ui`,
`pnpm package` + `pnpm test:packaged-ui` (7 live journeys on the packaged binary), `pnpm check`.
