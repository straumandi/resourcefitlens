// The npm packages and their launcher. The same file is used by all three Lens products;
// tools/smoke-npm.mjs installs the real packages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { manifests } from './npm-package.mjs';
import { SUPPORTED } from './package.mjs';

const root = path.resolve(import.meta.dirname, '..');
const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const main = json('npm/package.json');
const program = json('package.json').name.replace('-workspace', '');

test('every release platform has one npm package, in the same version', () => {
  const wanted = manifests(main, '1.2.3');
  assert.deepEqual(Object.keys(wanted.platforms).sort(), [...SUPPORTED].sort());
  assert.equal(wanted.main.version, '1.2.3');
  assert.deepEqual(wanted.main.optionalDependencies, {
    [`@straumandi/${program}-darwin-arm64`]: '1.2.3',
    [`@straumandi/${program}-linux-x64`]: '1.2.3',
  });
  assert.deepEqual(wanted.platforms['x86_64-unknown-linux-gnu'].libc, ['glibc']);
});

test('no npm package runs a script or brings other dependencies', () => {
  const wanted = manifests(main, '1.2.3');
  for (const manifest of [wanted.main, ...Object.values(wanted.platforms)]) {
    assert.equal(manifest.scripts, undefined);
    assert.equal(manifest.dependencies, undefined);
    assert.equal(manifest.publishConfig.access, 'public');
    // npm compares this with the repository that publishes.
    assert.equal(manifest.repository.url, `git+https://github.com/straumandi/${program}.git`);
  }
  assert.equal(main.version, undefined, 'The version comes from the root package.json.');
  assert.deepEqual(main.bin, { [program]: 'launcher.mjs' });
});

test('the entry for the MCP Registry describes the npm package', () => {
  const server = json('npm/server.json');
  // The registry accepts a package only if it names the same server, and publishes for its owner.
  assert.equal(server.name, `io.github.straumandi/${program}`);
  assert.equal(manifests(main, '1.2.3').main.mcpName, server.name);
  assert.ok(server.description.length <= 100, 'The registry allows 100 characters.');
  assert.equal(server.version, undefined, 'The workflow adds the version.');
  assert.equal(server.packages.length, 1);
  const [entry] = server.packages;
  assert.equal(entry.identifier, main.name);
  assert.equal(entry.version, undefined);
  // Nothing to fill in: the server finds the open project. --trust is not here, because only a
  // person can trust a project.
  assert.deepEqual(entry.packageArguments, [{ type: 'positional', value: 'mcp' }]);
});

test('the launcher explains why it cannot start', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher ü '));
  const launch = (optionalDependencies) => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ ...main, optionalDependencies }),
    );
    return spawnSync(process.execPath, [path.join(dir, 'launcher.mjs')], { encoding: 'utf8' });
  };
  try {
    fs.copyFileSync(path.join(root, 'npm/launcher.mjs'), path.join(dir, 'launcher.mjs'));
    const computer = `${process.platform}-${process.arch}`;
    const unsupported = launch({});
    assert.equal(unsupported.status, 2);
    assert.match(unsupported.stderr, /there is no version for this Node\.js \(\S+\)\. It runs on/);
    const missing = launch({ [`${main.name}-${computer}`]: '1.2.3' });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /is missing\. Install @\S+ again on this computer/);
    assert.equal(missing.stdout, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
