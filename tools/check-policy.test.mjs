import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { compareStandard } from './check-policy.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const policy = JSON.parse(await readFile(path.join(root, '.engineering/policy.json'), 'utf8'));

async function sibling(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'policy-sibling-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const file of ['.engineering/policy.json', ...Object.keys(policy.sharedFiles)])
    await cp(path.join(root, file), path.join(dir, file), { recursive: true });
  return dir;
}
const editPolicy = async (dir, edit) => {
  const file = path.join(dir, '.engineering/policy.json');
  const other = JSON.parse(await readFile(file, 'utf8'));
  edit(other);
  await writeFile(file, JSON.stringify(other));
};

test('a sibling vendoring byte-identical shared files is aligned', async (t) => {
  await assert.doesNotReject(compareStandard(policy, await sibling(t)));
});
test('sibling file drift is caught even when its manifest still matches', async (t) => {
  const dir = await sibling(t);
  await appendFile(path.join(dir, 'docs/engineering/STANDARD.md'), '\nlocal edit\n');
  await assert.rejects(compareStandard(policy, dir), /STANDARD\.md differs/);
});
test('a different version, tool pin or shared file set is rejected', async (t) => {
  const dir = await sibling(t);
  await editPolicy(dir, (other) => (other.version = '0.0.0'));
  await assert.rejects(compareStandard(policy, dir), /vendors standard 0\.0\.0/);
  const tools = await sibling(t);
  await editPolicy(tools, (other) => (other.toolVersions.oxlint = '0.0.0'));
  await assert.rejects(compareStandard(policy, tools), /tool versions/);
  const files = await sibling(t);
  await editPolicy(files, (other) => (other.sharedFiles['extra.txt'] = 'x'));
  await assert.rejects(compareStandard(policy, files), /shared file set/);
});
test('missing sibling files are reported, not treated as aligned', async (t) => {
  const dir = await sibling(t);
  await rm(path.join(dir, 'tools/quality-gate.mjs'));
  await assert.rejects(
    compareStandard(policy, dir),
    /missing shared file tools\/quality-gate\.mjs/,
  );
  const empty = await mkdtemp(path.join(tmpdir(), 'policy-empty-'));
  t.after(() => rm(empty, { recursive: true, force: true }));
  await assert.rejects(compareStandard(policy, empty), /no readable \.engineering\/policy\.json/);
});
