# Dependency PR review - 23 December 2026

Combines and verifies the open Dependabot PRs #86 (GitHub Actions) and #88 (npm) on `main`.

Main changes: TypeScript 7.1.2, Vite 8.4, Playwright 1.66.1, Oxlint 1.98.0, Oxfmt 0.83.0, Tailwind 4.3.5, Lucide 1.94.0, React Query 5.108.9 and Radix patch releases.

## Acceptance and risk

- Update the exact reviewed tool pins in `.engineering/policy.json` (`oxlint` 1.98.0, `oxlint-tsgolint` 7.1.2000, `oxfmt` 0.83.0). Shared-file hashes, lint rules and required checks are unchanged.
- Move the pinned visual-test image to the official Playwright `v1.66.1-noble` image, because the browser in the image must match `@playwright/test`. The digest was read from Microsoft's registry.
- `packages/ui/styles.css` differs only in whitespace inside one `calc()`, from the new formatter.

## Verification (macOS arm64, Node 22.21.0, pnpm 11.25.0, Rust 1.99.1)

- Passed: `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm check:ui` (18/18 journeys), `pnpm package`, `pnpm smoke:package` (6/6), `pnpm test:packaged-ui` (7/7).
- Passed: `pnpm test:visual`, 15/15 against the existing baselines, so no screenshot changed.
- Pending in CI: Linux x64 `check`, visual comparison, `security` scanners and `quality-gate`, plus the real-engine job.
- The workflow action pins were compared with the tags of their official repositories.
