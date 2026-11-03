// CLI/CI outcome semantics: the exit code, human output and --json verdict come from one engine
// decision, for complete, regressing, partial and cancelled evidence. See docs/OUTCOMES.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateReport } from '../packages/contracts/generated/validators.js';

const bin = path.resolve('target/debug/resourcefitlens');
const fixture = async () => JSON.parse(await readFile('fixtures/illustrative.json', 'utf8'));
// Piped output with NO_COLOR unset: the CLI must still emit plain text.
const env = { ...process.env, NO_COLOR: '' };

async function compare(bundle, ...args) {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-outcomes-'));
  try {
    const input = path.join(dir, 'evidence.json');
    await writeFile(input, JSON.stringify(bundle));
    const human = spawnSync(bin, ['compare', input, ...args], { encoding: 'utf8', env });
    const json = spawnSync(bin, ['compare', input, '--json', ...args], { encoding: 'utf8', env });
    return { human, json };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
function decided({ human, json }, outcome, exitCode) {
  assert.equal(json.status, exitCode, json.stderr);
  assert.equal(human.status, exitCode, human.stderr);
  const report = JSON.parse(json.stdout);
  assert.ok(validateReport(report), JSON.stringify(validateReport.errors));
  assert.equal(report.verdict.outcome, outcome);
  assert.equal(report.verdict.exitCode, exitCode);
  assert.equal(human.stdout.includes('\u001b'), false, 'piped output is unstyled');
  assert.match(human.stdout, new RegExp(`Verdict: ${outcome} \\(exit ${exitCode}\\)`));
  assert.ok(human.stdout.includes(report.verdict.summary), 'human output shows the same summary');
  return report;
}
const passing = (bundle) => {
  for (const t of bundle.trials)
    Object.assign(t, {
      p95Ms: 80,
      errorRate: 0,
      oomKilled: false,
      exitCode: 0,
      error: null,
      limitsVerified: true,
      generatorHealthy: true,
      requests: 600,
    });
  return bundle;
};

test('complete evidence: regression exits 1, an all-pass comparison exits 0', async () => {
  const regression = decided(await compare(await fixture()), 'regression', 1);
  assert.equal(
    regression.verdict.regressions,
    regression.cells.filter((c) => c.outcome === 'regression').length,
  );
  const pass = decided(await compare(passing(await fixture())), 'pass', 0);
  assert.equal(pass.verdict.stable, pass.cells.length);
});

test('both versions failing is visible but is not a new regression', async () => {
  const bundle = passing(await fixture());
  for (const t of bundle.trials) t.p95Ms = 900;
  const report = decided(await compare(bundle), 'pass', 0);
  assert.equal(report.verdict.bothFail, report.cells.length);
  assert.match(report.verdict.summary, /not a new regression/);
});

test('a cancelled capture never passes, even with every trial recorded', async () => {
  const bundle = passing(await fixture());
  bundle.completion = 'cancelled';
  const result = await compare(bundle);
  decided(result, 'inconclusive', 2);
  assert.match(result.human.stdout, /Capture cancelled: 3 repetitions were planned/);
});

test('a partial run with fewer trials than planned is inconclusive with a reason', async () => {
  const bundle = passing(await fixture());
  bundle.plannedRepetitions = 5;
  const result = await compare(bundle);
  const report = decided(result, 'inconclusive', 2);
  assert.match(report.cells[0].baseline.reason, /Only 3 of 5 planned repetitions/);
  assert.match(result.human.stdout, /baseline: Only 3 of 5 planned repetitions/);
});

test('invalid evidence exits 2 with stdout empty and the reason on stderr', async () => {
  const cases = [
    [(b) => (b.plannedRepetitions = 2), /only 2 repetitions were planned/],
    [(b) => delete b.completion, /missing field `completion`/],
    [(b) => (b.trials[1] = { ...b.trials[0] }), /Duplicate variant\/budget\/repetition/],
    [(b) => (b.schemaVersion = 2), /unsupported experiment schema version 2/],
  ];
  for (const [mutate, message] of cases) {
    const bundle = await fixture();
    mutate(bundle);
    const { json } = await compare(bundle);
    assert.equal(json.status, 2, json.stderr);
    assert.equal(json.stdout, '');
    assert.match(json.stderr, message);
  }
});

test('compare --json --open keeps stdout to the report and puts the session link on stderr', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-open-'));
  const input = path.join(dir, 'evidence.json');
  await writeFile(input, JSON.stringify(await fixture()));
  try {
    const child = spawn(bin, ['compare', input, '--json', '--open', '--no-browser'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No session link: ' + err)), 15000);
      child.stderr.on('data', (d) => {
        err += d;
        if (/#session=/.test(err)) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    child.kill('SIGINT');
    await exited;
    const report = JSON.parse(out);
    assert.equal(report.verdict.exitCode, 1);
    assert.doesNotMatch(out, /session=/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('human output names OOM kills and failed exits without --json', async () => {
  const { spawnSync } = await import('node:child_process');
  const bin = path.resolve('target/debug/resourcefitlens');
  const r = spawnSync(
    bin,
    ['compare', 'docs/evidence/release-validation/python-memory-regression.json'],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /candidate: 3 of 3 trials OOM-killed, 0 exited unsuccessfully/);
});
