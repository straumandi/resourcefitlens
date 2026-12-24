import { spawnSync } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function requiresEngine(files) {
  // Unknown/shared paths broaden verification. Labels never waive engine checks.
  return files.some(
    (file) =>
      !(
        /^(docs\/|apps\/|packages\/ui\/|tests\/e2e\/|tests\/visual\/)/.test(file) ||
        /^(README|AGENTS|CHANGELOG|CONTRIBUTING|SECURITY|SUPPORT)\.md$|^LICENSE$/.test(file)
      ),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.env.BASE_SHA;
  let required = true;
  if (base && /^[a-f0-9]{40}$/.test(base)) {
    const result = spawnSync(
      'git',
      ['diff', '--no-renames', '--name-only', '-z', `${base}...HEAD`],
      {
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw new Error('Cannot classify changed files; refusing an implicit skip.');
    required = requiresEngine(result.stdout.split('\0').filter(Boolean));
  }
  if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is required.');
  await appendFile(process.env.GITHUB_OUTPUT, `engine=${required}\n`);
}
