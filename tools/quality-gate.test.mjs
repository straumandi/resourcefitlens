import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyGate } from './quality-gate.mjs';
const baseline = () => ({
  check: { result: 'success', outputs: { engine: 'false' } },
  security: { result: 'success' },
});
test('gate accepts successful baseline and explicit engine decisions', () => {
  assert.doesNotThrow(() => verifyGate(baseline()));
  assert.doesNotThrow(() => verifyGate({ ...baseline(), engine: { result: 'skipped' } }));
  const jobs = baseline();
  jobs.check.outputs.engine = 'true';
  jobs.engine = { result: 'success' };
  assert.doesNotThrow(() => verifyGate(jobs));
});
test('gate rejects failed, cancelled, missing, skipped or ambiguous requirements', () => {
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    for (const job of ['check', 'security']) {
      const jobs = baseline();
      jobs[job] = { ...jobs[job], result };
      assert.throws(() => verifyGate(jobs));
    }
    const jobs = baseline();
    jobs.check.outputs.engine = 'true';
    jobs.engine = { result };
    assert.throws(() => verifyGate(jobs));
  }
  for (const engine of ['', undefined, 'False', 'unknown']) {
    const jobs = baseline();
    jobs.check.outputs.engine = engine;
    assert.throws(() => verifyGate(jobs));
  }
});
