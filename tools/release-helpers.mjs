import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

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
