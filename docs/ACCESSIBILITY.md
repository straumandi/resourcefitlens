# Accessibility review record

Automated checks (axe, WCAG 2.0/2.1/2.2 A and AA tags) run on the app and site in both themes, the export dialog, imported and measured evidence, and the run panel as part of `pnpm check:ui`. Automated checks cannot certify accessibility; this record describes the additional pass that accompanies them.

## Pass — 26 October 2026, macOS 27 arm64, Chromium (Playwright 1.64.1)

Performed by an agent driving the browser through Playwright, not by a person using assistive technology.

| Area                | What was checked                                                                                                                                             | Result                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Keyboard only       | Skip link, budget search and filters, matrix rows, trial tabs, Export and Open evidence dialogs, run consent and Start run, Clear filters on an empty search | Complete without a pointer. Automated in `keyboard only: …` and `browser run: … @live` |
| Focus restoration   | Closing Export and Open evidence with Escape returns focus to the button that opened them; Inspect evidence moves focus to the workspace                     | Passed (Radix dialog triggers); asserted in `keyboard only: dialogs return focus …`    |
| Announcements       | Run phase changes use a polite status region; lost connection, cleanup failure and request errors use `alert`; the cancelled-capture notice is a `status`    | Verified in the accessibility tree                                                     |
| Zoom and reflow     | 390 px phone layout for the app, the site and the run panel; no horizontal page scroll                                                                       | Automated; visual baseline `app-phone-dark`                                            |
| Reduced motion      | `prefers-reduced-motion: reduce` disables smooth scrolling and decorative animation                                                                          | Visual baselines render with reduced motion                                            |
| Long identifiers    | 200-character image references wrap without horizontal page scroll                                                                                           | Visual baseline `long-identifiers-dark`                                                |
| Contrast and themes | Both themes pass axe colour-contrast on every audited view, switched through the app's own toggle                                                            | Automated                                                                              |

## Update — 24 December 2026, inspector redesign

The limits are now one list with one tab stop, arrow keys, Home and End. There are no trial tabs; a button in each row of the run table shows that run's evidence. On narrow screens the list and the answer take turns; focus moves to the answer and back to the chosen limit. The browser tests cover this, and axe passes on every audited view in both themes. The rows on the matrix and trial tabs above describe the earlier layout.

**Not done:** a pass with VoiceOver, NVDA or JAWS, and Windows High Contrast / forced-colours mode. Screen-reader output was inferred from roles and names, not heard. A person should do both before release.
