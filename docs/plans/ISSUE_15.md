# Accurate public documentation and support workflows (#15)

Base: origin/main, not pending Docker #7 or outcome #16 branches. Acceptance:
packaged first-use story and prerequisites; reconciled status/site/roadmap;
compatibility/troubleshooting + exact check record; private security route and
forms/contribution/conduct support; MIT/attribution review; links/examples and
independent first-use review.

Approach: lead with the actual checksum-verified archive layout while explicitly
stating no release is published. Separate available preview commands from planned
runner/UI work and pending PRs. Use small native issue forms and local link checks;
run package/smoke from outside the checkout and ask a separate review pass.

Risks/gates: private reporting API returns404 and no verified alternate intake is
known; document blocked rather than invent contact details. Actual publication,
Linux final-branch checks, broad real-engine release validation and transitive
license-text review remain owner/external gates. Do not edit generated AGENTS
policy or #16 outcome semantics to make prose true.

Verification: pnpm check, pnpm check:ui, pnpm check:security, pnpm package,
pnpm smoke:package, link/form checks and independent packaged first-use review.

Handoff: baseline passed; ten browser journeys passed; packaged build and six
smoke checks passed. Independent first use ran with empty PATH and confirmed
expected exits, exports, plan and authenticated demo. Its broken archive help/link
finding was fixed and rechecked, with a recurring packaged-link smoke assertion.
Security scanner missing actionlint is blocked locally. No private intake is
verified (API404), no release is published, and complete transitive distribution
notice review remains explicit owner work. No visibility/Pages/release changed.
