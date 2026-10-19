# ResourceFitLens design direction

An experiment console built around one question: at which tested memory/CPU budget did behavior change? Glacier-blue signals, midnight navy and crisp light surfaces give the app a distinct identity within the Lens family. Restrained rose marks failures; observed passes use green; inconclusive findings stay neutral. Text, icons and labels carry the result alongside color.

## Identity

`assets/logo.svg` is an original fitted-frame mark: a workload-sized tile within an explicit angular boundary. The same original vector serves application/site navigation and the Vite-built favicon. The README banner uses its geometry and palette. Keep it static, simple and recognizable at small sizes. No remote icon/font requests or new dependencies are required.

## Inspector

Read the experiment in this order: release identities → workload and host → outcome counts → budget matrix → finding and repetition evidence. The semantic comparison table retains explicit baseline/candidate columns, median-of-trial-p95 labels, and transparent policy. Selection uses an inset marker, tint and pressed state. The evidence panel keeps each version, repetition, validity reason, metric and container state inspectable. Inconclusive outcomes use a neutral finding instead of a failure-colored panel.

Keep meaningful type sizes. On phones and narrow workspaces, the table scrolls inside a named keyboard-focusable region with a sticky budget column. A scroll hint and explicit link to selected-budget evidence support the narrower layout. On wide screens, matrix and detail sit side by side; intermediate embedded layouts keep the finding beside the trial inspector. Long identifiers, workload descriptions and diagnostics wrap within their own containers.

## Project site

The page in `packages/ui/Landing.tsx` explains the product with a fixture-derived memory/CPU map, a short workflow, the actual embedded inspector, evidence principles, source setup and clear boundaries. The map and explorer are explicitly illustrative, never benchmark claims. The Docker/k6 runner stays experimental; this UI update does not establish enforcement, performance quality, production capacity or release readiness.

## Interaction and verification

Use rem tokens with a 12px floor, readable contrast, visible focus, semantic headings/table, Ctrl/Cmd+K search, arrow-key tabs, Radix dialogs and reduced-motion support. Themes follow the system until the visitor chooses. Preserve the full creator credit and saturated red heart in both themes.

Review actual app/site browser captures at phone, tablet and desktop sizes in both themes. Keep search/filter, import/export, budget selection and repetition navigation working. Test table scrolling without page overflow and neutral presentation of incomplete imported evidence. Current-head CI remains required; owner action is still necessary to merge, publish or change repository visibility.
