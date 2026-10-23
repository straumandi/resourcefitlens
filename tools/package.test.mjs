import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { releaseBuildEnv, fileDigests } from './release-helpers.mjs';

test('release flags compile from paths with spaces and retain caller flags', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release build ü '));
  try {
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(
      path.join(root, 'Cargo.toml'),
      '[package]\nname="review-flags"\nversion="0.1.0"\nedition="2024"\n[workspace]\n',
    );
    fs.writeFileSync(
      path.join(root, 'src/main.rs'),
      'fn main() { assert!(cfg!(review_existing_flag)); }',
    );
    const result = spawnSync(
      'cargo',
      ['run', '--offline', '--quiet', '--manifest-path', path.join(root, 'Cargo.toml')],
      {
        encoding: 'utf8',
        timeout: 30000,
        env: {
          ...process.env,
          ...releaseBuildEnv(root, path.join(root, 'home with spaces'), {
            RUSTFLAGS: '--cfg review_existing_flag',
          }),
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const encoded = releaseBuildEnv(root, root, {
      RUSTFLAGS: '--ignored',
      CARGO_ENCODED_RUSTFLAGS: '--cfg\x1freview_existing_flag',
    });
    assert.equal(encoded.CARGO_ENCODED_RUSTFLAGS.split('\x1f')[0], '--cfg');
    assert.equal(encoded.CARGO_ENCODED_RUSTFLAGS.includes('--ignored'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('installation verification detects content changes without a filename change', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-digests-'));
  try {
    const file = path.join(root, 'config.json');
    fs.writeFileSync(file, 'before');
    const before = fileDigests(root);
    assert.deepEqual(fileDigests(root), before);
    fs.writeFileSync(file, 'after');
    assert.notDeepEqual(fileDigests(root), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
