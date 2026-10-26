import json
import sys
from pathlib import Path

# Usage: verify-engine.py [experiment.json] [--script]
args = [a for a in sys.argv[1:] if not a.startswith("--")]
path = Path(args[0] if args else "experiment.json")
experiment = json.loads(path.read_text())
trials = experiment["trials"]
assert len(trials) == 6, "Expected three real trials for each variant"
for trial in trials:
    assert trial["limitsVerified"] is True, "Docker limits were not inspected successfully"
    assert trial["error"] is None, trial["error"]
    assert trial["requests"] and trial["requests"] > 0, "No measured requests"
    assert trial["p95Ms"] is not None, "No latency evidence"
    assert trial["errorRate"] is not None, "No error-rate evidence"
identity = experiment["workloadIdentity"]
assert identity["generator"].startswith("sha256:"), "Generator identity missing"
if "--script" in sys.argv:
    assert identity["kind"] == "script" and len(identity["sha256"]) == 64, identity
    # The example sends two requests per iteration; setup() traffic must be excluded.
    assert all(t["requests"] % 2 == 0 for t in trials), "Setup traffic reached measured counters"
print(f"Real Docker/k6 smoke ({identity['kind']} workload) produced measured trials with inspected limits; this is not full runner release validation.")
