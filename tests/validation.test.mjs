// Controlled real-engine validation (#11, opt-in: `pnpm test:validation`). Builds the
// fixtures/validation targets, runs paired experiments on the local Docker engine through the
// real CLI, and checks that each controlled behavior produces the intended evidence and
// verdict: CPU-quota and memory-limit regressions, OOMKilled versus a self-inflicted exit 137
// and an ordinary crash, readiness failure, generator saturation, zero measured traffic and a
// stable pair. Requires a running engine, the pinned k6 image and `VALIDATION_BASE` (a local
// Node image; default node:24-alpine). Timings come from this host: they demonstrate that the
// limits act, not benchmark quality or universal thresholds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateExperiment, validateReport } from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/resourcefitlens');
const LABEL = 'dev.resourcefitlens.run';
const base = process.env.VALIDATION_BASE ?? 'node:24-alpine';
const modes = ['stable', 'cpu', 'memory', 'crash', 'self-kill', 'never-ready', 'slow'];
const image = (mode) => `resourcefitlens-validation:${mode}`;
const docker = (...args) => {
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: 300_000 });
  assert.equal(r.status, 0, `docker ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const owned = () =>
  docker('ps', '-a', '--filter', `label=${LABEL}`, '--format', '{{.Names}}') +
  docker('network', 'ls', '--filter', `label=${LABEL}`, '--format', '{{.Name}}');
const evidence = [];

// Docker emits about one stats sample per second and a trial needs two generator samples to
// count. The default three seconds can yield only one on a slow host, which the tool correctly
// reports as inconclusive. Scenarios that expect a pass measure long enough to rule that out.
const PASSING_SECONDS = 6;
const policy = { minValidTrials: 3, allowedFailures: 0, p95MaxMs: 100, errorRateMax: 0.01 };
async function experiment(name, plan, files = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), `resourcefitlens-validation-${name}-`));
  let cleanupConfirmed = false;
  try {
    for (const [file, text] of Object.entries(files)) await writeFile(path.join(dir, file), text);
    const config = path.join(dir, 'plan.json');
    await writeFile(
      config,
      JSON.stringify({
        schemaVersion: 1,
        name: `Validation: ${name}`,
        port: 3000,
        healthPath: '/health',
        policy,
        repetitions: 3,
        warmupSeconds: 0,
        durationSeconds: 3,
        requestsPerSecond: 10,
        ...plan,
      }),
    );
    const out = path.join(dir, 'experiment.json');
    const run = spawnSync(bin, ['run', config, '--output', out, '--trust'], {
      encoding: 'utf8',
      timeout: 900_000,
    });
    assert.equal(owned(), '', `${name}: no owned resources remain. ${run.stderr}`);
    cleanupConfirmed = true;
    assert.ok(
      [0, 1, 2].includes(run.status),
      `${name}: unexpected CLI exit ${run.status}. ${run.stderr}`,
    );
    let rawBundle;
    try {
      rawBundle = await readFile(out, 'utf8');
    } catch (error) {
      assert.fail(
        `${name}: CLI exited ${run.status} without writing ${out} (${error.code}). stderr: ${run.stderr}`,
      );
    }
    const bundle = JSON.parse(rawBundle);
    assert.ok(validateExperiment(bundle), JSON.stringify(validateExperiment.errors));
    const compared = spawnSync(bin, ['compare', out, '--json'], { encoding: 'utf8' });
    const report = JSON.parse(compared.stdout);
    assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
    return { run, bundle, report, exit: compared.status };
  } finally {
    if (cleanupConfirmed) await rm(dir, { recursive: true, force: true });
    else
      console.error(
        `Validation cleanup was not confirmed; evidence and recovery ledgers kept at ${dir}`,
      );
  }
}
const cell = (report, id) => report.cells.find((c) => c.budget.id === id);
const outcomes = (group) => group.trials.map((t) => t.outcome);
function record(name, { bundle, report, exit }, note) {
  evidence.push({
    scenario: name,
    note,
    exitCode: exit,
    verdict: report.verdict.outcome,
    completion: bundle.completion,
    cells: report.cells.map((c) => ({
      budget: c.budget,
      outcome: c.outcome,
      baseline: outcomes(c.baseline),
      candidate: outcomes(c.candidate),
    })),
    trials: bundle.trials.map((t) => ({
      variant: t.variant,
      budgetId: t.budgetId,
      repetition: t.repetition,
      requests: t.requests,
      p95Ms: t.p95Ms === null ? null : Math.round(t.p95Ms * 10) / 10,
      errorRate: t.errorRate,
      oomKilled: t.oomKilled,
      exitCode: t.exitCode,
      peakMemoryMiB: t.peakMemoryMiB,
      targetCpuUtilization: t.targetResources?.cpuUtilization ?? null,
      throttledPeriods: t.targetResources?.throttledPeriods ?? null,
      generatorHealthy: t.generatorHealthy,
      error: t.error?.slice(0, 200) ?? null,
    })),
  });
}

test('real engine: controlled services produce the intended evidence and verdicts', async (t) => {
  assert.equal(owned(), '', 'no leftovers from earlier runs');
  for (const mode of modes)
    docker(
      'build',
      '-q',
      '--build-arg',
      `BASE=${base}`,
      '--build-arg',
      `MODE=${mode}`,
      '-t',
      image(mode),
      'fixtures/validation',
    );
  try {
    await t.test('CPU quota: the candidate regresses at 0.25 CPU and passes at 1 CPU', async () => {
      const r = await experiment('cpu-quota', {
        baseline: image('stable'),
        candidate: image('cpu'),
        requestPath: '/work',
        budgets: [
          { id: 'cpu-quarter', memoryMiB: 256, cpu: 0.25 },
          { id: 'cpu-one', memoryMiB: 256, cpu: 1 },
        ],
        warmupSeconds: 1,
        durationSeconds: PASSING_SECONDS,
        requestsPerSecond: 11,
      });
      // Candidate burns 25 ms of process CPU per request: 11/s needs 0.275 cores, which
      // triggers CFS quota throttling at 0.25 CPU without saturating the generator and fits
      // inside a 1 CPU budget (so preflight passes on a minimum 2-CPU host as well).
      record(
        'cpu-quota',
        r,
        '25 ms of process CPU per candidate request at 11 requests/s exceeds 0.25 CPU and fits within 1 CPU.',
      );
      assert.equal(
        cell(r.report, 'cpu-quarter').outcome,
        'regression',
        JSON.stringify(evidence.at(-1)),
      );
      assert.deepEqual(
        outcomes(cell(r.report, 'cpu-quarter').candidate),
        Array(3).fill('threshold_failed'),
      );
      assert.equal(cell(r.report, 'cpu-one').outcome, 'stable', JSON.stringify(evidence.at(-1)));
      const quarter = r.bundle.trials.filter(
        (x) => x.variant === 'candidate' && x.budgetId === 'cpu-quarter',
      );
      assert.ok(
        quarter.every((x) => x.targetResources.throttledPeriods > 0),
        'quota throttling observed',
      );
      assert.equal(r.exit, 1);
    });

    await t.test(
      'memory limit: the candidate is OOMKilled at 128 MiB and passes at 512 MiB',
      async () => {
        const r = await experiment('memory-limit', {
          baseline: image('stable'),
          candidate: image('memory'),
          requestPath: '/work',
          budgets: [
            { id: 'mem-128', memoryMiB: 128, cpu: 1 },
            { id: 'mem-512', memoryMiB: 512, cpu: 1 },
          ],
          durationSeconds: PASSING_SECONDS,
        });
        record(
          'memory-limit',
          r,
          'The candidate retains 4 MiB per request: about 240 MiB after 60 requests.',
        );
        const small = cell(r.report, 'mem-128');
        assert.equal(small.outcome, 'regression', JSON.stringify(evidence.at(-1)));
        assert.deepEqual(outcomes(small.candidate), Array(3).fill('oom'));
        const killed = r.bundle.trials.filter(
          (x) => x.variant === 'candidate' && x.budgetId === 'mem-128',
        );
        assert.ok(killed.every((x) => x.oomKilled === true && x.exitCode === 137));
        assert.equal(cell(r.report, 'mem-512').outcome, 'stable', JSON.stringify(evidence.at(-1)));
      },
    );

    await t.test(
      'exit 137 without OOMKilled and an ordinary crash are target failures, not OOM',
      async () => {
        const r = await experiment('exit-codes', {
          baseline: image('self-kill'),
          candidate: image('crash'),
          requestPath: '/work',
          budgets: [{ id: 'exit', memoryMiB: 256, cpu: 1 }],
        });
        record('exit-codes', r, 'Baseline SIGKILLs itself after 5 requests; candidate exits 1.');
        const c = cell(r.report, 'exit');
        assert.equal(c.outcome, 'both_fail', JSON.stringify(evidence.at(-1)));
        for (const x of r.bundle.trials) {
          assert.equal(x.oomKilled, false, 'never attributed to the OOM killer');
          assert.equal(x.exitCode, x.variant === 'baseline' ? 137 : 1);
        }
        assert.deepEqual(
          [...outcomes(c.baseline), ...outcomes(c.candidate)],
          Array(6).fill('target_failed'),
        );
        assert.equal(r.exit, 0, 'both-fail is not a new regression');
      },
    );

    await t.test(
      'a target that never becomes ready is a setup failure with no measured trial',
      async () => {
        const r = await experiment('readiness', {
          baseline: image('stable'),
          candidate: image('never-ready'),
          requestPath: '/work',
          budgets: [{ id: 'ready', memoryMiB: 256, cpu: 1 }],
        });
        record('readiness', r, '/health returns 503 forever in the candidate.');
        assert.equal(r.bundle.completion, 'failed');
        const failed = r.bundle.trials.at(-1);
        assert.equal(failed.variant, 'candidate');
        assert.match(failed.error, /readiness failed/);
        assert.equal(failed.requests, null);
        assert.equal(r.report.verdict.outcome, 'inconclusive');
        assert.equal(r.exit, 2);
      },
    );

    await t.test(
      'generator saturation keeps trials inconclusive instead of passing or failing',
      async () => {
        const r = await experiment('saturation', {
          baseline: image('stable'),
          candidate: image('slow'),
          requestPath: '/work',
          budgets: [{ id: 'sat', memoryMiB: 256, cpu: 1 }],
          requestsPerSecond: 100,
        });
        record(
          'saturation',
          r,
          'The candidate answers after 1.5 s; 100/s needs 150 VUs, the runner allows 50.',
        );
        const c = cell(r.report, 'sat');
        assert.deepEqual(outcomes(c.candidate), Array(3).fill('inconclusive'));
        assert.ok(
          r.bundle.trials
            .filter((x) => x.variant === 'candidate')
            .every((x) => x.generatorHealthy === false),
        );
        assert.equal(c.outcome, 'inconclusive');
        assert.equal(r.exit, 2);
      },
    );

    await t.test('zero measured traffic is inconclusive, never a pass', async () => {
      const r = await experiment(
        'zero-traffic',
        {
          baseline: image('stable'),
          candidate: image('stable'),
          workload: { script: 'idle.js' },
          budgets: [{ id: 'idle', memoryMiB: 256, cpu: 1 }],
        },
        {
          'idle.js':
            "import http from 'k6/http';\n// Never sends a request: the measured scenario has no traffic.\nexport default function () {\n  if (__ENV.NEVER === 'yes') http.get(`${__ENV.TARGET}/work`);\n}\n",
        },
      );
      record('zero-traffic', r, 'A user script whose iterations send no request.');
      assert.ok(r.bundle.trials.every((x) => x.requests === 0));
      const c = cell(r.report, 'idle');
      assert.deepEqual(
        [...outcomes(c.baseline), ...outcomes(c.candidate)],
        Array(6).fill('inconclusive'),
      );
      assert.equal(r.exit, 2);
    });

    await t.test('a failed workload collection keeps the target final state', async () => {
      const r = await experiment(
        'collection-failure',
        {
          baseline: image('stable'),
          candidate: image('stable'),
          workload: { script: 'broken.js' },
          budgets: [{ id: 'broken', memoryMiB: 256, cpu: 1 }],
        },
        {
          'broken.js':
            "import http from 'k6/http';\nexport default function () {\n  http.get(`${__ENV.TARGET}/work`);\n}\nthrow new Error('broken workload');\n",
        },
      );
      record(
        'collection-failure',
        r,
        'The k6 script throws at load, so the measured run produces no summary.',
      );
      assert.equal(r.bundle.completion, 'failed');
      const failed = r.bundle.trials[0];
      assert.match(failed.error, /broken workload/);
      assert.equal(failed.oomKilled, false, 'terminal target state retained');
      assert.equal(failed.exitCode, 0);
      assert.equal(r.exit, 2);
    });

    await t.test(
      'an unchanged pair is stable; observed p95 spread is recorded as noise',
      async () => {
        const r = await experiment('unchanged-pair', {
          baseline: image('stable'),
          candidate: image('stable'),
          requestPath: '/work',
          budgets: [{ id: 'same', memoryMiB: 256, cpu: 1 }],
          durationSeconds: PASSING_SECONDS,
        });
        const p95 = r.bundle.trials.map((x) => x.p95Ms);
        record(
          'unchanged-pair',
          r,
          `Same image for both variants; p95 across six trials ${Math.min(...p95).toFixed(1)}–${Math.max(...p95).toFixed(1)} ms.`,
        );
        assert.equal(cell(r.report, 'same').outcome, 'stable', JSON.stringify(evidence.at(-1)));
        assert.equal(r.exit, 0);
      },
    );
  } finally {
    // Only when evidence was requested: a failing engine here must not replace the test's error.
    if (process.env.RESOURCEFITLENS_VALIDATION_EVIDENCE) {
      const info = JSON.parse(docker('info', '--format', '{{json .}}'));
      await writeFile(
        process.env.RESOURCEFITLENS_VALIDATION_EVIDENCE,
        JSON.stringify(
          {
            recordedAt: new Date().toISOString(),
            engine: {
              version: info.ServerVersion,
              os: info.OperatingSystem,
              arch: info.Architecture,
              cgroup: info.CgroupVersion,
              cpus: info.NCPU,
              memoryBytes: info.MemTotal,
            },
            note: 'Shared developer host, not a controlled benchmark host. Timings show that limits act; they are not universal thresholds.',
            scenarios: evidence,
          },
          null,
          2,
        ) + '\n',
      );
    }
  }
});
