import { ContractError, readJson } from '../packages/contracts/response.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import Ajv2020 from 'ajv/dist/2020.js';
import { validateExperiment, validateReport } from '../packages/contracts/generated/validators.js';

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const bin = path.resolve('target/debug/resourcefitlens');
const demo = read('packages/contracts/demo.json');
const experiment = read('fixtures/illustrative.json');

test('bundled example and illustrative evidence satisfy the generated contract', () => {
  assert.ok(validateReport(demo), JSON.stringify(validateReport.errors));
  assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
});

test('the plan schema and the plan command agree on which files are valid', () => {
  const emitted = spawnSync(bin, ['schema', '--contract', 'plan'], { encoding: 'utf8' });
  assert.equal(emitted.status, 0, emitted.stderr);
  assert.deepEqual(
    read('packages/contracts/plan.schema.json'),
    JSON.parse(emitted.stdout),
    'Stale: run `target/debug/resourcefitlens schema --contract plan > packages/contracts/plan.schema.json`, then `pnpm format`',
  );
  const ajv = new Ajv2020({ strict: false, unicode: false, validateFormats: false });
  const accepts = ajv.compile(JSON.parse(emitted.stdout));
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'resourcefitlens-plan-'));
  const file = path.join(dir, 'plan.json');
  const plan = read('fixtures/resourcefitlens.plan.json');
  const { requestPath: _, ...scripted } = plan;
  fs.writeFileSync(
    path.join(dir, 'load.js'),
    fs.readFileSync('fixtures/workloads/checkout.js', 'utf8'),
  );
  const budget = plan.budgets[0];
  const cases = [
    ['fixture', plan, true],
    ['largest values', { ...plan, repetitions: 10, durationSeconds: 120, warmupSeconds: 30 }, true],
    ['script workload', { ...scripted, workload: { script: 'load.js' } }, true],
    ['both workloads', { ...plan, workload: { script: 'load.js' } }, false],
    ['no workload', scripted, false],
    ['other version', { ...plan, schemaVersion: 2 }, false],
    ['unknown field', { ...plan, memory: 1 }, false],
    ['empty name', { ...plan, name: '' }, false],
    ['option as image', { ...plan, baseline: '--privileged' }, false],
    ['image with a space', { ...plan, candidate: 'app latest' }, false],
    ['port 0', { ...plan, port: 0 }, false],
    ['absolute URL', { ...plan, healthPath: 'http://example.invalid/' }, false],
    ['protocol-relative path', { ...plan, requestPath: '//example.invalid' }, false],
    ['no budgets', { ...plan, budgets: [] }, false],
    ['tiny budget', { ...plan, budgets: [{ ...budget, memoryMiB: 8 }] }, false],
    ['too many repetitions', { ...plan, repetitions: 11 }, false],
    ['too long', { ...plan, durationSeconds: 121 }, false],
    ['too fast', { ...plan, requestsPerSecond: 201 }, false],
  ];
  try {
    for (const [label, value, valid] of cases) {
      fs.writeFileSync(file, JSON.stringify(value));
      const result = spawnSync(bin, ['plan', file], { encoding: 'utf8', timeout: 30_000 });
      assert.equal(result.status, valid ? 0 : 2, `${label}: ${result.stderr}`);
      assert.equal(accepts(value), valid, `${label}: ${JSON.stringify(accepts.errors)}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('input errors name the file and a saved report is confirmed', () => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'resourcefitlens-files-'));
  const run = (...args) => spawnSync(bin, args, { encoding: 'utf8', timeout: 30_000 });
  try {
    const missing = run('compare', path.join(dir, 'missing.json'));
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /missing\.json could not be opened: No such file/);
    const text = run('plan', 'README.md');
    assert.equal(text.status, 2);
    assert.match(text.stderr, /README\.md is not JSON/);
    const target = path.join(dir, 'saved.json');
    const saved = run('compare', 'fixtures/illustrative.json', '--json', '--output', target);
    assert.equal(saved.status, 1, saved.stderr);
    assert.match(saved.stderr, /Report saved to .*saved\.json/);
    assert.deepEqual(JSON.parse(saved.stdout), read(target));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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

test('workload identity bounds agree across imported CLI evidence and the browser contract', () => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'resourcefitlens-identity-'));
  const file = path.join(dir, 'experiment.json');
  const bundle = {
    ...structuredClone(experiment),
    workloadIdentity: {
      kind: 'script',
      name: '😀'.repeat(512),
      sha256: 'a'.repeat(64),
      bytes: 65536,
      generator: 'g'.repeat(256),
      k6Version: 'v'.repeat(32),
      iterationsPerSecond: 200,
      measuredSeconds: 120,
      warmupSeconds: 30,
      phases: '😀'.repeat(512),
    },
  };
  const compare = (value) => {
    fs.writeFileSync(file, JSON.stringify(value));
    return spawnSync(bin, ['compare', file, '--json'], { encoding: 'utf8', timeout: 30_000 });
  };
  try {
    assert.ok(validateExperiment(bundle), JSON.stringify(validateExperiment.errors));
    const good = compare(bundle);
    assert.equal(good.status, 1, good.stderr);
    assert.ok(validateReport(JSON.parse(good.stdout)), JSON.stringify(validateReport.errors));
    for (const [field, value] of [
      ['name', '😀'.repeat(513)],
      ['generator', 'g'.repeat(257)],
      ['k6Version', 'v'.repeat(33)],
      ['phases', '😀'.repeat(513)],
      ['sha256', 'a'.repeat(63)],
      ['sha256', 'a'.repeat(65)],
      ['bytes', 65537],
      ['iterationsPerSecond', 0],
      ['iterationsPerSecond', 201],
      ['measuredSeconds', 0],
      ['measuredSeconds', 121],
      ['warmupSeconds', 31],
    ]) {
      const bad = structuredClone(bundle);
      bad.workloadIdentity[field] = value;
      assert.equal(validateExperiment(bad), false, field);
      const refused = compare(bad);
      assert.equal(refused.status, 2, `${field}: ${refused.stderr}`);
      assert.equal(refused.stdout, '', field);
      assert.match(refused.stderr, new RegExp(`workloadIdentity\\.${field}`));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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

// `sh` closes the output before the program writes, or allows files of 0 bytes, like a full disk.
const closed = '{ sleep 0.2; "$@"; echo "exit $?" >&2; } | true';
const full = 'trap "" XFSZ; ulimit -f 0; "$@" > "$OUT"; echo "exit $?" >&2';
test('output that nobody reads keeps the exit code; output that cannot be written is a failure', (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'resourcefitlens-output-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const shell = (script, args) =>
    spawnSync('sh', ['-c', script, 'sh', bin, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, OUT: path.join(dir, 'out') },
    }).stderr;
  const args = ['compare', 'fixtures/illustrative.json'];
  for (const extra of [[], ['--json']]) {
    const quiet = shell(closed, [...args, ...extra]);
    assert.match(quiet, /exit 1\n$/);
    assert.doesNotMatch(quiet, /panicked|incomplete/);
    const failed = shell(full, [...args, ...extra]);
    assert.match(failed, /The output is incomplete: [^]*\nexit 2\n$/);
    assert.doesNotMatch(failed, /panicked/);
  }
});
