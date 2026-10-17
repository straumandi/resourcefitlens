import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export function verifyGate(jobs) {
  assert.equal(jobs.check?.result, 'success', 'Baseline must succeed.');
  assert.equal(jobs.security?.result, 'success', 'Security must succeed.');
  const required = jobs.check?.outputs?.engine;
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
