import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export function verifyGate(jobs) {
  for (const job of ['check', 'browser', 'visual', 'security'])
    assert.equal(jobs[job]?.result, 'success', `The ${job} job must succeed.`);
  // A repository with an engine job decides in its own scope job; the others state it in check.
  const decision = jobs.scope ?? jobs.check;
  assert.equal(decision.result, 'success', 'The engine decision must succeed.');
  const required = decision.outputs?.engine;
  assert.ok(required === 'true' || required === 'false', 'Engine applicability must be explicit.');
  if (required === 'true')
    assert.equal(jobs.engine?.result, 'success', 'Required real engine checks must succeed.');
  else if (jobs.engine)
    assert.equal(
      jobs.engine.result,
      'skipped',
      'An inapplicable engine check must be explicitly skipped.',
    );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyGate(JSON.parse(process.env.JOB_RESULTS ?? '{}'));
  console.log('All applicable required jobs passed.');
}
