# Visual regression baselines

`pnpm test:visual` renders critical views and launch states and compares them pixel for pixel (`maxDiffPixelRatio: 0`) with `tests/visual/__screenshots__`.

## Pinned environment

| Part    | Pin                                                                                                                                                                                                |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image   | `mcr.microsoft.com/playwright@sha256:6e4815b5…d79e` (v1.66.1-noble, **linux/amd64** manifest)                                                                                                      |
| Browser | The image's bundled Chromium, software rendering (`--use-angle=swiftshader --in-process-gpu`, `--font-render-hinting=none`)                                                                        |
| Fonts   | The image's system fonts; the app uses a system font stack and ships no web fonts                                                                                                                  |
| Page    | 1440×1000 CSS px (phone views 390×844, long identifiers 1024×900), scale `css`, `reducedMotion: reduce`, animations disabled, caret hidden, locale en-US, UTC, clock fixed at 2026-10-26 12:00 UTC |
| Data    | Recorded fixture data; live states use the production build with every `/api` response fixed in the test                                                                                           |

`tools/visual.mjs` copies the checkout into the container without `node_modules`, `target`, builds or `.git`, installs with the frozen lockfile, builds both apps, serves them with `vite preview`, and runs `playwright.visual.config.ts`. The same command runs in CI (native amd64) and locally (Docker Desktop on Apple silicon emulates amd64 with Rosetta, about four minutes). Host-rendered screenshots are not comparable and are never used as baselines.

## Runtime and cleanup

A local run takes about 6 minutes on an Apple silicon Mac (15 views in 5.8 minutes of tests under QEMU) and under 2 minutes in CI. The container is named `<product>-visual-<uuid>` and removed when the run ends, fails, times out (`VISUAL_TIMEOUT_MINUTES`, default 30) or is interrupted; Playwright's `globalTimeout` (20 minutes) fails a hung run first. If Docker Desktop offers Rosetta for amd64 emulation it is usually faster than QEMU.

## Covered views

App: illustrative sample (light, dark, phone list, phone answer), measured evidence with a run plan to review, preview-only session, run in progress, run cancelling after a lost connection, run whose cleanup failed, cancelled capture, local service unavailable, long identifiers, empty search, export review dialog. Site: full page (light, dark).

## Updating baselines

1. Make the UI change and run `pnpm test:visual`. Failing comparisons write `expected`, `actual` and `diff` images to `test-results/visual/results`.
2. Review every diff. Only if each change is intended, run `pnpm test:visual --update`.
3. Look at every changed file in `tests/visual/__screenshots__` (`git diff --stat`, then open each image) and mention the reviewed changes in the PR.

Never update baselines to make CI green without reviewing the images. A change of image digest, browser flags or fonts is a deliberate baseline refresh in its own commit.
