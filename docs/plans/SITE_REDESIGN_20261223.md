# Project site redesign

The owner asked for better UI and UX on the three project sites on 23 December 2026.

## Problem

The old page looked like a template (slogans above every heading, numbered cards, a mock window), took long to say what the tool does, led with a source build although release archives exist, and did not mention coding agents.

## Acceptance criteria

- The first screen says what the tool does and shows it: the limits of two releases (`demo.json`, labelled as example data) and a table of measured Docker results.
- Installation starts with the verified release archive for the visitor's system; other systems and the source build are one tab away.
- The page shows how to connect a coding agent and what it gets back.
- Limits are visible without a click.
- Link previews have a title, a description and an image.
- No request leaves the site's own origin. No new dependency.
- Axe finds nothing in both themes at 360, 768 and 1280 px, nothing scrolls sideways at 320 px, tabs follow the keyboard pattern, text stays at 12 px or more.

## Approach

The landing page moves from `packages/ui` to `apps/site`, because only the site uses it; its styles leave the app's stylesheet. The shared parts are copied files (`kit.tsx`, `kit.css`) rather than a package, since the repositories release independently.

## Risks

- Removing landing styles from the shared stylesheet could change the app. The visual baselines of the app must stay as they are.
- The kit can drift between the repositories. `docs/DESIGN.md` says to change it in all three.
- The install command points to the version in `package.json`. Publish the site after the release, not before.

## Verification

`pnpm check`, `pnpm check:ui`, `pnpm test:visual` with reviewed site baselines, and the live page after publishing.
