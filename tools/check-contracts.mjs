import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
const { name } = JSON.parse(await readFile('package.json', 'utf8'));
const product = name.replace('-workspace', '');
const binary = path.resolve('target/debug', product + (process.platform === 'win32' ? '.exe' : ''));
const result = spawnSync(binary, ['schema'], {
  encoding: 'utf8',
  timeout: 30_000,
  maxBuffer: 4 * 1024 * 1024,
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Schema emission failed: ${result.stderr}`);
assert.deepStrictEqual(
  JSON.parse(result.stdout),
  JSON.parse(await readFile('packages/contracts/report.schema.json', 'utf8')),
  'Report schema drift. Regenerate from the Rust schema command and review the compatibility change.',
);
console.log('Rust report schema matches the committed JSON schema.');
