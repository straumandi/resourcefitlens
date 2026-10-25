# Using ResourceFitLens in CI

CI should **analyze** evidence, not run workloads. Capture evidence with `resourcefitlens run` on a trusted machine you control, then commit it or pass it to CI as an artifact. `compare` reads the bundle without running anything in it: no containers, scripts or commands.

```yaml
# .github/workflows/resource-budgets.yml (example)
name: resource budgets
on: pull_request
permissions:
  contents: read
jobs:
  compare:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v6 # pin to a commit SHA in real workflows
      - name: Install ResourceFitLens
        run: |
          # Download a release archive for linux-x64 and verify it against SHA256SUMS first.
          echo "$PWD/resourcefitlens/bin" >> "$GITHUB_PATH"
      - name: Compare recorded evidence
        run: resourcefitlens compare evidence/experiment.json --json > resourcefitlens-report.json
      - name: Keep the report
        if: always()
        uses: actions/upload-artifact@v4 # pin to a commit SHA in real workflows
        with:
          name: resourcefitlens-report
          path: resourcefitlens-report.json
```

The step's exit code is the report's `verdict.exitCode`:

| Exit | Meaning                                                                                                 | Suggested CI handling                                                            |
| ---- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 0    | Every budget was decided and none regressed                                                             | pass                                                                             |
| 1    | At least one budget regressed (baseline pass → candidate fail)                                          | fail the job                                                                     |
| 2    | Inconclusive or incomplete evidence, a cancelled/failed capture, invalid input, or an operational error | fail the job and inspect `verdict.summary` or stderr. Do not treat it as a pass. |

`--json` keeps stdout to the report alone, and diagnostics go to stderr. A downstream step can read `verdict.outcome` and `verdict.summary` from the uploaded report instead of parsing text. Treat a bundle from an untrusted fork like any other untrusted input: `compare` validates it strictly and never executes it, but the decision is only as trustworthy as whoever captured the evidence.
