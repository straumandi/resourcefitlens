import { readFile, mkdtemp, mkdir, copyFile, chmod, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
if (process.platform !== 'linux' || process.arch !== 'x64')
  throw new Error(
    'Installer supports Linux x86_64. Install the manifest versions for your platform manually.',
  );
const tools = JSON.parse(await readFile('tools/security-tools.json', 'utf8'));
const target = path.resolve('.tools/bin');
await mkdir(target, { recursive: true });
function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr}`);
  return result.stdout;
}
for (const [name, tool] of Object.entries(tools)) {
  const dir = await mkdtemp(path.join(tmpdir(), 'engineering-tool-'));
  try {
    const archive = path.join(dir, 'release.tar.gz');
    run('curl', [
      '--fail',
      '--silent',
      '--show-error',
      '--location',
      '--proto',
      '=https',
      '--proto-redir',
      '=https',
      '--max-time',
      '110',
      '--max-filesize',
      '314572800',
      '--output',
      archive,
      tool.url,
    ]);
    const digest = createHash('sha256')
      .update(await readFile(archive))
      .digest('hex');
    if (digest !== tool.sha256)
      throw new Error(`${name}: archive checksum mismatch; refusing to install.`);
    const entries = run('tar', ['-tzf', archive]).trim().split('\n');
    const matches = entries.filter((entry) => path.posix.basename(entry) === name);
    if (
      matches.length !== 1 ||
      path.posix.isAbsolute(matches[0]) ||
      matches[0].split('/').includes('..')
    )
      throw new Error(`${name}: unexpected release archive layout.`);
    run('tar', [
      '-xzf',
      archive,
      '--directory',
      dir,
      '--no-same-owner',
      '--no-same-permissions',
      matches[0],
    ]);
    await copyFile(path.join(dir, matches[0]), path.join(target, name));
    await chmod(path.join(target, name), 0o755);
    console.log(`Installed ${name} ${tool.version} with verified SHA256.`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
