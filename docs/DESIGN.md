# ResourceFitLens design direction

An experiment console built around one question: at which tested memory/CPU budget did behavior change? Glacier-blue signals, midnight navy and crisp light surfaces give the app a distinct identity within the Lens family. Restrained rose marks failures; observed passes use green; inconclusive findings stay neutral. Text, icons and labels carry the result alongside color.

## Identity

`assets/logo.svg` is an original fitted-frame mark: a workload-sized tile within an explicit angular boundary. The same original vector serves application/site navigation and the Vite-built favicon. The README banner uses its geometry and palette. Keep it static, simple and recognizable at small sizes. No remote icon/font requests or new dependencies are required.

## Inspector

The first line says the whole result in one sentence, next to the two releases and the verdict with its exit code. Below it, a grouped list of memory and CPU limits stands beside the answer for the selected limit. The answer reads from top to bottom: both outcomes, what happened, why, every run, the next step, how the result was decided, and where the evidence comes from. No tabs, no counters without a sentence. Each run opens in place and shows its validity reason, metrics and container state. Inconclusive results stay neutral and never read as a pass. Selection uses a marker and `aria-selected` in addition to color. Example data is labelled above the result.

On narrow screens the list comes first; choosing a limit shows its answer with a way back. The table of runs keeps its columns and wraps inside them, so nothing scrolls sideways. Long identifiers, workload descriptions and diagnostics wrap within their own containers.

The layout comes from `packages/ui/workbench.tsx` and `workbench.css`, which are identical in the three Lens repositories; change them in all three. The sentences come from `packages/ui/wording.ts`. Change a sentence there, not in a component, and extend `tests/e2e/wording.spec.ts`. An exit code alone is never called an out-of-memory stop, and a result holds for the tested load only.

## Project site

The exhibit shows the limits of two releases side by side; a wider box means more memory, a taller one more CPU. It uses the bundled example and says that it is not a measurement. Measured results stand in their own section, match `docs/RELEASE_VALIDATION.md` and keep the runner labelled as experimental. The page (`apps/site/src/Landing.tsx`) opens with one exhibit, then the working inspector, installation from the release archive, the setup for coding agents and the limits of the tool. Navigation, command blocks, questions and footer come from `apps/site/src/kit.tsx` and `kit.css`, which are identical in the three Lens repositories; change them in all three. Tokens and the exhibit belong to this repository (`site.css`).

Write for someone who has never seen the tool: say what it does and what the reader gets, in plain words. No slogans above headings, no decorative cards or fake windows, no counts or claims without a source. The install command names the version in `package.json`, so publish the site only after that release is public. `apps/site/public/og.png` is a 1200×630 capture of the page for link previews; renew it when the opening changes.

## Interaction and verification

Use rem tokens with a 12px floor, readable contrast, visible focus, semantic headings/table, Ctrl/Cmd+K search, arrow keys in the list and tabs, Radix dialogs and reduced-motion support. Themes follow the system until the visitor chooses. Preserve the full creator credit and saturated red heart in both themes.

Review actual app/site browser captures at phone, tablet and desktop sizes in both themes. Keep search/filter, import/export, limit selection and the evidence of every run working. Test narrow layouts without sideways scrolling and neutral presentation of incomplete imported evidence. Current-head CI remains required; owner action is still necessary to merge, publish or change repository visibility.
