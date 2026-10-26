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
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

export const IMAGE =
  'mcr.microsoft.com/playwright@sha256:d65108d1a8095d8b0c4a5e32bf1807a40a5ce90ff0c78473e1116b1c243235e8'; // v1.64.1-noble linux/amd64
const update = process.argv.includes('--update');
const root = process.cwd();
const product = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).name.replace(
  '-workspace',
  '',
);
const name = `${product}-visual-${process.pid}`;
const minutes = Number(process.env.VISUAL_TIMEOUT_MINUTES ?? 30);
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
const remove = () => spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
const started = Date.now();
const child = spawn(
  'docker',
  [
    'run',
    '--rm',
    '--name',
    name,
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
const timer = setTimeout(() => {
  console.error(`Visual run exceeded ${minutes} minutes; removing container ${name}.`);
  remove();
}, minutes * 60_000);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    remove();
    process.exit(130);
  });
const status = await new Promise((resolve) => {
  child.once('error', (error) => resolve({ error }));
  child.once('exit', (code) => resolve({ code }));
});
clearTimeout(timer);
remove();
if (status.error) throw status.error;
console.log(`Visual run took ${Math.round((Date.now() - started) / 1000)} s.`);
if (update && existsSync(path.join(out, '__screenshots__'))) {
  rmSync(path.join(root, 'tests/visual/__screenshots__'), { recursive: true, force: true });
  cpSync(path.join(out, '__screenshots__'), path.join(root, 'tests/visual/__screenshots__'), {
    recursive: true,
  });
  console.log(
    'Baselines updated. Review each changed image (git diff --stat tests/visual) before committing.',
  );
}
process.exit(status.code ?? 1);
