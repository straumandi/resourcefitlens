# Inspector redesign

The owner asked for a better inspector UI and UX on 23 December 2026 and chose one of three mockups: a list next to the answer, with the whole result in one sentence on top.

## Problem

The inspector opened with counters and a matrix of budgets. The reader had to pick a cell, read a finding and step through trial tabs to learn why a release failed. The same information sat in several panels, and on a phone the matrix scrolled sideways.

## Acceptance criteria

- The first line answers the question for the whole comparison, for example at how many limits the new release fails and where it still passes.
- The list groups the limits by what changed between the releases and gives each reason in a few words.
- The selected limit shows, in this order: what happened, why, every run of both releases, the next step, how it was decided, and where the evidence comes from. Nothing essential is behind a tab.
- Every existing function stays: plan review, consent, run progress and cancel, import, export, search, filters, evidence per run, copy.
- On a narrow screen the list and the answer take turns, and focus follows.
- The list is one tab stop with arrow keys, Home and End. Axe finds nothing in both themes. Nothing scrolls sideways at 320 px.

## Approach

`packages/ui/workbench.tsx` and `workbench.css` hold the layout, search, filters, keyboard handling and the narrow-screen behavior. They know nothing about releases and are identical in the three Lens repositories. `packages/ui/wording.ts` turns the structured outcomes of a report into sentences; it is pure and tested on its own. The report format, the engine and the CLI texts do not change.

## Risks

- Short sentences can claim too much. The wording follows the project invariants: an exit code alone is not an out-of-memory stop, missing evidence and an unfinished run never read as a pass, example data is not a measurement, and a result holds for the tested load only. `tests/e2e/wording.spec.ts` checks these cases.
- The shared files can drift between the repositories. `docs/DESIGN.md` says to change them in all three.
- The project site embeds the inspector, so it changes the next time the site is published.

## Verification

`pnpm check`, `pnpm check:ui`, `pnpm test:visual` with every changed baseline reviewed.
