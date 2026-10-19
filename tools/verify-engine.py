import json
from pathlib import Path

experiment = json.loads(Path("experiment.json").read_text())
trials = experiment["trials"]
assert len(trials) == 6, "Expected three real trials for each variant"
for trial in trials:
    assert trial["limitsVerified"] is True, "Docker limits were not inspected successfully"
    assert trial["error"] is None, trial["error"]
    assert trial["requests"] and trial["requests"] > 0, "No measured requests"
    assert trial["p95Ms"] is not None, "No latency evidence"
    assert trial["errorRate"] is not None, "No error-rate evidence"
print("Real Docker/k6 smoke produced measured trials with inspected limits; this is not full runner release validation.")
