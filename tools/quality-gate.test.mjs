import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyGate } from './quality-gate.mjs';
const baseline = () => ({
  check: { result: 'success', outputs: { engine: 'false' } },
  browser: { result: 'success' },
  visual: { result: 'success' },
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
test('gate reads the engine decision from a scope job when there is one', () => {
  const jobs = (scope, engine) => ({
    ...baseline(),
    check: { result: 'success', outputs: {} },
    scope: { result: 'success', outputs: { engine: scope } },
    engine: { result: engine },
  });
  assert.doesNotThrow(() => verifyGate(jobs('true', 'success')));
  assert.doesNotThrow(() => verifyGate(jobs('false', 'skipped')));
  assert.throws(() => verifyGate(jobs('true', 'skipped')));
  assert.throws(() => verifyGate(jobs('false', 'failure')));
  assert.throws(() => verifyGate(jobs(undefined, 'skipped')));
  for (const result of ['failure', 'cancelled', 'skipped'])
    assert.throws(() =>
      verifyGate({ ...jobs('false', 'skipped'), scope: { result, outputs: { engine: 'false' } } }),
    );
});
test('gate rejects failed, cancelled, missing, skipped or ambiguous requirements', () => {
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    for (const job of ['check', 'browser', 'visual', 'security']) {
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
