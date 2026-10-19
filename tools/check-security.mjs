import { readFile, mkdtemp, mkdir, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const tools = JSON.parse(await readFile('tools/security-tools.json', 'utf8'));
function run(command, args, capture = false) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    timeout: 5 * 60_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status}): ${result.stderr ?? ''}`);
  return result.stdout;
}
for (const [name, tool] of Object.entries(tools)) {
  const output = run(name, [name === 'gitleaks' ? 'version' : '--version'], true);
  if (!output.split(/[^\d.]+/).includes(tool.version))
    throw new Error(`${name}: expected ${tool.version}; install the reviewed manifest version.`);
}
run('actionlint', ['-color']);
run('zizmor', ['--offline', '--format', 'plain', '.github/workflows']);
// Scan current source, including new files; exclude ignored dependencies/builds and staged/unstaged deletions.
const deleted = new Set(run('git', ['ls-files', '--deleted', '-z'], true).split('\0'));
const files = [
  ...new Set(
    run('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], true).split('\0'),
  ),
].filter((file) => file && !deleted.has(file));
const scanRoot = await mkdtemp(path.join(tmpdir(), 'engineering-secret-scan-'));
try {
  for (const file of files) {
    const target = path.resolve(scanRoot, file);
    if (!target.startsWith(scanRoot + path.sep)) throw new Error(`Invalid source path: ${file}`);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(file, target);
  }
  run('gitleaks', ['dir', scanRoot, '--redact', '--no-banner']);
} finally {
  await rm(scanRoot, { recursive: true, force: true });
}
run('gitleaks', ['git', '--redact', '--no-banner', '--log-opts=--all']);
run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['audit', '--audit-level=high']);
run('cargo-deny', ['check', 'advisories']);
