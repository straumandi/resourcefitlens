# Engine validation failure evidence

The experiment helper unconditionally removed its temporary directory after cleanup assertions. When Docker was unavailable or resources remained, that also deleted the ownership ledger needed for conservative recovery. Remove the directory only after the inventory successfully proves cleanup; otherwise report and retain its path.

Acceptance: failed cleanup retains its evidence; successful cleanup keeps normal temporary-directory removal. Baseline checks remain required. Historical measurements are unchanged.

Verification: frozen pnpm install and full `pnpm check` passed (27 integration tests). The additional negative subprocess regression drives the actual validation helper with a Docker command double, reports a failed cleanup and verifies its synthetic ownership ledger remains readable; final lint passed. This proves failure-evidence retention, not real engine enforcement. The full controlled measurement campaign was not rerun. Remote required checks remain pending.
