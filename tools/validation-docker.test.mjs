import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { docker } from './validation-docker.mjs';

test('validation distinguishes an empty inventory from an unavailable engine', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'validation-docker-'));
  const original = process.env.PATH;
  try {
    process.env.PATH = dir;
    assert.throws(() => docker('ps'), /could not finish/);
    const executable = path.join(dir, 'docker');
    await writeFile(executable, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    assert.equal(docker('ps'), '');
    await writeFile(executable, '#!/bin/sh\necho "daemon unavailable" >&2\nexit 1\n');
    assert.throws(() => docker('ps'), /failed \(1\): daemon unavailable/);
  } finally {
    process.env.PATH = original;
    await rm(dir, { recursive: true, force: true });
  }
});
