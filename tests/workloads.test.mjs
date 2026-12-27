// The user-supplied k6 workload contract through the real CLI, with the Docker protocol double.
// tests/engine.test.mjs runs the example workload on a real engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, copyFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateExperiment } from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/resourcefitlens');
const example = await readFile('fixtures/workloads/checkout.js', 'utf8');

test('plan accepts the JSON POST example', () => {
  const result = spawnSync(bin, ['plan', 'fixtures/workloads/create-order.plan.json'], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const preview = JSON.parse(result.stdout);
  assert.equal(preview.work.workload.script, 'create-order.js');
  assert.deepEqual(preview.work.workload.imports, ['k6', 'k6/http']);
});

async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-workload-'));
  await cp('fixtures/workloads', dir, { recursive: true });
  const plan = JSON.parse(await readFile(path.join(dir, 'checkout.plan.json'), 'utf8'));
  Object.assign(plan, { repetitions: 1, warmupSeconds: 1, durationSeconds: 1 });
  plan.policy.minValidTrials = 1;
  const config = path.join(dir, 'checkout.plan.json');
  await writeFile(config, JSON.stringify(plan));
  await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
  await chmod(path.join(dir, 'docker'), 0o755);
  const state = path.join(dir, 'state.json');
  const env = {
    ...process.env,
    PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
    RESOURCEFITLENS_FAKE_STATE: state,
  };
  const cli = (...args) => spawnSync(bin, args, { env, encoding: 'utf8', timeout: 120_000 });
  return { dir, plan, config, state, cli, close: () => rm(dir, { recursive: true, force: true }) };
}

test('plan previews the script identity, bounded work and risks without touching Docker', async () => {
  const t = await setup();
  try {
    const r = t.cli('plan', t.config);
    assert.equal(r.status, 0, r.stderr);
    const preview = JSON.parse(r.stdout);
    const { createHash } = await import('node:crypto');
    assert.equal(preview.work.workload.script, 'checkout.js');
    assert.equal(preview.work.workload.sha256, createHash('sha256').update(example).digest('hex'));
    assert.deepEqual(preview.work.workload.imports, ['k6', 'k6/http']);
    assert.equal(preview.work.workload.setup, true);
    assert.equal(preview.work.scheduledIterations, 2 * (1 + 1) * 5);
    assert.ok(preview.work.risks.some((risk) => /not a security sandbox/.test(risk)));
    assert.ok(
      preview.work.risks.some((risk) => /Outbound network access is not restricted/.test(risk)),
    );
    assert.ok(!existsSync(t.state), 'plan ran no Docker command');
  } finally {
    await t.close();
  }
});

test('unsupported scripts and plans fail before any Docker operation, naming the rule', async () => {
  const t = await setup();
  try {
    for (const [source, rule] of [
      [
        example.replace("'k6'", "'https://jslib.k6.io/k6-utils/1.4.0/index.js'"),
        /k6 built-ins only/,
      ],
      [example.replace("'k6'", "'./helpers.js'"), /k6 built-ins only/],
      [example + '\nexport const options = { vus: 500 };', /exports `options`/],
      [example + '\nexport function handleSummary() { return {}; }', /exports `handleSummary`/],
      [
        example.replaceAll('${__ENV.TARGET}', 'https://prod.example.com'),
        /hardcoded https:\/\/ URL/,
      ],
      [example + "\nconst users = open('./users.csv');", /open\(\)/],
      [example.replace('export default function', 'function iteration'), /export default function/],
    ]) {
      await writeFile(path.join(t.dir, 'checkout.js'), source);
      for (const command of [
        ['plan', t.config],
        ['run', t.config, '--output', path.join(t.dir, 'x.json'), '--trust'],
      ]) {
        const r = t.cli(...command);
        assert.equal(r.status, 2, command[0] + ': ' + r.stdout);
        assert.match(r.stderr, rule);
      }
    }
    assert.ok(!existsSync(t.state), 'no Docker command for any refused script');
    await writeFile(path.join(t.dir, 'checkout.js'), example);
    for (const [change, rule] of [
      [{ workload: { script: '../outside.js' } }, /inside the plan's folder/],
      [{ workload: { script: 'missing.js' } }, /was not found/],
      [{ workload: { script: 'checkout.js', inline: 'x' } }, /unknown field/],
      [{ requestPath: '/work' }, /exactly one of requestPath/],
    ]) {
      await writeFile(t.config, JSON.stringify(Object.assign({}, t.plan, change)));
      const r = t.cli('plan', t.config);
      assert.equal(r.status, 2);
      assert.match(r.stderr, rule);
    }
    await writeFile(path.join(t.dir, 'big.js'), example + '//'.repeat(40000));
    await writeFile(t.config, JSON.stringify({ ...t.plan, workload: { script: 'big.js' } }));
    assert.match(t.cli('plan', t.config).stderr, /exceeds 64 KiB/);
  } finally {
    await t.close();
  }
});

test('a script run injects the target, keeps runner-owned options and records its identity', async () => {
  const t = await setup();
  try {
    const out = path.join(t.dir, 'experiment.json');
    const r = t.cli('run', t.config, '--output', out, '--trust');
    assert.ok([0, 1].includes(r.status), r.stderr);
    const experiment = JSON.parse(await readFile(out, 'utf8'));
    assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
    const id = experiment.workloadIdentity;
    assert.equal(id.kind, 'script');
    assert.equal(id.name, 'checkout.js');
    assert.equal(id.bytes, Buffer.byteLength(example));
    assert.equal(id.generator, 'sha256:' + 'c'.repeat(64));
    assert.equal(id.k6Version, '1.0.0');
    assert.equal(id.iterationsPerSecond, 5);
    assert.match(id.phases, /setup\(\)\/teardown\(\) traffic and warmup are excluded/);
    assert.match(experiment.workload, /^k6 script checkout\.js \(sha256 [0-9a-f]{12}…/);
    // Measured counters come from scenario-tagged submetrics, not totals with setup traffic.
    for (const trial of experiment.trials) {
      assert.equal(trial.requests, 100);
      assert.equal(trial.p95Ms, 42);
    }
    const calls = JSON.parse(await readFile(t.state, 'utf8')).calls.filter(
      (c) => c[0] === 'run' && c.at(-1) === '-',
    );
    assert.ok(calls.length >= 3);
    for (const call of calls) {
      assert.ok(call.includes('TARGET=http://target:3000'));
      assert.ok(call.includes('--read-only') && call.includes('--cap-drop=ALL'));
      assert.ok(
        !call.some((a) => a.startsWith('-v') || a.startsWith('--mount') || a === '--privileged'),
      );
    }
    const sent = await readFile(t.state + '.script', 'utf8');
    assert.ok(sent.startsWith(example), 'the reviewed script is sent unchanged');
    assert.match(sent, /export const options = .*"http_reqs\{scenario:measured\}"/);
    assert.match(sent, /"rate":5/);
    // The built-in workload stays available and identified as such.
    const builtin = path.join(t.dir, 'builtin.plan.json');
    const plain = { ...t.plan, requestPath: '/work' };
    delete plain.workload;
    await writeFile(builtin, JSON.stringify(plain));
    const b = t.cli('run', builtin, '--output', path.join(t.dir, 'builtin.json'), '--trust');
    assert.ok([0, 1].includes(b.status), b.stderr);
    const bi = JSON.parse(
      await readFile(path.join(t.dir, 'builtin.json'), 'utf8'),
    ).workloadIdentity;
    assert.deepEqual([bi.kind, bi.name, bi.sha256], ['builtin', 'GET /work', null]);
  } finally {
    await t.close();
  }
});
