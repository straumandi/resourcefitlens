# PR #35 review follow-up — 25 October 2026

Acceptance: a finite nonnegative latency admitted by the experiment parser must
keep a finite group median, for odd and even repetition counts. The previous
(lo+hi)/2 overflowed even for three equal1e308 values and JSON serialized infinity
as null. Use lo+(hi-lo)/2 over sorted validated nonnegative values. Tests cover
one, two and three large finite inputs, preserving exact median outcomes.

Verification: pnpm check passed (32 Rust tests,29 contract and14 integration tests).
Browser journeys run separately; local security blocked at missing actionlint;
subsequent scanners did not run. No runner, CLI exit or threshold policy changed.
Separate read-only review confirmed the validation assumptions and midpoint bound.
