import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

// Cargo's ordinary RUSTFLAGS splits on spaces; encoded flags preserve each path as one argument.
export function releaseBuildEnv(root, home, env = process.env) {
  const flags =
    env.CARGO_ENCODED_RUSTFLAGS !== undefined
      ? env.CARGO_ENCODED_RUSTFLAGS.split('\x1f').filter(Boolean)
      : (env.RUSTFLAGS ?? '').split(/\s+/).filter(Boolean);
  return {
    CARGO_ENCODED_RUSTFLAGS: [
      ...flags,
      `--remap-path-prefix=${root}=.`,
      `--remap-path-prefix=${home}=~`,
    ].join('\x1f'),
  };
}

// A directory listing alone cannot detect an existing file being rewritten.
export function fileDigests(root) {
  return Object.fromEntries(
    fs
      .readdirSync(root, { recursive: true })
      .map(String)
      .sort()
      .filter((file) => fs.statSync(path.join(root, file)).isFile())
      .map((file) => [
        file,
        createHash('sha256')
          .update(fs.readFileSync(path.join(root, file)))
          .digest('hex'),
      ]),
  );
}

// A dirty checkout identifies a base revision, never an exact released source tree.
export function sourceProvenance(root, { requireClean = false } = {}) {
  const git = (args) => {
    const result = spawnSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, 'Cannot establish package source provenance.');
    return result.stdout.trim();
  };
  const commit = git(['rev-parse', 'HEAD']);
  const tree = git(['rev-parse', 'HEAD^{tree}']);
  for (const id of [commit, tree]) assert.match(id, /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
  const dirty = git(['status', '--porcelain', '--untracked-files=normal']) !== '';
  assert.ok(!requireClean || !dirty, 'Release packaging requires a clean source checkout.');
  return { commit, tree, dirty };
}

// Both shipped files are covered before extracting or executing anything. No shell expansion,
// absolute paths, duplicate entries or additional filenames are accepted from SHA256SUMS.
export function verifyPackageChecksums(archive) {
  const directory = path.dirname(archive);
  const base = path.basename(archive, '.tar.gz');
  const expected = new Set([`${base}.tar.gz`, `${base}.cdx.json`]);
  const sumsFile = path.join(directory, `${base}.SHA256SUMS`);
  assert.ok(fs.statSync(sumsFile).size <= 4096, 'Checksum file exceeds size limit.');
  const sums = fs.readFileSync(sumsFile, 'utf8');
  const entries = sums.trim().split('\n');
  assert.equal(entries.length, expected.size, 'Expected archive and inventory checksums.');
  for (const line of entries) {
    const match = /^([a-f0-9]{64})  ([^\r\n]+)$/.exec(line);
    assert.ok(match && expected.delete(match[2]), 'Invalid or duplicate checksum entry.');
    const limit = match[2].endsWith('.cdx.json') ? 4 * 1024 * 1024 : 512 * 1024 * 1024;
    assert.ok(
      fs.statSync(path.join(directory, match[2])).size <= limit,
      'Package file exceeds size limit.',
    );
    const actual = createHash('sha256')
      .update(fs.readFileSync(path.join(directory, match[2])))
      .digest('hex');
    assert.equal(actual, match[1], `Package checksum mismatch: ${match[2]}`);
  }
  return fs.readFileSync(path.join(directory, `${base}.cdx.json`), 'utf8');
}

// Package output is owned by this build. Inspect every regular file, including docs and shims,
// without following planted links or reading an unbounded artifact tree.
export function auditPackagePaths(
  root,
  forbidden,
  { maxFiles = 10000, maxBytes = 512 * 1024 * 1024, nativeAddonHome = null } = {},
) {
  let files = 0;
  let entries = 0;
  let bytes = 0;
  const visit = (directory, depth) => {
    assert.ok(depth <= 32, 'Package directory depth exceeds audit limit.');
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      assert.ok(++entries <= 20000, 'Package exceeds audit entry limit.');
      const file = path.join(directory, entry.name);
      assert.ok(!entry.isSymbolicLink(), 'Package audit refuses symbolic links.');
      if (entry.isDirectory()) visit(file, depth + 1);
      else {
        assert.ok(entry.isFile(), 'Package audit requires regular files.');
        const size = fs.statSync(file).size;
        files++;
        bytes += size;
        assert.ok(files <= maxFiles && bytes <= maxBytes, 'Package exceeds audit limits.');
        const content = fs.readFileSync(file);
        for (const value of forbidden.filter((p) => p && p.length > 1)) {
          // Preserve ModuleLens's existing exception for third-party native addons built on
          // GitHub runners: their upstream paths may contain the same generic /home/runner/.
          // The unique checkout path is still checked in these files.
          if (file.endsWith('.node') && value === nativeAddonHome) continue;
          assert.ok(
            !content.includes(Buffer.from(value)),
            `Package contains a build-machine path: ${path.relative(root, file)}`,
          );
        }
      }
    }
  };
  visit(root, 0);
  return { files, bytes };
}

export function verifyEmbeddedInventory(install, sidecar, product, version) {
  assert.equal(
    fs.readFileSync(path.join(install, 'sbom.cdx.json'), 'utf8'),
    sidecar,
    'Embedded inventory differs from the checksummed sidecar.',
  );
  const inventory = JSON.parse(sidecar);
  assert.equal(inventory.bomFormat, 'CycloneDX', 'Expected a CycloneDX inventory.');
  assert.equal(inventory.metadata?.component?.name, product, 'Inventory product mismatch.');
  assert.equal(inventory.metadata?.component?.version, version, 'Inventory version mismatch.');
  const properties = inventory.metadata?.properties;
  assert.ok(Array.isArray(properties), 'Inventory provenance is missing.');
  const values = new Map(properties.map((p) => [p.name, p.value]));
  assert.equal(values.size, properties.length, 'Duplicate inventory provenance.');
  for (const name of ['sourceCommit', 'sourceTree'])
    assert.match(values.get(name) ?? '', /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/, `Invalid ${name}.`);
  assert.ok(['true', 'false'].includes(values.get('sourceDirty')), 'Missing source dirty state.');
  assert.ok(
    ['aarch64-apple-darwin', 'x86_64-unknown-linux-gnu'].includes(values.get('target')),
    'Unsupported inventory target.',
  );
  return Object.fromEntries(values);
}
