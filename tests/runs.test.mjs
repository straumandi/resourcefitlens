// Browser-started experiments (#12) against the Docker protocol double: capability, consent and
// digest binding, request bounds, progress, cancellation, cleanup failure and shutdown. The
// double checks orchestration; tests/engine.test.mjs repeats cancellation on a real engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { serve } from './support/session.mjs';
import {
  validateApiError,
  validateExperiment,
  validatePlanPreview,
  validateReport,
  validateRunList,
  validateRunStatus,
  validateSessionInfo,
} from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/resourcefitlens');
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors) + ' ' + JSON.stringify(body));
  return body;
};

async function fixture({ hold = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-runs-'));
  await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
  await chmod(path.join(dir, 'docker'), 0o755);
  const state = path.join(dir, 'state.json');
  const env = {
    ...process.env,
    PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
    RESOURCEFITLENS_FAKE_STATE: state,
    ...(hold ? { RESOURCEFITLENS_FAKE_HOLD: 'measure' } : {}),
  };
  const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
  Object.assign(plan, { repetitions: 1, warmupSeconds: 0, durationSeconds: 1 });
  plan.policy.minValidTrials = 1;
  const config = path.join(dir, 'plan.json');
  await writeFile(config, JSON.stringify(plan));
  const outputs = path.join(dir, 'runs');
  await mkdir(outputs);
  const docker = async () => (existsSync(state) ? JSON.parse(await readFile(state, 'utf8')) : null);
  const save = async (value) => {
    await writeFile(state + '.test.tmp', JSON.stringify(value));
    await rename(state + '.test.tmp', state);
  };
  return {
    dir,
    env,
    config,
    outputs,
    state,
    docker,
    save,
    close: () => rm(dir, { recursive: true, force: true }),
  };
}

const terminal = (run) => ['complete', 'failed', 'cancelled', 'cleanupFailed'].includes(run.phase);

test('analysis sessions preview plans but never start Docker', async () => {
  const t = await fixture();
  const s = await serve(['session', '--plan', t.config, '--output-dir', t.outputs], t.env);
  try {
    const info = await s.json('/session', {}, validateSessionInfo);
    assert.equal(info.capability, 'analysis');
    assert.match(info.capabilityReason, /--allow-runs/);
    assert.equal(info.plans.length, 1);
    const preview = await s.json('/plans/plan-1', {}, validatePlanPreview);
    assert.deepEqual(preview.summary, info.plans[0]);
    assert.equal(preview.summary.totalTrials, 2);
    assert.equal(preview.workload.name, 'GET /work');
    const start = { planId: 'plan-1', planDigest: preview.summary.digest, consent: true };
    await s.refused('/runs', { body: start }, 403, /analysis-only/);
    assert.deepEqual((await s.json('/runs', {}, validateRunList)).runs, []);
    assert.equal(await t.docker(), null, 'no Docker call was made');
  } finally {
    await s.stop();
    await t.close();
  }

  const demo = await serve(['demo'], process.env);
  try {
    const info = await demo.json('/session', {}, validateSessionInfo);
    assert.deepEqual([info.capability, info.plans], ['analysis', []]);
    await demo.refused('/plans/plan-1', {}, 404);
    await demo.refused(
      '/runs',
      { body: { planId: 'plan-1', planDigest: '0'.repeat(64), consent: true } },
      403,
    );
  } finally {
    await demo.stop();
  }
});

test('a consented run reports progress, records evidence and removes owned resources', async () => {
  const t = await fixture();
  const s = await serve(
    ['session', '--plan', t.config, '--output-dir', t.outputs, '--allow-runs'],
    t.env,
  );
  try {
    assert.match(s.output(), /Runs ENABLED/);
    assert.match(s.output(), /Docker context for every run: fake-local/);
    const { summary } = await s.json('/plans/plan-1', {}, validatePlanPreview);
    assert.match(s.output(), new RegExp(`plan-1 .*digest ${summary.digest.slice(0, 12)}`));
    const start = { planId: 'plan-1', planDigest: summary.digest, consent: true };

    // Requests can only name an approved plan, with consent for the digest that was reviewed.
    await s.refused('/runs', { body: { ...start, consent: false } }, 400, /confirm/);
    await s.refused('/runs', { body: { ...start, planDigest: 'f'.repeat(64) } }, 409, /reviewed/);
    await s.refused('/runs', { body: { ...start, planId: 'plan-9' } }, 404);
    for (const extra of [
      { output: '/etc/passwd' },
      { image: 'alpine' },
      { command: 'rm -rf /' },
      { plan: { baseline: 'x' } },
    ])
      await s.refused('/runs', { body: { ...start, ...extra } }, 422, /not valid/);
    await s.refused('/runs', { body: { ...start, consent: 'yes' } }, 422);
    await s.refused('/runs', { body: '{"planId":' }, 400);
    await s.refused(
      '/runs',
      { body: JSON.stringify(start), headers: { 'Content-Type': 'text/plain' } },
      415,
    );
    await s.refused('/runs', { body: { ...start, padding: 'x'.repeat(17 * 1024) } }, 413);
    await s.refused('/runs', { body: start, headers: { Authorization: 'Bearer nope' } }, 401);
    await s.refused('/runs', { body: start, headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403);
    await s.refused('/runs/00000000-0000-4000-8000-000000000000', {}, 404);
    assert.ok(
      (await t.docker()).calls.every((c) => c[0] === 'context'),
      'refused requests made no Docker call beyond the start-up context selection',
    );

    const started = await s.json('/runs', { body: start }, validateRunStatus, 202);
    assert.equal(started.phase, 'preparing');
    assert.equal(started.planDigest, summary.digest);
    const done = await s.until(started.id, terminal, 'run finished');
    assert.equal(done.phase, 'complete', JSON.stringify(done));
    assert.equal(done.completedTrials, 2);
    assert.equal(done.output, `run-${started.id}.json`);
    assert.equal(done.error ?? null, null);
    assert.deepEqual(done.residual, []);
    assert.equal(done.context.dockerContext, 'fake-local');
    assert.equal(done.context.candidateImage, 'sha256:' + 'b'.repeat(64));
    const phases = new Set(done.events.map((e) => e.phase));
    for (const phase of [
      'preparing',
      'readiness',
      'measuring',
      'collecting',
      'cleanup',
      'complete',
    ])
      assert.ok(phases.has(phase), `${phase} reported: ${JSON.stringify(done.events)}`);
    assert.ok(done.events.every((e, i, all) => i === 0 || e.sequence > all[i - 1].sequence));

    const report = await s.json(`/runs/${started.id}/evidence`, {}, validateReport);
    assert.equal(report.experiment.completion, 'complete');
    assert.equal(report.experiment.trials.length, 2);
    const saved = JSON.parse(await readFile(path.join(t.outputs, done.output), 'utf8'));
    valid(validateExperiment, saved);
    // Only the evidence and its redacted preflight sidecar remain; no ledger or checkpoint.
    assert.deepEqual((await readdir(t.outputs)).sort(), [
      done.output,
      `run-${started.id}.preflight.json`,
    ]);
    const docker = await t.docker();
    assert.deepEqual([docker.containers, docker.networks], [{}, {}]);
    assert.ok(!docker.calls.some((c) => c.includes('prune')));

    await s.refused(`/runs/${started.id}/cancel`, { method: 'POST' }, 409, /already finished/);
    const { runs } = await s.json('/runs', {}, validateRunList);
    assert.deepEqual(
      runs.map((r) => r.id),
      [started.id],
    );
  } finally {
    await s.stop();
    await t.close();
  }
});

test('one active run per session; cancel records the in-flight trial and cleans up', async () => {
  const t = await fixture({ hold: true });
  const s = await serve(
    ['session', '--plan', t.config, '--output-dir', t.outputs, '--allow-runs'],
    t.env,
  );
  const other = await serve(['session', '--plan', t.config, '--output-dir', t.outputs], t.env);
  try {
    const { summary } = await s.json('/plans/plan-1', {}, validatePlanPreview);
    const start = { planId: 'plan-1', planDigest: summary.digest, consent: true };
    const run = await s.json('/runs', { body: start }, validateRunStatus, 202);
    const measuring = await s.until(run.id, (r) => r.phase === 'measuring', 'measuring');
    assert.deepEqual(measuring.current, { budgetId: '128-1', variant: 'baseline', repetition: 1 });
    await s.refused('/runs', { body: start }, 409, /Another run is active/);
    // Another session neither sees nor cancels this run.
    await other.refused(`/runs/${run.id}`, {}, 404);
    await other.refused(`/runs/${run.id}/cancel`, { method: 'POST' }, 404);

    const partial = await s.json(`/runs/${run.id}/evidence`, {}, validateApiError, 404);
    assert.match(partial.error, /No trial evidence/);
    const cancelling = await s.json(
      `/runs/${run.id}/cancel`,
      { method: 'POST' },
      validateRunStatus,
    );
    assert.equal(cancelling.cancelRequested, true);
    const again = await s.json(`/runs/${run.id}/cancel`, { method: 'POST' }, validateRunStatus);
    assert.equal(again.events.filter((e) => /Cancellation requested/.test(e.message)).length, 1);
    const done = await s.until(run.id, terminal, 'cancelled');
    assert.equal(done.phase, 'cancelled', JSON.stringify(done));
    assert.match(done.error, /Cancelled by cancel request/);
    const report = await s.json(`/runs/${run.id}/evidence`, {}, validateReport);
    assert.equal(report.experiment.completion, 'cancelled');
    assert.equal(report.verdict.outcome, 'inconclusive');
    assert.match(report.experiment.trials.at(-1).error, /Cancelled during this trial/);
    const saved = JSON.parse(await readFile(path.join(t.outputs, done.output), 'utf8'));
    assert.equal(valid(validateExperiment, saved).completion, 'cancelled');
    const docker = await t.docker();
    assert.deepEqual([docker.containers, docker.networks], [{}, {}]);
  } finally {
    await other.stop();
    await s.stop();
    await t.close();
  }
});

test('remaining owned resources make a cancelled run a visible cleanup failure', async () => {
  const t = await fixture({ hold: true });
  const s = await serve(
    ['session', '--plan', t.config, '--output-dir', t.outputs, '--allow-runs'],
    t.env,
  );
  try {
    const { summary } = await s.json('/plans/plan-1', {}, validatePlanPreview);
    const run = await s.json(
      '/runs',
      { body: { planId: 'plan-1', planDigest: summary.digest, consent: true } },
      validateRunStatus,
      202,
    );
    await s.until(run.id, (r) => r.phase === 'measuring', 'measuring');
    // A container with this run's label but a foreign name: cleanup must leave and report it.
    const docker = await t.docker();
    const runId = Object.values(docker.networks)[0];
    docker.containers['looks-owned'] = {
      Config: { Labels: { 'dev.resourcefitlens.run': runId } },
      State: {},
    };
    await t.save(docker);
    await s.api(`/runs/${run.id}/cancel`, { method: 'POST' });
    const done = await s.until(run.id, terminal, 'cleanup failure');
    assert.equal(done.phase, 'cleanupFailed', JSON.stringify(done));
    assert.match(done.residual.join('\n'), /container looks-owned/);
    assert.match(done.error, /Recover with: resourcefitlens cleanup --ledger/);
    const files = await readdir(t.outputs);
    assert.ok(files.includes(`run-${run.id}.json`), 'evidence saved');
    assert.ok(files.includes(`run-${run.id}.owned.json`), 'ledger kept for recovery');
  } finally {
    await s.stop();
    await t.close();
  }
});

test('stopping the session cancels the active run and finishes cleanup before exiting', async () => {
  const t = await fixture({ hold: true });
  const s = await serve(
    ['session', '--plan', t.config, '--output-dir', t.outputs, '--allow-runs'],
    t.env,
  );
  try {
    const { summary } = await s.json('/plans/plan-1', {}, validatePlanPreview);
    const run = await s.json(
      '/runs',
      { body: { planId: 'plan-1', planDigest: summary.digest, consent: true } },
      validateRunStatus,
      202,
    );
    await s.until(run.id, (r) => r.phase === 'measuring', 'measuring');
    assert.equal(await s.stop('SIGTERM'), 0, s.output());
    assert.match(s.output(), /cancelling the active run/);
    const saved = JSON.parse(await readFile(path.join(t.outputs, `run-${run.id}.json`), 'utf8'));
    valid(validateExperiment, saved);
    assert.equal(saved.completion, 'cancelled');
    assert.match(saved.trials.at(-1).error, /Cancelled during this trial/);
    assert.deepEqual((await readdir(t.outputs)).sort(), [
      `run-${run.id}.json`,
      `run-${run.id}.preflight.json`,
    ]);
    const docker = await t.docker();
    assert.deepEqual([docker.containers, docker.networks], [{}, {}]);
  } finally {
    await t.close();
  }
});

test('session start rejects missing output folders and invalid plans before serving', async () => {
  const t = await fixture();
  try {
    const run = (args) =>
      new Promise((resolve) => {
        const child = spawn(bin, [...args, '--no-browser'], { env: t.env });
        let stderr = '';
        child.stderr.on('data', (d) => (stderr += d));
        child.once('exit', (code) => resolve({ code, stderr }));
      });
    let r = await run(['session', '--plan', t.config, '--output-dir', path.join(t.dir, 'missing')]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /must already exist/);
    const bad = path.join(t.dir, 'bad.json');
    const plan = JSON.parse(await readFile(t.config, 'utf8'));
    await writeFile(bad, JSON.stringify({ ...plan, durationSeconds: 999 }));
    r = await run(['session', '--plan', bad, '--output-dir', t.outputs]);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Plan .*bad\.json is not valid/);
    // Runs are pinned to the context selected at start; a remote one is refused up front.
    r = await new Promise((resolve) => {
      const child = spawn(
        bin,
        ['session', '--plan', t.config, '--output-dir', t.outputs, '--allow-runs', '--no-browser'],
        { env: { ...t.env, RESOURCEFITLENS_FAKE_PREFLIGHT: 'remote' } },
      );
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d));
      child.once('exit', (code) => resolve({ code, stderr }));
    });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Runs need a local Docker context/);
    assert.match(r.stderr, /Remote Docker contexts are unsupported/);
    assert.ok(
      (await t.docker()).calls.every((c) => c[0] === 'context'),
      'only the context was read',
    );
  } finally {
    await t.close();
  }
});
