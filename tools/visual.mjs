// Visual regression checks in one pinned environment: the official Playwright image for
// linux/amd64, pinned by digest, with its bundled Chromium and fonts. The same command runs
// locally (Docker Desktop emulates amd64) and in CI, so baselines compare like with like.
//
//   pnpm test:visual            compare against tests/visual/__screenshots__
//   pnpm test:visual --update   rewrite baselines; review every changed image before committing
//
// The container is named and removed on exit, timeout and Ctrl+C/SIGTERM: a timeout that only
// killed the Docker client once left an emulated container running for hours.
// VISUAL_TIMEOUT_MINUTES (default 30) bounds a run; emulation under load can need more.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

export const IMAGE =
  'mcr.microsoft.com/playwright@sha256:6e4815b5ff11cda4a541946976a4d75be8ad3aa034198628327e1e251067d79e'; // v1.66.1-noble linux/amd64
const update = process.argv.includes('--update');
const root = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
if (pkg.devDependencies?.['@playwright/test'] !== '1.66.1')
  throw new Error(
    'Visual image requires @playwright/test 1.66.1. Update the package and image together.',
  );
const product = pkg.name.replace('-workspace', '');
const name = `${product}-visual-${randomUUID()}`;
const minutes = Number(process.env.VISUAL_TIMEOUT_MINUTES ?? 30);
if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60)
  throw new Error('VISUAL_TIMEOUT_MINUTES must be positive and at most 1440.');
const state = mkdtempSync(path.join(tmpdir(), `${product}-visual-`));
const cidfile = path.join(state, 'container.id');
const out = path.join(root, 'test-results/visual');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// The container runs as root; on Linux its output would stay root-owned and the next host
// Playwright run could not clear test-results. Hand /out back to the invoking user on exit.
const owner = process.getuid ? `${process.getuid()}:${process.getgid()}` : '';
const script = [
  'set -eu',
  owner ? `trap 'chown -R ${owner} /out' EXIT` : 'true',
  // Work on a copy so host node_modules (other OS/arch) and builds never mix in.
  "tar -C /src --exclude=./node_modules --exclude=./target --exclude='*/dist' --exclude=./test-results --exclude=./.git -cf - . | tar -C /work -xf -",
  'cd /work',
  'corepack enable >/dev/null 2>&1 || npm i -g pnpm@11.25.0 >/dev/null',
  'CI=1 pnpm install --frozen-lockfile --reporter=silent',
  'pnpm build >/dev/null',
  `pnpm exec playwright test -c playwright.visual.config.ts --output=/out/results ${update ? '--update-snapshots' : ''} || status=$?`,
  update
    ? 'if [ -d tests/visual/__screenshots__ ]; then cp -a tests/visual/__screenshots__ /out/; fi'
    : 'true',
  'exit ${status:-0}',
].join('\n');
const remove = () => {
  // A failed create (including a name collision) never authorizes deleting by name.
  const id = existsSync(cidfile) ? readFileSync(cidfile, 'utf8').trim() : '';
  if (/^[a-f0-9]{64}$/.test(id)) {
    const result = spawnSync('docker', ['rm', '-f', id], { stdio: 'ignore', timeout: 10_000 });
    if (result.status !== 0) {
      // --rm may already have removed it. Only a successful inventory proves absence.
      const inventory = spawnSync('docker', ['ps', '-aq', '--no-trunc', '--filter', `id=${id}`], {
        encoding: 'utf8',
        timeout: 10_000,
      });
      if (inventory.status !== 0 || inventory.stdout.trim()) {
        console.error(`Could not confirm cleanup of visual container ${id}.`);
        return false;
      }
    }
  }
  return true;
};
const started = Date.now();
const child = spawn(
  'docker',
  [
    'run',
    '--rm',
    '--name',
    name,
    '--cidfile',
    cidfile,
    '--platform',
    'linux/amd64',
    '--ipc=host',
    '-e',
    'TZ=UTC',
    '-e',
    'LANG=en_US.UTF-8',
    '-v',
    `${root}:/src:ro`,
    '-v',
    `${out}:/out`,
    '--tmpfs',
    '/work:exec,size=4g',
    IMAGE,
    'bash',
    '-c',
    script,
  ],
  { stdio: 'inherit' },
);
let timedOut = false;
const stop = () => {
  child.kill('SIGTERM');
  setTimeout(() => child.kill('SIGKILL'), 2000).unref();
};
const timer = setTimeout(() => {
  timedOut = true;
  console.error(`Visual run exceeded ${minutes} minutes; removing container ${name}.`);
  remove();
  stop();
}, minutes * 60_000);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    remove();
    stop();
    rmSync(state, { recursive: true, force: true });
    process.exit(signal === 'SIGTERM' ? 143 : 130);
  });
const status = await new Promise((resolve) => {
  child.once('error', (error) => resolve({ error }));
  child.once('exit', (code) => resolve({ code }));
});
clearTimeout(timer);
const cleaned = remove();
rmSync(state, { recursive: true, force: true });
if (status.error) throw status.error;
console.log(`Visual run took ${Math.round((Date.now() - started) / 1000)} s.`);
if (
  cleaned &&
  !timedOut &&
  status.code === 0 &&
  update &&
  existsSync(path.join(out, '__screenshots__'))
) {
  rmSync(path.join(root, 'tests/visual/__screenshots__'), { recursive: true, force: true });
  cpSync(path.join(out, '__screenshots__'), path.join(root, 'tests/visual/__screenshots__'), {
    recursive: true,
  });
  console.log(
    'Baselines updated. Review each changed image (git diff --stat tests/visual) before committing.',
  );
}
process.exit(timedOut || !cleaned ? 1 : (status.code ?? 1));
