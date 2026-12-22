import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  verifyPackageChecksums,
  verifyEmbeddedInventory,
  auditPackagePaths,
  sourceProvenance,
} from './release-helpers.mjs';

function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-audit ü '));
  try {
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const inventory = () =>
  JSON.stringify({
    bomFormat: 'CycloneDX',
    metadata: {
      component: { name: 'test-product', version: '0.1.0' },
      properties: [
        { name: 'target', value: 'aarch64-apple-darwin' },
        { name: 'sourceCommit', value: 'a'.repeat(40) },
        { name: 'sourceTree', value: 'b'.repeat(40) },
        { name: 'sourceDirty', value: 'false' },
      ],
    },
  });
function bundle(root) {
  const base = 'test-product-0.1.0-aarch64-apple-darwin';
  const archive = path.join(root, base + '.tar.gz');
  const bom = path.join(root, base + '.cdx.json');
  const sums = path.join(root, base + '.SHA256SUMS');
  fs.writeFileSync(archive, 'archive bytes');
  fs.writeFileSync(bom, inventory());
  fs.writeFileSync(
    sums,
    [archive, bom].map((f) => `${hash(f)}  ${path.basename(f)}`).join('\n') + '\n',
  );
  return { base, archive, bom, sums };
}

test('both archive and inventory are verified; tampered or missing sidecars fail', () =>
  fixture((root) => {
    const b = bundle(root);
    assert.equal(verifyPackageChecksums(b.archive), inventory());
    fs.writeFileSync(b.bom, 'tampered');
    assert.throws(() => verifyPackageChecksums(b.archive), /checksum mismatch/);
    fs.unlinkSync(b.bom);
    assert.throws(() => verifyPackageChecksums(b.archive), /ENOENT/);
    bundle(root);
    fs.writeFileSync(b.archive, 'tampered archive');
    assert.throws(() => verifyPackageChecksums(b.archive), /checksum mismatch/);
  }));

test('checksum entries reject duplicates, traversal, extra or omitted files', () =>
  fixture((root) => {
    const b = bundle(root);
    const first = `${hash(b.archive)}  ${path.basename(b.archive)}`;
    for (const text of [
      first,
      first + '\n' + first,
      first + '\n' + '0'.repeat(64) + '  ../outside',
      fs.readFileSync(b.sums, 'utf8') + first,
    ]) {
      fs.writeFileSync(b.sums, text);
      assert.throws(() => verifyPackageChecksums(b.archive), /checksum|Checksum/);
    }
  }));

test('embedded inventory must match the checksummed bytes and package identity', () =>
  fixture((root) => {
    const file = path.join(root, 'sbom.cdx.json');
    fs.writeFileSync(file, inventory());
    const verify = () => verifyEmbeddedInventory(root, inventory(), 'test-product', '0.1.0');
    assert.equal(verify().sourceDirty, 'false');
    fs.writeFileSync(file, inventory() + ' ');
    assert.throws(verify, /differs/);
    fs.writeFileSync(file, inventory());
    assert.throws(
      () => verifyEmbeddedInventory(root, inventory(), 'another-product', '0.1.0'),
      /product mismatch/,
    );
    assert.throws(
      () => verifyEmbeddedInventory(root, inventory(), 'test-product', '0.2.0'),
      /version mismatch/,
    );
    const invalid = JSON.parse(inventory());
    invalid.metadata.properties = [];
    fs.writeFileSync(file, JSON.stringify(invalid));
    assert.throws(
      () => verifyEmbeddedInventory(root, JSON.stringify(invalid), 'test-product', '0.1.0'),
      /sourceCommit/,
    );
  }));

test('a path leak outside the binary is rejected and audit work is bounded', () =>
  fixture((root) => {
    fs.mkdirSync(path.join(root, 'docs'));
    fs.writeFileSync(path.join(root, 'binary'), 'safe');
    fs.writeFileSync(path.join(root, 'docs/help.md'), 'safe');
    assert.equal(auditPackagePaths(root, ['/private/build']).files, 2);
    fs.writeFileSync(path.join(root, 'docs/help.md'), 'from /private/build/checkout');
    assert.throws(() => auditPackagePaths(root, ['/private/build']), /build-machine path: docs/);
    assert.throws(() => auditPackagePaths(root, [], { maxFiles: 1 }), /audit limits/);
    assert.throws(() => auditPackagePaths(root, [], { maxBytes: 1 }), /audit limits/);
    fs.symlinkSync('binary', path.join(root, 'link'));
    assert.throws(() => auditPackagePaths(root, []), /symbolic links/);
  }));

test('native addon exception never exempts the unique checkout path', () =>
  fixture((root) => {
    const file = path.join(root, 'upstream.node');
    fs.writeFileSync(file, '/generic/build-home/third-party');
    auditPackagePaths(root, ['/unique/checkout', '/generic/build-home/'], {
      nativeAddonHome: '/generic/build-home/',
    });
    fs.writeFileSync(file, '/unique/checkout/source');
    assert.throws(
      () =>
        auditPackagePaths(root, ['/unique/checkout', '/generic/build-home/'], {
          nativeAddonHome: '/generic/build-home/',
        }),
      /build-machine path/,
    );
  }));

test('source metadata distinguishes clean, modified, untracked and ignored files', () =>
  fixture((root) => {
    const git = (...args) => {
      const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 5000 });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    git('init', '-q');
    fs.writeFileSync(path.join(root, 'source'), 'one');
    fs.writeFileSync(path.join(root, '.gitignore'), 'output\n');
    git('add', '.');
    git(
      '-c',
      'user.name=Release test',
      '-c',
      'user.email=release-test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'fixture',
    );
    assert.deepEqual(sourceProvenance(root), {
      commit: git('rev-parse', 'HEAD'),
      tree: git('rev-parse', 'HEAD^{tree}'),
      dirty: false,
    });
    fs.writeFileSync(path.join(root, 'output'), 'ignored build');
    assert.equal(sourceProvenance(root).dirty, false);
    fs.writeFileSync(path.join(root, 'source'), 'changed');
    assert.equal(sourceProvenance(root).dirty, true);
    assert.throws(() => sourceProvenance(root, { requireClean: true }), /clean source checkout/);
    git('restore', 'source');
    fs.writeFileSync(path.join(root, 'new-source'), 'untracked');
    assert.equal(sourceProvenance(root).dirty, true);
    assert.throws(() => sourceProvenance(root, { requireClean: true }), /clean source checkout/);
  }));
