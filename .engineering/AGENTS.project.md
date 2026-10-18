## ResourceFitLens invariants
- No measured requests/required metrics, unknown limits, or unavailable generator validity may silently pass.
- OOM needs explicit engine/cgroup evidence; exit 137 alone is not proof.
- Both versions failing is not a newly introduced regression; per-trial p95 medians are not pooled percentiles.
- Results apply only to the recorded workload/host/budgets; illustrative samples and protocol doubles are not measurements.
- Runner/limit/lifecycle changes need real Docker/k6 validation, owned cleanup, cancellation, and failure evidence.
- Cleanup acts only on proven ownership; never global prune. Keep the runner experimental until real-engine gates pass.
