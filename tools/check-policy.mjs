import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url));
const readFrom = (dir, p) => readFile(path.join(dir, p), 'utf8');
const read = (p) => readFrom(root, p);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Compares another checkout's vendored standard with this one. Hashing the
// sibling's files, not only its manifest, also catches its local drift.
export async function compareStandard(policy, otherRoot) {
  const label = path.resolve(otherRoot);
  let other;
  try {
    other = JSON.parse(await readFrom(otherRoot, '.engineering/policy.json'));
  } catch (cause) {
    throw new Error(`${label} has no readable .engineering/policy.json.`, { cause });
  }
  assert.equal(other.version, policy.version, `${label} vendors standard ${other.version}.`);
  assert.deepEqual(
    other.toolVersions,
    policy.toolVersions,
    `${label} pins different reviewed tool versions.`,
  );
  assert.deepEqual(
    Object.keys(other.sharedFiles).sort(),
    Object.keys(policy.sharedFiles).sort(),
    `${label} vendors a different shared file set.`,
  );
  for (const [file, expected] of Object.entries(policy.sharedFiles)) {
    let text;
    try {
      text = await readFrom(otherRoot, file);
    } catch (cause) {
      throw new Error(`${label} is missing shared file ${file}.`, { cause });
    }
    assert.equal(sha256(text), expected, `${file} differs in ${label}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const policy = JSON.parse(await read('.engineering/policy.json'));
  for (const [file, expected] of Object.entries(policy.sharedFiles)) {
    assert.equal(
      sha256(await read(file)),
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

  // Optional coordinated-update check: --against <sibling checkout>, repeatable.
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    assert.ok(
      args[i] === '--against' && args[i + 1],
      'Usage: check-policy.mjs [--against <dir>]...',
    );
    await compareStandard(policy, args[i + 1]);
    console.log(`${path.resolve(args[i + 1])} vendors the identical standard.`);
  }
}
