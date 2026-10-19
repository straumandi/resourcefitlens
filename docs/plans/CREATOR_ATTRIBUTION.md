# Creator attribution

Owner request: 19 October 2026. Extend the latest accessibility PR with a visible maker signature in the local application, project site, and README.

Acceptance: one Andreas Armanious credit per standalone page (avoid repeating it in embedded previews), profile link to https://github.com/straumandi, inline GitHub/heart icons, a subtle palette-aware pill, visible keyboard focus and 44px minimum target, responsive layout, brief initial motion and hover/focus feedback, and no animation with reduced motion. No tracking, remote icon requests, or dependencies added.

Preserve the current accessibility baseline and all comparison/evidence behavior. Verify formatting, lint, TypeScript, production builds, and browser journeys for light/dark, mobile, keyboard, and reduced motion. GitHub CI must validate the pushed head; report local and CI results separately. Keep the PR draft; do not merge or publish.

Local validation: frozen install, frontend lint/type checks, formatting, and both production builds passed. Browser journeys are run in isolated processes using Chromium 153 from a temporary test-only npm installation because this environment's single-process browser closes on context reuse. The CI browser configuration is unchanged. Real Rust/API sessions are checked by GitHub CI, not claimed from these local UI runs.

The heart uses a clear red in both themes: #e11d2e on light surfaces and #ff3b3b on dark surfaces. Preserve its solid fill, contrast, and reduced-motion behavior; the existing browser journey checks the rendered color and fill after hover/focus.
