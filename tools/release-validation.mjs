// Packaged end-to-end validation on real services (#17, opt-in: `pnpm validate:release`).
// Extracts the release archive built by `pnpm package` into a path with spaces, and drives only
// the packaged binary against a real local Docker engine: two services in different languages
// (Node and Python), unchanged pairs for observed noise, a CPU and a memory regression, a user
// k6 workload, a setup error, cancellation and recovery, offline reports and privacy-default
// exports, and a browser-API run through `session --allow-runs`. Requires the fixture images
// (see docs/RELEASE_VALIDATION.md) and the pinned k6 image.
//
//   node tools/release-validation.mjs [--out docs/evidence/release-validation-macos.json]
import { spawn, spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  validateExperiment,
  validateReport,
  validateRunStatus,
  validatePlanPreview,
} from '../packages/contracts/generated/validators.js';

const root = path.resolve(import.meta.dirname, '..');
const outFile = process.argv.includes('--out')
  ? path.resolve(process.argv[process.argv.indexOf('--out') + 1])
  : null;
const LABEL = 'dev.resourcefitlens.run';
// Command failures are unavailable evidence, never an empty resource inventory.
import { docker } from './validation-docker.mjs';
import { verifyPackageChecksums, verifyEmbeddedInventory } from './release-helpers.mjs';
const owned = () =>
  docker('ps', '-a', '--filter', `label=${LABEL}`, '--format', '{{.Names}}') +
  docker('network', 'ls', '--filter', `label=${LABEL}`, '--format', '{{.Name}}');
const images = {
  node: ['resourcefitlens-fixture:baseline', 'resourcefitlens-fixture:candidate'],
  python: ['resourcefitlens-python:baseline', 'resourcefitlens-python:candidate'],
};
for (const image of Object.values(images).flat())
  assert.ok(docker('image', 'inspect', image, '--format', '{{.Id}}'), `Build ${image} first`);
const packages = path.join(root, 'target/package');
const archive = (await readdir(packages)).find((f) => f.endsWith('.tar.gz'));
assert.ok(archive, 'Run pnpm package first');
const inventory = verifyPackageChecksums(path.join(packages, archive));

const work = await mkdtemp(path.join(tmpdir(), 'resourcefitlens release '));
const evidence = { scenarios: [] };
// Written together with --out after every scenario passed; a failed run replaces no evidence.
const bundles = new Map();
const leaks = [work, homedir() + '/'];
let validationCompleted = false;
function privacy(text, what) {
  for (const leak of leaks) assert.ok(!text.includes(leak), `${what} contains a local path`);
}
try {
  assert.equal(spawnSync('tar', ['-xzf', path.join(packages, archive), '-C', work]).status, 0);
  const install = path.join(work, archive.replace(/\.tar\.gz$/, ''));
  verifyEmbeddedInventory(
    install,
    inventory,
    'resourcefitlens',
    JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version,
  );
  const bin = path.join(install, 'bin/resourcefitlens');
  const cli = (args, opts = {}) =>
    spawnSync(bin, args, { encoding: 'utf8', timeout: 900_000, cwd: work, ...opts });
  evidence.archive = archive;
  evidence.version = cli(['--version']).stdout.trim();

  const policy = { minValidTrials: 3, allowedFailures: 0, p95MaxMs: 150, errorRateMax: 0.01 };
  async function experiment(name, plan, files = {}) {
    const dir = path.join(work, name);
    await mkdir(dir);
    for (const [file, from] of Object.entries(files)) await copyFile(from, path.join(dir, file));
    const config = path.join(dir, 'plan.json');
    await writeFile(
      config,
      JSON.stringify({
        schemaVersion: 1,
        name,
        port: 3000,
        healthPath: '/health',
        policy,
        repetitions: 3,
        warmupSeconds: 1,
        durationSeconds: 5,
        requestsPerSecond: 20,
        ...plan,
      }),
    );
    const planned = cli(['plan', config]);
    assert.equal(planned.status, 0, planned.stderr);
    const out = path.join(dir, 'experiment.json');
    const run = cli(['run', config, '--output', out, '--trust']);
    assert.equal(owned(), '', `${name}: nothing owned remains`);
    assert.ok(
      existsSync(out),
      `${name}: CLI exited ${run.status} without writing ${out}. stderr: ${run.stderr}`,
    );
    const bundle = JSON.parse(await readFile(out, 'utf8'));
    assert.ok(validateExperiment(bundle), JSON.stringify(validateExperiment.errors));
    // Offline: the saved bundle is compared again without Docker, and exported with defaults.
    const report = JSON.parse(cli(['compare', out, '--json']).stdout);
    assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
    const html = path.join(dir, 'report.html');
    assert.ok([0, 1, 2].includes(cli(['compare', out, '--output', html, '--html']).status));
    privacy(await readFile(html, 'utf8'), `${name} HTML export`);
    privacy(JSON.stringify(report), `${name} JSON report`);
    privacy(JSON.stringify(bundle), `${name} experiment bundle`);
    const p95 = bundle.trials.map((t) => t.p95Ms).filter((n) => n !== null);
    const result = {
      scenario: name,
      runExit: run.status,
      verdict: report.verdict.outcome,
      cells: report.cells.map((c) => ({
        budget: `${c.budget.memoryMiB} MiB / ${c.budget.cpu} CPU`,
        outcome: c.outcome,
        baseline: c.baseline.trials.map((t) => t.outcome),
        candidate: c.candidate.trials.map((t) => t.outcome),
      })),
      p95MsRange: p95.length
        ? [Math.min(...p95), Math.max(...p95)].map((n) => +n.toFixed(1))
        : null,
      workload: bundle.workloadIdentity,
    };
    evidence.scenarios.push(result);
    bundles.set(name, bundle);
    return { result, report, bundle };
  }
  const cell = (r, i = 0) => r.report.cells[i];

  // Noise: unchanged pairs in both languages.
  for (const lang of ['node', 'python']) {
    const r = await experiment(`${lang}-unchanged`, {
      baseline: images[lang][0],
      candidate: images[lang][0],
      requestPath: lang === 'node' ? '/work' : '/orders',
      budgets: [{ id: 'std', memoryMiB: 512, cpu: 1 }],
    });
    assert.equal(cell(r).outcome, 'stable', JSON.stringify(r.result));
  }
  // Node: the candidate adds CPU work per request.
  const cpu = await experiment('node-cpu-regression', {
    baseline: images.node[0],
    candidate: images.node[1],
    requestPath: '/work',
    // 25 ms of process CPU per candidate request: 11/s needs 0.275 cores, which exceeds 0.25 CPU
    // without saturating the generator and fits inside 1 CPU (also valid on a 2-CPU Linux host).
    budgets: [
      { id: 'small', memoryMiB: 256, cpu: 0.25 },
      { id: 'large', memoryMiB: 256, cpu: 1 },
    ],
    requestsPerSecond: 11,
  });
  assert.equal(cell(cpu, 0).outcome, 'regression', JSON.stringify(cpu.result));
  assert.equal(cell(cpu, 1).outcome, 'stable', JSON.stringify(cpu.result));
  // Python: the candidate retains 2 MiB per request.
  const mem = await experiment('python-memory-regression', {
    baseline: images.python[0],
    candidate: images.python[1],
    requestPath: '/orders',
    budgets: [
      { id: 'mem-128', memoryMiB: 128, cpu: 1 },
      { id: 'mem-512', memoryMiB: 512, cpu: 1 },
    ],
  });
  assert.equal(cell(mem, 0).outcome, 'regression', JSON.stringify(mem.result));
  assert.ok(cell(mem, 0).candidate.trials.every((t) => t.outcome === 'oom'));
  assert.equal(cell(mem, 1).outcome, 'stable', JSON.stringify(mem.result));
  // Custom workload onboarding: a user k6 script against the Python service.
  const script = await experiment(
    'python-user-workload',
    {
      baseline: images.python[0],
      candidate: images.python[0],
      workload: { script: 'orders.js' },
      budgets: [{ id: 'std', memoryMiB: 512, cpu: 1 }],
      requestsPerSecond: 10,
    },
    { 'orders.js': path.join(root, 'fixtures/services/python/orders.js') },
  );
  assert.equal(script.bundle.workloadIdentity.kind, 'script');
  assert.ok(
    script.bundle.trials.every((t) => t.requests % 2 === 0),
    'two requests per iteration',
  );

  // Setup error: an image that is not local is refused before anything is created.
  {
    const dir = path.join(work, 'missing-image');
    await mkdir(dir);
    const config = path.join(dir, 'plan.json');
    await writeFile(
      config,
      JSON.stringify({
        schemaVersion: 1,
        name: 'missing image',
        baseline: 'resourcefitlens-absent:baseline',
        candidate: images.node[1],
        port: 3000,
        healthPath: '/health',
        requestPath: '/work',
        policy,
        budgets: [{ id: 'std', memoryMiB: 256, cpu: 1 }],
        repetitions: 3,
        warmupSeconds: 0,
        durationSeconds: 2,
        requestsPerSecond: 10,
      }),
    );
    const r = cli(['run', config, '--output', path.join(dir, 'out.json'), '--trust']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Local image resourcefitlens-absent:baseline unavailable/);
    assert.equal(owned(), '');
    evidence.scenarios.push({
      scenario: 'missing-image',
      runExit: r.status,
      error: r.stderr.trim().split('\n').slice(-1)[0].trim(),
    });
  }

  // Cancellation and recovery with the packaged binary.
  {
    const dir = path.join(work, 'cancel');
    await mkdir(dir);
    const config = path.join(dir, 'plan.json');
    await writeFile(
      config,
      JSON.stringify({
        schemaVersion: 1,
        name: 'cancel',
        baseline: images.python[0],
        candidate: images.python[1],
        port: 3000,
        healthPath: '/health',
        requestPath: '/orders',
        policy,
        budgets: [{ id: 'std', memoryMiB: 512, cpu: 1 }],
        repetitions: 3,
        warmupSeconds: 0,
        durationSeconds: 30,
        requestsPerSecond: 10,
      }),
    );
    const out = path.join(dir, 'out.json');
    const child = spawn(bin, ['run', config, '--output', out, '--trust'], { stdio: 'ignore' });
    const exited = new Promise((resolve) => child.once('exit', resolve));
    for (let i = 0; i < 300 && !owned().includes('-measured'); i++)
      await new Promise((r) => setTimeout(r, 100));
    child.kill('SIGINT');
    // Cleanup is bounded by the CLI; a hang must fail this campaign rather than wait forever.
    const deadline = setTimeout(() => child.kill('SIGKILL'), 180_000);
    const code = await exited;
    clearTimeout(deadline);
    const bundle = JSON.parse(await readFile(out, 'utf8'));
    assert.equal(bundle.completion, 'cancelled');
    assert.equal(owned(), '', 'cancellation cleaned up');
    const cleanup = cli(['cleanup', '--ledger', path.join(dir, 'out.owned.json')]);
    evidence.scenarios.push({
      scenario: 'cancel-and-recover',
      runExit: code,
      completion: bundle.completion,
      ledgerKept: existsSync(path.join(dir, 'out.owned.json')),
      cleanupAfterCancelExit: cleanup.status,
    });
  }

  // Browser API: a plan run through `session --allow-runs` from the packaged binary.
  {
    const dir = path.join(work, 'session');
    await mkdir(path.join(dir, 'runs'), { recursive: true });
    const config = path.join(dir, 'plan.json');
    await writeFile(
      config,
      JSON.stringify({
        schemaVersion: 1,
        name: 'session',
        baseline: images.python[0],
        candidate: images.python[0],
        port: 3000,
        healthPath: '/health',
        requestPath: '/orders',
        policy: { ...policy, minValidTrials: 1 },
        budgets: [{ id: 'std', memoryMiB: 512, cpu: 1 }],
        repetitions: 1,
        warmupSeconds: 0,
        durationSeconds: 3,
        requestsPerSecond: 10,
      }),
    );
    // The session helper resolves the binary when it is loaded.
    process.env.RESOURCEFITLENS_BINARY = bin;
    const { serve } = await import('../tests/support/session.mjs');
    const s = await serve(
      ['session', '--plan', config, '--output-dir', path.join(dir, 'runs'), '--allow-runs'],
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
      const done = await s.until(
        run.id,
        (r) => ['complete', 'failed', 'cancelled', 'cleanupFailed'].includes(r.phase),
        'session run',
      );
      assert.equal(done.phase, 'complete', JSON.stringify(done));
      const report = await s.json(`/runs/${run.id}/evidence`, {}, validateReport);
      evidence.scenarios.push({
        scenario: 'session-api-run',
        phase: done.phase,
        phases: [...new Set(done.events.map((e) => e.phase))],
        verdict: report.verdict.outcome,
      });
    } finally {
      await s.stop();
    }
    assert.equal(owned(), '');
  }
  const info = JSON.parse(docker('info', '--format', '{{json .}}'));
  evidence.engine = {
    version: info.ServerVersion,
    os: info.OperatingSystem,
    arch: info.Architecture,
    cgroup: info.CgroupVersion,
    cpus: info.NCPU,
    memoryBytes: info.MemTotal,
  };
  evidence.images = Object.fromEntries(
    Object.values(images)
      .flat()
      .map((i) => [i, docker('image', 'inspect', i, '--format', '{{.Id}}')]),
  );
  evidence.recordedAt = new Date().toISOString();
  evidence.note =
    'Shared developer machine, not a controlled measurement host. p95 ranges are observed noise on this host only.';
  privacy(JSON.stringify(evidence), 'evidence');
  console.log(JSON.stringify(evidence, null, 2));
  if (outFile) {
    const directory = path.join(path.dirname(outFile), 'release-validation');
    await mkdir(directory, { recursive: true });
    for (const [name, bundle] of bundles)
      await writeFile(path.join(directory, `${name}.json`), JSON.stringify(bundle, null, 2) + '\n');
    await writeFile(outFile, JSON.stringify(evidence, null, 2) + '\n');
  }
  validationCompleted = true;
} finally {
  if (validationCompleted) await rm(work, { recursive: true, force: true });
  else console.error(`Validation failed; evidence and any recovery ledgers kept at ${work}`);
}
