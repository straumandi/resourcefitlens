import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('failed engine validation keeps the temporary ownership ledger for recovery', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'validation-evidence-'));
  const bin = path.join(root, 'bin');
  const temporary = path.join(root, 'temporary');
  await mkdir(bin);
  await mkdir(temporary);
  try {
    // Command double: no real engine operations. The first inventory is empty; later
    // inventories report a resource and plant a ledger to exercise the failure boundary.
    await writeFile(
      path.join(bin, 'docker'),
      `#!${process.execPath}\n` +
        String.raw`
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const root = process.env.TMPDIR;
if (args[0] === 'build' || args[0] === 'network') process.exit(0);
if (args[0] === 'info') { console.log('{}'); process.exit(0); }
if (args[0] === 'ps') {
  const count = path.join(root, 'inventory-started');
  if (!fs.existsSync(count)) { fs.writeFileSync(count, '1'); process.exit(0); }
  for (const dir of fs.readdirSync(root))
    if (dir.startsWith('resourcefitlens-validation-'))
      fs.writeFileSync(path.join(root, dir, 'retained.owned.json'), '{"synthetic":true}');
  console.log('unremoved-validation-resource');
  process.exit(0);
}
console.error('engine unavailable');
process.exit(1);
`,
      { mode: 0o755 },
    );
    const env = {
      ...process.env,
      TMPDIR: temporary,
      PATH: bin + path.delimiter + process.env.PATH,
    };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['--test', 'tests/validation.test.mjs'], {
      encoding: 'utf8',
      timeout: 30_000,
      env,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout + result.stderr, /evidence and recovery ledgers kept at/);
    const experiments = (await readdir(temporary)).filter((entry) =>
      entry.startsWith('resourcefitlens-validation-'),
    );
    assert.ok(experiments.length > 0, 'failed experiments retained');
    for (const dir of experiments)
      assert.equal(
        await readFile(path.join(temporary, dir, 'retained.owned.json'), 'utf8'),
        '{"synthetic":true}',
      );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
