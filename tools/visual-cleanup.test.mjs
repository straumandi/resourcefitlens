import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';

const script = path.resolve('tools/visual.mjs');
async function run(mode, minutes = '1', version = '1.66.1') {
  const dir = await mkdtemp(path.join(tmpdir(), 'visual-cleanup-'));
  try {
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'visual-test-workspace',
        devDependencies: { '@playwright/test': version },
      }),
    );
    await writeFile(
      path.join(dir, 'docker'),
      String.raw`#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\n');
if (args[0] === 'rm') process.exit(['already-gone', 'uncertain'].includes(process.env.MODE) ? 1 : 0);
if (args[0] === 'ps') process.exit(process.env.MODE === 'uncertain' ? 1 : 0);
if (process.env.MODE === 'collision') process.exit(125);
fs.writeFileSync(args[args.indexOf('--cidfile') + 1], 'a'.repeat(64));
if (process.env.MODE === 'hang') setInterval(() => {}, 1000);
else process.exit(0);
`,
      { mode: 0o755 },
    );
    const calls = path.join(dir, 'calls');
    const result = spawnSync(process.execPath, [script], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: dir + path.delimiter + process.env.PATH,
        CALLS: calls,
        MODE: mode,
        VISUAL_TIMEOUT_MINUTES: minutes,
      },
    });
    const commands = await readFile(calls, 'utf8').catch(() => '');
    return {
      ...result,
      commands: commands.trim() ? commands.trim().split('\n').map(JSON.parse) : [],
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
test('a failed Docker create never removes another container by name', async () => {
  const r = await run('collision');
  assert.equal(r.status, 125, r.stderr);
  assert.deepEqual(
    r.commands.map((c) => c[0]),
    ['run'],
  );
});
test('cleanup addresses only the ID created by this invocation', async () => {
  const r = await run('ok');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.commands.at(-1), ['rm', '-f', 'a'.repeat(64)]);
});
test('a deadline kills the attached client and returns failure', async () => {
  // Three seconds: on a busy computer, the stand-in for Docker needs a moment to start.
  const r = await run('hang', '0.05');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /exceeded/);
  assert.ok(r.commands.some((c) => c[0] === 'rm' && c[2] === 'a'.repeat(64)));
});
test('invalid deadlines fail before Docker is invoked', async () => {
  for (const value of ['0', '-1', 'NaN', 'Infinity', '1441']) {
    const r = await run('ok', value);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /VISUAL_TIMEOUT_MINUTES/);
    assert.deepEqual(r.commands, []);
  }
});

test('automatic removal is confirmed by a successful empty inventory', async () => {
  const r = await run('already-gone');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.commands.at(-1)[0], 'ps');
});
test('an unavailable cleanup inventory fails rather than claiming success', async () => {
  const r = await run('uncertain');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Could not confirm cleanup/);
});

test('a mismatched browser package fails before creating a container', async () => {
  const r = await run('ok', '1', '1.64.1');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Update the package and image together/);
  assert.deepEqual(r.commands, []);
});
