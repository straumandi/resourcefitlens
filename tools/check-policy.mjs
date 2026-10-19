import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFile(path.join(root, p), 'utf8');
const policy = JSON.parse(await read('.engineering/policy.json'));
for (const [file, expected] of Object.entries(policy.sharedFiles)) {
  const hash = createHash('sha256')
    .update(await read(file))
    .digest('hex');
  assert.equal(
    hash,
    expected,
    `${file} drifted. Review and version the shared standard in all three repos.`,
  );
}
const common = await read('.engineering/AGENTS.common.md');
const project = await read('.engineering/AGENTS.project.md');
assert.equal(
  await read('AGENTS.md'),
  '<!-- Generated from .engineering/AGENTS.common.md and AGENTS.project.md. Do not hand-edit. -->\n\n' +
    common +
    '\n' +
    project,
  'AGENTS.md drifted from its reviewed sources.',
);
const pkg = JSON.parse(await read('package.json'));
for (const [tool, version] of Object.entries(policy.toolVersions))
  assert.equal(
    pkg.devDependencies[tool],
    version,
    `${tool} must match the reviewed exact version.`,
  );
for (const command of [
  'check',
  'check:policy',
  'check:contracts',
  'check:security',
  'check:ui',
  'lint',
  'format:check',
])
  assert.ok(pkg.scripts[command], `Missing command: ${command}`);
assert.equal(pkg.packageManager, 'pnpm@11.25.0');
console.log(`Shared engineering standard ${policy.version} is internally consistent.`);
