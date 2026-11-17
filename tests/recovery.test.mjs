// Cancellation, crash recovery and ownership-safe cleanup against the Docker protocol double.
// The double checks orchestration and ownership decisions; tests/engine.test.mjs repeats the
// fault cases on a real engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateExperiment } from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/resourcefitlens');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-recovery-'));
  await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
  await chmod(path.join(dir, 'docker'), 0o755);
  const state = path.join(dir, 'state.json');
  const env = {
    ...process.env,
    PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
    RESOURCEFITLENS_FAKE_STATE: state,
    RESOURCEFITLENS_FAKE_HOLD: 'measure',
  };
  const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
  Object.assign(plan, { repetitions: 1, warmupSeconds: 0, durationSeconds: 1 });
  plan.policy.minValidTrials = 1;
  const config = path.join(dir, 'plan.json');
  await writeFile(config, JSON.stringify(plan));
  const out = path.join(dir, 'experiment.json');
  const files = {
    out,
    ledger: path.join(dir, 'experiment.owned.json'),
    partial: path.join(dir, 'experiment.partial.json'),
  };
  const docker = async () => JSON.parse(await readFile(state, 'utf8'));
  const save = async (value) => {
    const temporary = state + '.test.tmp';
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, state);
  };
  // Starts a run and resolves once its first measured phase is in progress.
  const start = async () => {
    const child = spawn(bin, ['run', config, '--output', out, '--trust'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    const exited = new Promise((resolve) =>
      child.once('exit', (code, signal) => resolve({ code, signal })),
    );
    for (let i = 0; i < 300 && !existsSync(state + '.holding'); i++) await sleep(50);
    assert.ok(existsSync(state + '.holding'), 'measured phase started: ' + stderr);
    const held = JSON.parse(await readFile(state + '.holding', 'utf8'));
    return { child, exited, generatorPid: held.pid, stderr: () => stderr };
  };
  const cleanup = (ledger = files.ledger) =>
    spawnSync(bin, ['cleanup', '--ledger', ledger], { env, encoding: 'utf8', timeout: 30000 });
  return {
    dir,
    env,
    files,
    docker,
    save,
    start,
    cleanup,
    close: () => rm(dir, { recursive: true, force: true }),
  };
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`${signal} during measurement records the in-flight target, cleans up and saves cancelled evidence`, async () => {
    const t = await setup();
    try {
      const run = await t.start();
      run.child.kill(signal);
      const { code } = await run.exited;
      assert.notEqual(code, 0);
      assert.match(
        run.stderr(),
        new RegExp(`Cancelled by ${signal === 'SIGTERM' ? 'SIGTERM' : 'Ctrl\\+C'}`),
      );
      const experiment = JSON.parse(await readFile(t.files.out, 'utf8'));
      assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
      assert.equal(experiment.completion, 'cancelled');
      const last = experiment.trials.at(-1);
      assert.match(last.error, /Cancelled during this trial/);
      assert.equal(last.oomKilled, false, 'final target state captured before removal');
      assert.equal(last.exitCode, 0);
      assert.match(last.evidence, /inspected before cleanup/);
      const docker = await t.docker();
      assert.deepEqual(docker.containers, {});
      assert.deepEqual(docker.networks, {});
      assert.ok(!existsSync(t.files.ledger), 'ledger removed after complete cleanup');
      assert.ok(!existsSync(t.files.partial), 'checkpoint removed once the output is saved');
      assert.ok(!docker.calls.some((c) => c.includes('prune')));
    } finally {
      await t.close();
    }
  });
}

test('a cancellation checkpoint failure still cleans up and durably saves final evidence', async () => {
  const t = await setup();
  try {
    const run = await t.start();
    await rm(t.files.partial);
    await mkdir(t.files.partial);
    run.child.kill('SIGTERM');
    assert.equal((await run.exited).code, 2);
    assert.match(run.stderr(), /cancellation checkpoint could not be saved/);
    assert.match(run.stderr(), /Owned resources were cleaned up/);
    assert.match(run.stderr(), /Recover with: resourcefitlens cleanup --ledger/);
    const experiment = JSON.parse(await readFile(t.files.out, 'utf8'));
    assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
    assert.equal(experiment.completion, 'cancelled');
    assert.equal(experiment.trials.at(-1).oomKilled, false);
    const docker = await t.docker();
    assert.deepEqual(docker.containers, {});
    assert.deepEqual(docker.networks, {});
    assert.ok(existsSync(t.files.ledger), 'ledger kept with checkpoint write diagnostic');
  } finally {
    await t.close();
  }
});

test('a killed runner leaves a ledger and checkpoint; cleanup is conservative, exact and idempotent', async () => {
  const t = await setup();
  try {
    const run = await t.start();
    run.child.kill('SIGKILL');
    await run.exited;
    assert.ok(existsSync(t.files.ledger));
    const partial = JSON.parse(await readFile(t.files.partial, 'utf8'));
    assert.ok(validateExperiment(partial), JSON.stringify(validateExperiment.errors));
    assert.equal(partial.completion, 'failed', 'a crash checkpoint is never a pass');
    const ledger = JSON.parse(await readFile(t.files.ledger, 'utf8'));
    assert.equal(ledger.checkpoint, 'experiment.partial.json');
    const docker = await t.docker();
    const owned = Object.keys(docker.containers);
    assert.ok(
      owned.length >= 2 && owned.every((n) => n.startsWith(`resourcefitlens-${ledger.runId}-`)),
    );
    // Unrelated fixtures, a labelled container created right before the crash but not yet in
    // the ledger, and an ambiguous container that carries the label under a foreign name.
    const label = (id) => ({ Config: { Labels: { 'dev.resourcefitlens.run': id } }, State: {} });
    docker.containers['unrelated-db'] = label(undefined);
    docker.containers['other-run'] = label('00000000-0000-4000-8000-000000000000');
    docker.containers[`resourcefitlens-${ledger.runId}-late`] = label(ledger.runId);
    docker.containers['looks-owned'] = label(ledger.runId);
    docker.networks['unrelated-net'] = 'someone-else';
    await t.save(docker);
    assert.doesNotThrow(
      () => process.kill(run.generatorPid, 0),
      'the held process is alive before cleanup',
    );
    const first = t.cleanup();
    assert.equal(first.status, 2, first.stderr + first.stdout);
    assert.match(first.stdout, /removed\s+container resourcefitlens-.*-late/);
    assert.match(
      first.stdout,
      /REMAINS\s+container looks-owned \(carries this run's label but not its name prefix; not removed\)/,
    );
    assert.match(
      first.stdout,
      /Partial evidence from the interrupted run: .*experiment\.partial\.json/,
    );
    let after = await t.docker();
    assert.deepEqual(Object.keys(after.containers).sort(), [
      'looks-owned',
      'other-run',
      'unrelated-db',
    ]);
    assert.deepEqual(Object.keys(after.networks), ['unrelated-net']);
    // Resolve the ambiguous resource by hand; cleanup then completes and can be repeated.
    delete after.containers['looks-owned'];
    await t.save(after);
    const second = t.cleanup();
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, /absent\s+container/);
    assert.match(second.stdout, /No owned resources remain/);
    assert.equal(t.cleanup().status, 0, 'idempotent');
    const generatorExists = () => {
      try {
        process.kill(run.generatorPid, 0);
        return true;
      } catch (error) {
        if (error.code === 'ESRCH') return false;
        throw error;
      }
    };
    for (let i = 0; i < 100 && generatorExists(); i++) await sleep(25);
    assert.equal(generatorExists(), false, 'cleanup stops the detached fake measured process');
    after = await t.docker();
    assert.deepEqual(Object.keys(after.containers).sort(), ['other-run', 'unrelated-db']);
    assert.ok(!after.calls.some((c) => c.includes('prune')));
    assert.ok(existsSync(t.files.ledger), 'cleanup retains the ledger for review');
    // The checkpoint is usable, inconclusive evidence.
    const compare = spawnSync(bin, ['compare', t.files.partial, '--json'], { encoding: 'utf8' });
    assert.equal(compare.status, 2);
    assert.equal(JSON.parse(compare.stdout).verdict.outcome, 'inconclusive');
  } finally {
    await t.close();
  }
});

test('tampered, mismatched or missing ledgers never widen cleanup', async () => {
  const t = await setup();
  try {
    const run = await t.start();
    run.child.kill('SIGKILL');
    await run.exited;
    const ledger = JSON.parse(await readFile(t.files.ledger, 'utf8'));
    const before = await t.docker();
    before.containers['unrelated-db'] = { Config: { Labels: {} }, State: {} };
    await t.save(before);
    const tampered = path.join(t.dir, 'tampered.owned.json');
    await writeFile(
      tampered,
      JSON.stringify({ ...ledger, containers: [...ledger.containers, 'unrelated-db'] }),
    );
    const refused = t.cleanup(tampered);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /outside this run/);
    // A ledger container whose label does not match stays in place and is reported.
    const relabelled = await t.docker();
    const target = ledger.containers.find((n) => !n.includes('-ready-') && !n.endsWith('-version'));
    relabelled.containers[target].Config.Labels['dev.resourcefitlens.run'] = 'someone-else';
    await t.save(relabelled);
    const mismatch = t.cleanup();
    assert.equal(mismatch.status, 2);
    assert.match(
      mismatch.stdout,
      new RegExp(`REMAINS\\s+container ${target} \\(ownership label does not match`),
    );
    assert.ok((await t.docker()).containers['unrelated-db']);
    const missing = t.cleanup(path.join(t.dir, 'missing.owned.json'));
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /could not be read/);
    const garbage = path.join(t.dir, 'garbage.owned.json');
    await writeFile(garbage, '{"runId":"x"}');
    assert.match(t.cleanup(garbage).stderr, /not valid/);
  } finally {
    await t.close();
  }
});

test('an output write failure keeps the checkpoint and ledger instead of erasing evidence', async () => {
  const t = await setup();
  try {
    const run = await t.start();
    await writeFile(t.files.out, 'planted');
    run.child.kill('SIGTERM');
    const { code } = await run.exited;
    assert.equal(code, 2);
    assert.match(run.stderr(), /evidence remains in .*experiment\.partial\.json/);
    const partial = JSON.parse(await readFile(t.files.partial, 'utf8'));
    assert.ok(validateExperiment(partial));
    assert.match(partial.trials.at(-1).error, /Cancelled during this trial/);
    assert.ok(existsSync(t.files.ledger));
    assert.equal(await readFile(t.files.out, 'utf8'), 'planted');
  } finally {
    await t.close();
  }
});

test('the Docker double never outlives its test, even blocked on an open pipe', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-double-'));
  const child = spawn(
    process.execPath,
    ['tests/fake-docker.mjs', 'run', '--name', 'x-measured', 'img'],
    {
      env: { ...process.env, RESOURCEFITLENS_FAKE_STATE: path.join(dir, 'state.json') },
      stdio: ['pipe', 'ignore', 'ignore'],
    },
  );
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  // stdin stays open, as when a killed runner's pipe is inherited elsewhere.
  await sleep(500);
  assert.equal(child.exitCode, null, 'still waiting for input');
  await rm(dir, { recursive: true, force: true });
  const code = await Promise.race([exited, sleep(5000).then(() => 'still running')]);
  if (code === 'still running') child.kill('SIGKILL');
  assert.equal(code, 0, 'exits once the test removed its state directory');
});
