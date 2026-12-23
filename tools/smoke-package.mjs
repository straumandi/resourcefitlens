// Verifies a release archive the way a user receives it. See docs/RELEASING.md.
//
//   node tools/smoke-package.mjs [target/package/<name>.tar.gz]
//
// Checks the published checksum before running anything, extracts into a directory whose path
// contains spaces and non-ASCII characters, runs from an unrelated working directory with an empty
// PATH (no Node, Rust, pnpm, Docker or checkout), and removes the installation afterwards.
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fileDigests,
  verifyPackageChecksums,
  verifyEmbeddedInventory,
  auditPackagePaths,
} from './release-helpers.mjs';
import { connect } from '../tests/support/mcp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const name = 'resourcefitlens';
const archive = path.resolve(
  process.argv[2] ??
    fs
      .readdirSync(path.join(root, 'target/package'))
      .filter((f) => f.endsWith('.tar.gz'))
      .map((f) => path.join(root, 'target/package', f))[0] ??
    '',
);
assert.ok(fs.existsSync(archive), 'Build an archive first: pnpm package');
const base = path.basename(archive, '.tar.gz');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

// Verify both checksummed files before extraction or execution.
const inventory = verifyPackageChecksums(archive);

const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${name} smoke `)));
const prefix = path.join(sandbox, 'Programme ünd Tools');
const cwd = path.join(sandbox, 'some other project');
const home = path.join(sandbox, 'home');
for (const dir of [prefix, cwd, home]) fs.mkdirSync(dir, { recursive: true });
const steps = [];
const step = (label) => steps.push(label) && console.log(`  ✓ ${label}`);
try {
  const extracted = spawnSync('tar', ['-xzf', archive, '-C', prefix], { encoding: 'utf8' });
  assert.equal(extracted.status, 0, extracted.stderr);
  const install = path.join(prefix, base);
  auditPackagePaths(install, [root.replace(/\/$/, ''), os.homedir() + '/']);
  const provenance = verifyEmbeddedInventory(install, inventory, name, version);
  console.log(`  Source ${provenance.sourceCommit} (dirty: ${provenance.sourceDirty})`);
  const bin = path.join(install, 'bin', name);
  const examples = path.join(install, `share/${name}/examples`);
  const listing = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).sort();
  const before = listing(install);
  const originalFiles = fileDigests(install);
  // Documentation must work from the extracted archive, not only the checkout.
  const readme = fs.readFileSync(path.join(install, 'README.md'), 'utf8');
  for (const match of readme.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const link = match[1];
    if (/^(https?:|mailto:|#)/.test(link)) continue;
    assert.ok(
      fs.existsSync(path.resolve(install, link.split('#')[0])),
      `Packaged README link is missing: ${link}`,
    );
  }
  for (const doc of [
    'SECURITY.md',
    'SUPPORT.md',
    'CONTRIBUTING.md',
    'CODE_OF_CONDUCT.md',
    'docs/COMPATIBILITY.md',
  ])
    assert.ok(fs.existsSync(path.join(install, doc)), `Missing packaged support document ${doc}`);

  for (const file of [
    'LICENSE',
    'README.md',
    'THIRD_PARTY_NOTICES.md',
    'sbom.cdx.json',
    `share/${name}/web/index.html`,
    `share/${name}/examples/illustrative.json`,
    `share/${name}/examples/resourcefitlens.plan.json`,
  ])
    assert.ok(fs.existsSync(path.join(install, file)), `Archive is missing ${file}`);
  assert.equal(
    before.some((f) => f.includes('._') || f.endsWith('.DS_Store')),
    false,
    'Archive contains macOS metadata files.',
  );

  step(
    `archive/inventory integrity, provenance and ${before.length} entries; build-path audit passed`,
  );

  // The analyzer and inspector need nothing else on PATH: no Node, Rust, pnpm, Docker or checkout.
  // An empty PATH directory: system directories hold Docker, Node or pnpm on some hosts
  // (GitHub's Ubuntu runner ships Docker in /usr/bin).
  const emptyBin = path.join(sandbox, 'empty bin');
  fs.mkdirSync(emptyBin);
  const env = { PATH: emptyBin, HOME: home, NO_COLOR: '1' };
  const cli = (args, timeout = 60_000) =>
    spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout });
  for (const tool of ['cargo', 'pnpm', 'npm', 'node', 'docker'])
    assert.notEqual(spawnSync(tool, ['--version'], { env }).status, 0, `${tool} is reachable`);

  const versionOut = cli(['--version']);
  assert.equal(versionOut.status, 0, versionOut.stderr);
  assert.equal(versionOut.stdout.trim(), `${name} ${version}`);
  const help = cli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /grafana\/k6:1\.0\.0/);
  const schema = cli(['schema', '--contract', 'report']);
  assert.equal(schema.status, 0);
  assert.equal(JSON.parse(schema.stdout).title, 'Report');
  step('--version, --help and schema JSON');

  const compare = cli(['compare', path.join(examples, 'illustrative.json'), '--json']);
  const report = JSON.parse(compare.stdout);
  assert.equal(compare.status, report.cells.some((c) => c.outcome === 'inconclusive') ? 2 : 1);
  assert.ok(report.cells.some((c) => c.outcome === 'regression'));
  const plan = cli(['plan', path.join(examples, 'resourcefitlens.plan.json')]);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /validated \(no Docker operations\)/);
  const out = path.join(cwd, 'report ü.html');
  const exported = cli([
    'compare',
    path.join(examples, 'illustrative.json'),
    '--output',
    out,
    '--html',
  ]);
  assert.ok([1, 2].includes(exported.status ?? -1), exported.stderr);
  assert.match(fs.readFileSync(out, 'utf8'), /ResourceFitLens · evidence report/);
  const run = cli([
    'run',
    path.join(examples, 'resourcefitlens.plan.json'),
    '--output',
    path.join(cwd, 'x.json'),
    '--trust',
  ]);
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Docker CLI unavailable/);
  step('compare (JSON and HTML export), plan validation, and an actionable missing-Docker run');

  const agent = connect(bin, ['--root', examples], { cwd, env });
  await agent.initialize();
  const checked = await agent.call('check_plan', { path: 'resourcefitlens.plan.json' });
  assert.equal(checked.structuredContent?.trials, 6, JSON.stringify(checked));
  const read = await agent.call('compare_releases', { path: 'illustrative.json' });
  assert.equal(read.structuredContent?.verdict, 'regression', JSON.stringify(read));
  assert.equal((await agent.close()).code, 0);
  step('MCP server answers an agent without Docker or Node on PATH');

  await new Promise((resolve, reject) => {
    const child = spawn(bin, ['demo', '--no-browser'], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let started = false;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('demo did not start: ' + err));
    }, 20_000);
    child.stderr.on('data', (d) => (err += d));
    child.stdout.on('data', async (d) => {
      out += d;
      const match = out.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (!match || started) return;
      started = true;
      clearTimeout(timer);
      try {
        const url = new URL(match[0]);
        const token = url.hash.slice('#session='.length);
        assert.match(await (await fetch(url.origin + '/')).text(), /<div id="root">/);
        const headers = { Authorization: 'Bearer ' + token };
        const current = await (await fetch(url.origin + '/api/report', { headers })).json();
        assert.equal(current.product, 'ResourceFitLens');
        child.once('exit', () => resolve());
        child.kill('SIGINT');
      } catch (error) {
        child.kill('SIGKILL');
        reject(error);
      }
    });
    child.once('error', reject);
  });
  step('packaged demo serves the UI and an authenticated live session');

  spawnSync('chmod', ['-R', 'a-w', install]);
  const readonly = cli(['compare', path.join(examples, 'illustrative.json'), '--json']);
  spawnSync('chmod', ['-R', 'u+w', install]);
  assert.equal(JSON.parse(readonly.stdout).product, 'ResourceFitLens');
  assert.deepEqual(listing(install), before, 'Running the tool changed the installation.');
  assert.deepEqual(
    fileDigests(install),
    originalFiles,
    'Running the tool rewrote an installed file.',
  );
  step('read-only installation works and is left unchanged');

  fs.rmSync(install, { recursive: true, force: true });
  assert.equal(fs.existsSync(install), false);
  assert.deepEqual(fs.readdirSync(home), [], 'The tool wrote into the home directory.');
  step('uninstall by removing the directory leaves no files in HOME');
  console.log(`\n${base}: ${steps.length} smoke checks passed on ${os.platform()}-${os.arch()}.`);
} finally {
  spawnSync('chmod', ['-R', 'u+w', sandbox]);
  fs.rmSync(sandbox, { recursive: true, force: true });
}
