// `run --progress json` against the Docker protocol double: the order of the lines, their
// published schema, and the unchanged output without the option.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmod, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import Ajv2020 from 'ajv/dist/2020.js';

const bin = path.resolve('target/debug/resourcefitlens');
const schema = spawnSync(bin, ['schema', '--contract', 'progress'], { encoding: 'utf8' });
const validate = new Ajv2020({ strict: false }).compile(JSON.parse(schema.stdout));

async function fixture(extra = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-progress-'));
  await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
  await chmod(path.join(dir, 'docker'), 0o755);
  const state = path.join(dir, 'state.json');
  const env = {
    ...process.env,
    PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
    RESOURCEFITLENS_FAKE_STATE: state,
    ...extra,
  };
  const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
  Object.assign(plan, { repetitions: 1, warmupSeconds: 1, durationSeconds: 1 });
  plan.budgets = plan.budgets.slice(0, 1);
  plan.policy.minValidTrials = 1;
  const config = path.join(dir, 'plan.json');
  await writeFile(config, JSON.stringify(plan));
  const out = path.join(dir, 'experiment.json');
  const args = ['run', config, '--output', out, '--trust'];
  return {
    dir,
    env,
    state,
    out,
    args,
    run: (...more) =>
      spawnSync(bin, [...args, ...more], { env, encoding: 'utf8', timeout: 60_000 }),
    close: () => rm(dir, { recursive: true, force: true }),
  };
}
/** Every line of stderr, checked against the schema the program publishes. */
function lines(stderr) {
  assert.ok(stderr.endsWith('\n'), 'the last line is complete');
  const all = stderr.trimEnd().split('\n').map(JSON.parse);
  for (const line of all)
    assert.ok(validate(line), `${JSON.stringify(line)}: ${JSON.stringify(validate.errors)}`);
  const times = all.map((l) => l.elapsedMs);
  assert.deepEqual(
    times,
    times.toSorted((a, b) => a - b),
  );
  return all;
}
/** The lines in short form: `step 1 measuring`, `trialFinished 1 pass`. */
const short = (all) =>
  all.map((l) =>
    [l.event, l.trial, l.step ?? l.outcome ?? l.variant ?? l.completion]
      .filter((v) => v !== undefined)
      .join(' '),
  );
const steps = (trial, variant) => [
  `trialStarted ${trial} ${variant}`,
  ...['preparing', 'readiness', 'warmup', 'measuring', 'collecting'].map(
    (step) => `step ${trial} ${step}`,
  ),
];

test('a finished run reports every trial and step in order, and stdout stays the summary', async () => {
  const t = await fixture();
  try {
    const result = t.run('--progress', 'json');
    const all = lines(result.stderr);
    assert.deepEqual(short(all), [
      'started',
      'step preparing',
      ...steps(1, 'baseline'),
      'trialFinished 1 pass',
      ...steps(2, 'candidate'),
      'trialFinished 2 pass',
      'step cleanup',
      'cleanupFinished',
      'finished complete',
    ]);
    assert.equal(all[0].schemaVersion, 1);
    assert.equal(all[0].totalTrials, 2);
    const trial = all.find((l) => l.event === 'trialStarted');
    assert.deepEqual([trial.totalTrials, trial.repetition], [2, 1]);
    assert.ok(trial.budget.id && trial.budget.memoryMiB && trial.budget.cpu);
    assert.deepEqual(
      [all.at(-2).complete, all.at(-2).residual, all.at(-1).exitCode, all.at(-1).error],
      [true, [], 0, undefined],
    );
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Verdict: pass/);
    assert.ok(!result.stdout.includes('"event"'));
  } finally {
    await t.close();
  }
});

test('without the option, stderr has the same lines for people as before', async () => {
  const t = await fixture();
  try {
    const result = t.run();
    assert.equal(result.status, 0);
    const [context, ...trials] = result.stderr.trimEnd().split('\n');
    assert.match(context, /^ {2}Docker context: fake-local · unix:\/\/\/fake\/docker\.sock · /);
    assert.equal(trials.length, 2);
    assert.match(trials[0], /^ {2}\d+ MiB \/ [\d.]+ CPU · baseline · repetition 1$/);
    assert.match(trials[1], /^ {2}\d+ MiB \/ [\d.]+ CPU · candidate · repetition 1$/);
  } finally {
    await t.close();
  }
});

test('a failed run ends with the failed trial, cleanup and a redacted reason', async () => {
  const home = '/Users/someone-private';
  const t = await fixture({
    HOME: home,
    DEPLOY_TOKEN: 'super-secret-value',
    RESOURCEFITLENS_FAKE_FAIL: 'measure',
    RESOURCEFITLENS_FAKE_STDERR: `no access to ${home}/x with super-secret-value`,
  });
  try {
    const result = t.run('--progress', 'json');
    const all = lines(result.stderr);
    assert.deepEqual(short(all), [
      'started',
      'step preparing',
      ...steps(1, 'baseline'),
      'trialFinished 1 invalid',
      'step cleanup',
      'cleanupFinished',
      'finished failed',
    ]);
    assert.equal(result.status, 2);
    assert.equal(all.at(-1).exitCode, 2);
    assert.match(all.at(-1).error, /Trial failed; partial evidence preserved/);
    assert.ok(!result.stderr.includes(home) && !result.stderr.includes('super-secret-value'));
  } finally {
    await t.close();
  }
});

test('a cancelled run finishes its trial, then cleans up, and names the signal', async () => {
  const t = await fixture({ RESOURCEFITLENS_FAKE_HOLD: 'measure' });
  try {
    const child = spawn(bin, [...t.args, '--progress', 'json'], {
      env: t.env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    const closed = new Promise((resolve) => child.once('close', resolve));
    for (let i = 0; i < 600 && !existsSync(t.state + '.holding'); i++)
      await new Promise((r) => setTimeout(r, 50));
    // While it runs, the last line says which step is active.
    assert.equal(short(lines(stderr)).at(-1), 'step 1 measuring');
    child.kill('SIGTERM');
    assert.equal(await closed, 2);
    const all = lines(stderr);
    assert.deepEqual(short(all), [
      'started',
      'step preparing',
      ...steps(1, 'baseline').slice(0, -1),
      'trialFinished 1 invalid',
      'step cleanup',
      'cleanupFinished',
      'finished cancelled',
    ]);
    assert.match(all.at(-1).error, /^Cancelled by SIGTERM/);
  } finally {
    await t.close();
  }
});

test('a run that never starts still ends with one readable line', async () => {
  const t = await fixture({ HOME: '/Users/someone-private' });
  try {
    const untrusted = spawnSync(
      bin,
      t.args.filter((a) => a !== '--trust').concat('--progress', 'json'),
      { env: t.env, encoding: 'utf8' },
    );
    const [line, ...rest] = lines(untrusted.stderr);
    assert.deepEqual([rest.length, untrusted.status, untrusted.stdout], [0, 2, '']);
    assert.deepEqual([line.event, line.exitCode, line.completion], ['finished', 2, undefined]);
    assert.match(line.error, /use --trust/);
    assert.ok(!existsSync(t.state), 'Docker was not called');

    t.args[1] = '/Users/someone-private/missing.json';
    const missing = t.run('--progress', 'json');
    assert.match(lines(missing.stderr)[0].error, /missing\.json could not be opened/);
    assert.ok(!missing.stderr.includes('someone-private'));
  } finally {
    await t.close();
  }
});

for (const format of ['text', 'json'])
  test(`a reader that closes the pipe does not stop the run or its cleanup (${format})`, async () => {
    const t = await fixture();
    try {
      const child = spawn(bin, [...t.args, '--progress', format], {
        env: t.env,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      child.stderr.once('data', () => child.stderr.destroy());
      assert.equal(await new Promise((resolve) => child.once('exit', resolve)), 0);
      assert.equal(JSON.parse(await readFile(t.out, 'utf8')).completion, 'complete');
      const docker = JSON.parse(await readFile(t.state, 'utf8'));
      assert.deepEqual([docker.containers, docker.networks], [{}, {}]);
    } finally {
      await t.close();
    }
  });
