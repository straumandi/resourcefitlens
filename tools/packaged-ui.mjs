// Runs the live browser journeys against the packaged binary, so the UI and sample
// assets that users receive are exercised, not only the source checkout. Requires `pnpm package`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = path.join(root, 'target/package');
const archive = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith('.tar.gz'));
if (!archive) throw new Error('Build an archive first: pnpm package');
const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'resourcefitlens-packaged-ui-'));
try {
  const extracted = spawnSync('tar', ['-xzf', path.join(dir, archive), '-C', prefix]);
  if (extracted.status !== 0) throw new Error('Could not extract ' + archive);
  const binary = path.join(prefix, archive.replace(/\.tar\.gz$/, ''), 'bin', 'resourcefitlens');
  const run = spawnSync(
    'pnpm',
    ['exec', 'playwright', 'test', '--grep', '@live', ...process.argv.slice(2)],
    { cwd: root, stdio: 'inherit', env: { ...process.env, RESOURCEFITLENS_BINARY: binary } },
  );
  process.exitCode = run.status ?? 1;
} finally {
  fs.rmSync(prefix, { recursive: true, force: true });
}
