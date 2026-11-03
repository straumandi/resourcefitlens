// Real-engine fault injection (opt-in: `pnpm test:engine`). Requires a running local Docker
// engine, the two fixture images and the pinned k6 image (see docs/RUNNER.md). It interrupts
// real runs with SIGTERM, Ctrl+C and SIGKILL at different phases and proves, with before/after
// inventories, that only this run's resources are removed and unrelated ones survive. It does
// not restart the daemon: that would disrupt every other container on the host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
  validateExperiment,
  validatePlanPreview,
  validateReport,
  validateRunStatus,
} from '../packages/contracts/generated/validators.js';
import { serve } from './support/session.mjs';

const bin = path.resolve('target/debug/resourcefitlens');
const LABEL = 'dev.resourcefitlens.run';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (...args) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, `docker ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const lines = (text) => text.split('\n').filter(Boolean).sort();
const inventory = () => ({
  containers: lines(docker('ps', '-a', '--format', '{{.Names}}')),
  networks: lines(docker('network', 'ls', '--format', '{{.Name}}')),
});
const owned = () => ({
  containers: lines(docker('ps', '-a', '--filter', `label=${LABEL}`, '--format', '{{.Names}}')),
  networks: lines(docker('network', 'ls', '--filter', `label=${LABEL}`, '--format', '{{.Name}}')),
});
const evidence = [];

async function scenario(name, { signal, when, checkpointFailure = false }) {
  const dir = await mkdtemp(path.join(tmpdir(), `resourcefitlens-engine-${name}-`));
  const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
  Object.assign(plan, { repetitions: 1, warmupSeconds: 0, durationSeconds: 20 });
  plan.policy.minValidTrials = 1;
  const config = path.join(dir, 'plan.json');
  await writeFile(config, JSON.stringify(plan));
  const out = path.join(dir, 'experiment.json');
  const before = inventory();
  assert.deepEqual(owned(), { containers: [], networks: [] }, 'no leftovers from earlier runs');
  const child = spawn(bin, ['run', config, '--output', out, '--trust'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  let reached = false;
  for (let i = 0; i < 600 && !reached; i++) {
    const o = owned();
    reached =
      when === 'network'
        ? o.networks.length > 0
        : when === 'target'
          ? o.containers.some((n) => /-(baseline|candidate)$/.test(n))
          : o.containers.some((n) => n.endsWith('-measured'));
    if (!reached) await sleep(100);
  }
  assert.ok(reached, `${name}: phase ${when} reached. ${stderr}`);
  const during = owned();
  if (checkpointFailure) {
    await rm(path.join(dir, 'experiment.partial.json'));
    await mkdir(path.join(dir, 'experiment.partial.json'));
  }
  child.kill(signal);
  const code = await exited;
  const record = { scenario: name, signal, phase: when, ownedDuringRun: during, exitCode: code };
  if (signal === 'SIGKILL') {
    const left = owned();
    assert.ok(left.containers.length + left.networks.length > 0, 'a crash leaves owned resources');
    assert.ok(existsSync(path.join(dir, 'experiment.owned.json')));
    const partial = JSON.parse(await readFile(path.join(dir, 'experiment.partial.json'), 'utf8'));
    assert.ok(validateExperiment(partial));
    assert.equal(partial.completion, 'failed');
    const ledger = path.join(dir, 'experiment.owned.json');
    const first = spawnSync(bin, ['cleanup', '--ledger', ledger], {
      encoding: 'utf8',
      timeout: 120_000,
    });
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const again = spawnSync(bin, ['cleanup', '--ledger', ledger], {
      encoding: 'utf8',
      timeout: 120_000,
    });
    assert.equal(again.status, 0, 'cleanup is idempotent: ' + again.stderr);
    Object.assign(record, {
      ownedAfterCrash: left,
      cleanup: first.stdout.replaceAll(dir, '<tmp>').trim().split('\n'),
    });
  } else {
    assert.notEqual(code, 0);
    const experiment = JSON.parse(await readFile(out, 'utf8'));
    assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
    assert.equal(experiment.completion, 'cancelled');
    if (checkpointFailure) {
      assert.match(stderr, /cancellation checkpoint could not be saved/);
      assert.match(stderr, /Owned resources were cleaned up/);
      assert.match(stderr, /Recover with: resourcefitlens cleanup --ledger/);
      assert.ok(existsSync(path.join(dir, 'experiment.owned.json')));
      record.checkpointFailure = true;
    } else {
      assert.ok(!existsSync(path.join(dir, 'experiment.owned.json')), 'ledger removed: ' + stderr);
      assert.ok(!existsSync(path.join(dir, 'experiment.partial.json')));
    }
    if (when !== 'network')
      assert.match(experiment.trials.at(-1)?.error ?? '', /Cancelled during this trial/);
    record.lastTrial = experiment.trials.at(-1) ?? null;
  }
  assert.deepEqual(owned(), { containers: [], networks: [] }, `${name}: nothing owned remains`);
  const after = inventory();
  assert.deepEqual(after, before, `${name}: unrelated resources unchanged`);
  record.unrelatedUnchanged = true;
  record.unrelatedCount = {
    containers: before.containers.length,
    networks: before.networks.length,
  };
  evidence.push(record);
  await rm(dir, { recursive: true, force: true });
}

test('real engine: interrupted and crashed runs remove only their own resources', async () => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const fixture = `rfl-engine-unrelated-${suffix}`;
  docker('network', 'create', fixture);
  docker('create', '--name', fixture, '--network', fixture, 'resourcefitlens-fixture:baseline');
  try {
    await scenario('sigterm-measured', { signal: 'SIGTERM', when: 'measured' });
    await scenario('sigterm-checkpoint-failure', {
      signal: 'SIGTERM',
      when: 'measured',
      checkpointFailure: true,
    });
    await scenario('ctrl-c-readiness', { signal: 'SIGINT', when: 'target' });
    await scenario('sigkill-measured', { signal: 'SIGKILL', when: 'measured' });
    await scenario('sigkill-network', { signal: 'SIGKILL', when: 'network' });
    assert.ok(inventory().containers.includes(fixture), 'unrelated fixture container survived');
    assert.ok(inventory().networks.includes(fixture), 'unrelated fixture network survived');
  } finally {
    spawnSync('docker', ['rm', '-f', fixture]);
    spawnSync('docker', ['network', 'rm', fixture]);
    const info = JSON.parse(docker('info', '--format', '{{json .}}'));
    const report = {
      recordedAt: new Date().toISOString(),
      engine: {
        version: info.ServerVersion,
        os: info.OperatingSystem,
        arch: info.Architecture,
        cgroup: info.CgroupVersion,
      },
      note: 'Unrelated resources are compared by exact name; their names are not recorded here.',
      scenarios: evidence,
    };
    if (process.env.RESOURCEFITLENS_ENGINE_EVIDENCE)
      await writeFile(
        process.env.RESOURCEFITLENS_ENGINE_EVIDENCE,
        JSON.stringify(report, null, 2) + '\n',
      );
  }
});

test('real engine: a user k6 workload records measured-only counters; a broken script fails cleanly', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-engine-workload-'));
  try {
    await cp('fixtures/workloads', dir, { recursive: true });
    const config = path.join(dir, 'checkout.plan.json');
    const plan = JSON.parse(await readFile(config, 'utf8'));
    Object.assign(plan, {
      repetitions: 1,
      warmupSeconds: 1,
      durationSeconds: 4,
      requestsPerSecond: 5,
    });
    plan.policy.minValidTrials = 1;
    await writeFile(config, JSON.stringify(plan));
    const before = inventory();
    const out = path.join(dir, 'experiment.json');
    const run = spawnSync(bin, ['run', config, '--output', out, '--trust'], {
      encoding: 'utf8',
      timeout: 300_000,
    });
    assert.ok([0, 1].includes(run.status), run.stderr);
    const experiment = JSON.parse(await readFile(out, 'utf8'));
    assert.ok(validateExperiment(experiment), JSON.stringify(validateExperiment.errors));
    assert.equal(experiment.completion, 'complete');
    assert.equal(experiment.workloadIdentity.kind, 'script');
    assert.match(experiment.workloadIdentity.generator, /^sha256:[0-9a-f]{64}$/);
    for (const trial of experiment.trials) {
      // Two requests per iteration at 5 iterations/s for 4 s. setup() adds one request per
      // k6 run; it must not appear in the measured count. The arrival-rate executor
      // starts one iteration at t=0, so up to rate × duration + 1 iterations run.
      assert.ok(
        trial.requests >= 32 && trial.requests <= 42,
        `measured requests ${trial.requests}`,
      );
      assert.equal(trial.requests % 2, 0, 'setup traffic excluded');
      assert.equal(trial.errorRate, 0);
      assert.ok(trial.p95Ms > 0);
    }
    evidence.push({
      scenario: 'user-workload',
      workload: experiment.workloadIdentity,
      trials: experiment.trials.map((t) => ({
        variant: t.variant,
        requests: t.requests,
        p95Ms: t.p95Ms,
        errorRate: t.errorRate,
      })),
    });
    // An exception at script load is a failed trial with the k6 diagnostic, never a pass.
    await writeFile(
      path.join(dir, 'checkout.js'),
      (await readFile(path.join(dir, 'checkout.js'), 'utf8')) +
        '\nthrow new Error("broken workload");\n',
    );
    const broken = path.join(dir, 'broken.json');
    const failed = spawnSync(bin, ['run', config, '--output', broken, '--trust'], {
      encoding: 'utf8',
      timeout: 300_000,
    });
    assert.equal(failed.status, 2);
    const partial = JSON.parse(await readFile(broken, 'utf8'));
    assert.equal(partial.completion, 'failed');
    assert.match(partial.trials.at(-1).error, /broken workload/);
    assert.deepEqual(owned(), { containers: [], networks: [] });
    assert.deepEqual(inventory(), before);
    evidence.push({
      scenario: 'broken-workload',
      exitCode: failed.status,
      error: partial.trials.at(-1).error.slice(0, 300),
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
    const info = JSON.parse(docker('info', '--format', '{{json .}}'));
    if (process.env.RESOURCEFITLENS_ENGINE_EVIDENCE)
      await writeFile(
        process.env.RESOURCEFITLENS_ENGINE_EVIDENCE.replace('recovery-engine', 'workload-engine'),
        JSON.stringify(
          {
            recordedAt: new Date().toISOString(),
            engine: {
              version: info.ServerVersion,
              os: info.OperatingSystem,
              arch: info.Architecture,
            },
            scenarios: evidence.filter((e) => /workload/.test(e.scenario)),
          },
          null,
          2,
        ) + '\n',
      );
  }
});

test('real engine: a browser-started run cancelled while measuring removes only its own resources', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-engine-session-'));
  const outputs = path.join(dir, 'runs');
  await mkdir(outputs);
  const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
  Object.assign(plan, { repetitions: 1, warmupSeconds: 0, durationSeconds: 20 });
  plan.policy.minValidTrials = 1;
  const config = path.join(dir, 'plan.json');
  await writeFile(config, JSON.stringify(plan));
  const before = inventory();
  assert.deepEqual(owned(), { containers: [], networks: [] }, 'no leftovers from earlier runs');
  const s = await serve(
    ['session', '--plan', config, '--output-dir', outputs, '--allow-runs'],
    process.env,
  );
  try {
    const { summary } = await s.json('/plans/plan-1', {}, validatePlanPreview);
    const run = await s.json(
      '/runs',
      { body: { planId: 'plan-1', planDigest: summary.digest, consent: true } },
      validateRunStatus,
      202,
    );
    const measuring = await s.until(run.id, (r) => r.phase === 'measuring', 'measuring');
    assert.match(measuring.context.candidateImage, /^sha256:[0-9a-f]{64}$/);
    // The phase is reported just before the generator container is created.
    let during = owned();
    for (let i = 0; i < 100 && !during.containers.some((n) => n.endsWith('-measured')); i++) {
      await sleep(100);
      during = owned();
    }
    assert.ok(
      during.containers.some((n) => n.endsWith('-measured')),
      'generator running',
    );
    await s.api(`/runs/${run.id}/cancel`, { method: 'POST' });
    const done = await s.until(
      run.id,
      (r) => ['complete', 'failed', 'cancelled', 'cleanupFailed'].includes(r.phase),
      'cancelled',
    );
    assert.equal(done.phase, 'cancelled', JSON.stringify(done));
    assert.deepEqual(done.residual, []);
    const report = await s.json(`/runs/${run.id}/evidence`, {}, validateReport);
    assert.equal(report.experiment.completion, 'cancelled');
    const last = report.experiment.trials.at(-1);
    assert.match(last.error, /Cancelled during this trial/);
    assert.deepEqual(owned(), { containers: [], networks: [] }, 'nothing owned remains');
    assert.deepEqual(inventory(), before, 'unrelated resources unchanged');
    evidence.push({
      scenario: 'session-cancel-measured',
      phases: [...new Set(done.events.map((e) => e.phase))],
      ownedDuringRun: during.containers.length,
      lastTrial: { oomKilled: last.oomKilled, exitCode: last.exitCode, evidence: last.evidence },
    });
  } finally {
    await s.stop();
    await rm(dir, { recursive: true, force: true });
    const info = JSON.parse(docker('info', '--format', '{{json .}}'));
    if (process.env.RESOURCEFITLENS_ENGINE_EVIDENCE)
      await writeFile(
        process.env.RESOURCEFITLENS_ENGINE_EVIDENCE.replace('recovery-engine', 'session-engine'),
        JSON.stringify(
          {
            recordedAt: new Date().toISOString(),
            engine: {
              version: info.ServerVersion,
              os: info.OperatingSystem,
              arch: info.Architecture,
              cgroup: info.CgroupVersion,
            },
            scenarios: evidence.filter((e) => e.scenario.startsWith('session')),
          },
          null,
          2,
        ) + '\n',
      );
  }
});
