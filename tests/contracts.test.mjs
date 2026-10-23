import { ContractError, readJson } from '../packages/contracts/response.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateExperiment, validateReport } from '../packages/contracts/generated/validators.js';

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const bin = path.resolve('target/debug/resourcefitlens');
const demo = read('packages/contracts/demo.json');
const experiment = read('fixtures/illustrative.json');

test('bundled example and illustrative evidence satisfy the generated contract', () => {
  assert.ok(validateReport(demo), JSON.stringify(validateReport.errors));
  assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
});

test('real CLI report crosses the Rust/JavaScript boundary', () => {
  const result = spawnSync(bin, ['compare', 'fixtures/illustrative.json', '--json'], {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.ok([0, 1, 2].includes(result.status), result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
  assert.ok(report.cells.some((c) => c.outcome === 'regression'));
});

test('report schema and API schema describe the same report', () => {
  const report = read('packages/contracts/report.schema.json');
  const api = read('packages/contracts/api.schema.json');
  const { $schema: _, title: __, $defs, ...shape } = report;
  assert.deepEqual(api.$defs.Report, shape);
  for (const [name, definition] of Object.entries($defs))
    assert.deepEqual(api.$defs[name], definition, name);
});

const invalidReports = {
  'unknown report version': (r) => (r.schemaVersion = 2),
  'unknown experiment version': (r) => (r.experiment.schemaVersion = 0),
  'missing cell field': (r) => delete r.cells[0].outcome,
  'unknown top-level field': (r) => (r.extra = true),
  'unknown evaluated trial field': (r) => (r.cells[0].candidate.trials[0].cpuSeconds = 1),
  'invalid cell outcome': (r) => (r.cells[0].outcome = 'maybe'),
  'invalid group outcome': (r) => (r.cells[0].baseline.outcome = 'regression'),
  'invalid trial outcome': (r) => (r.cells[0].candidate.trials[0].outcome = 'oom_maybe'),
  'invalid variant': (r) => (r.cells[0].candidate.trials[0].variant = 'canary'),
  'non-finite latency': (r) => (r.cells[0].candidate.trials[0].p95Ms = Number.POSITIVE_INFINITY),
  'negative latency': (r) => (r.cells[0].candidate.trials[0].p95Ms = -1),
  'error rate above one': (r) => (r.cells[0].candidate.trials[0].errorRate = 1.5),
  'repetition out of range': (r) => (r.cells[0].candidate.trials[0].repetition = 31),
  'fractional repetition': (r) => (r.cells[0].candidate.trials[0].repetition = 1.5),
  'budget CPU out of range': (r) => (r.cells[0].budget.cpu = 128),
  'zero latency threshold': (r) => (r.experiment.policy.p95MaxMs = 0),
  'numeric string': (r) => (r.cells[0].budget.memoryMiB = '128'),
  'oversized evidence': (r) => (r.cells[0].candidate.trials[0].evidence = 'x'.repeat(16385)),
  'too many budgets': (r) =>
    (r.experiment.budgets = Array.from({ length: 25 }, (_, i) => ({
      ...r.experiment.budgets[0],
      id: `b${i}`,
    }))),
  'malformed nested group': (r) => (r.cells[0].candidate = []),
};
for (const [name, mutate] of Object.entries(invalidReports)) {
  test(`report validation rejects ${name}`, () => {
    const report = structuredClone(demo);
    mutate(report);
    assert.equal(validateReport(report), false);
    assert.ok(validateReport.errors?.length);
  });
}

test('JSON overflow to Infinity is rejected rather than rendered', () => {
  const text = JSON.stringify(experiment).replace('"p95MaxMs":300', '"p95MaxMs":1e400');
  assert.notEqual(text, JSON.stringify(experiment));
  assert.equal(validateExperiment(JSON.parse(text)), false);
});

test('imported evidence is checked against the same bounds the engine enforces', () => {
  for (const mutate of [
    (e) => (e.policy.minValidTrials = 0),
    (e) => (e.policy.errorRateMax = 2),
    (e) => (e.budgets = []),
    (e) => (e.budgets[0].memoryMiB = 8),
    (e) => (e.trials[0].variant = 'canary'),
    (e) => (e.trials[0].extra = 1),
  ]) {
    const bundle = structuredClone(experiment);
    mutate(bundle);
    assert.equal(validateExperiment(bundle), false, mutate.toString());
  }
});

// Response limits apply while reading, before parsing or retaining the entire body.

test('response reader cancels an oversized stream before consuming the rest', async () => {
  let reads = 0;
  let cancelled = false;
  const body = new ReadableStream(
    {
      pull(controller) {
        reads++;
        controller.enqueue(new TextEncoder().encode(' '.repeat(9)));
        if (reads === 10) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  await assert.rejects(readJson(new Response(body), 16), ContractError);
  assert.equal(cancelled, true);
  assert.equal(reads, 2);
  assert.equal(body.locked, false);
});

test('response reader counts UTF-8 bytes and preserves split multibyte text', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify('😀'));
  assert.ok(bytes.length > JSON.stringify('😀').length);
  await assert.rejects(readJson(new Response(bytes), bytes.length - 1), /size limit/);
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  assert.equal(await readJson(new Response(body), bytes.length), '😀');
});

test('response reader rejects non-JSON and empty bodies with contract errors', async () => {
  await assert.rejects(readJson(new Response('<html>Bad gateway</html>')), ContractError);
  await assert.rejects(readJson(new Response(null)), ContractError);
});

test('portable integers reject Rust overflow and unsafe JSON counts', () => {
  for (const [field, value] of [
    ['requests', 1e30],
    ['requests', 2 ** 53],
    ['exitCode', 2 ** 31],
    ['exitCode', -(2 ** 31) - 1],
  ]) {
    const bundle = structuredClone(experiment);
    bundle.trials[0][field] = value;
    assert.equal(validateExperiment(bundle), false, `${field}=${value}`);
  }
  const bundle = structuredClone(experiment);
  bundle.trials[0].requests = Number.MAX_SAFE_INTEGER;
  bundle.trials[0].exitCode = -(2 ** 31);
  assert.ok(validateExperiment(bundle), JSON.stringify(validateExperiment.errors));
});
