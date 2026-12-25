// Builds the npm packages from finished release archives. See docs/RELEASING.md.
// The same file is used by RebuildLens, ModuleLens and ResourceFitLens.
//
//   node tools/npm-package.mjs [--from target/package] [--out target/npm] [--all]
//
// Output in <out>: one .tgz for each release archive of this version found in <from>, then the
// main package with the launcher, and packages.json, which lists them in publishing order.
// With --all, an archive for every supported platform must be there. Nothing is published.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fileDigests,
  verifyEmbeddedInventory,
  verifyPackageChecksums,
} from './release-helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** What npm calls the platforms of the release archives. */
export const PLATFORMS = {
  'aarch64-apple-darwin': { os: ['darwin'], cpu: ['arm64'] },
  'x86_64-unknown-linux-gnu': { os: ['linux'], cpu: ['x64'], libc: ['glibc'] },
};
export const platformPackage = (name, { os, cpu }) => `${name}-${os[0]}-${cpu[0]}`;

/** The package.json of the main package and of each platform package. */
export function manifests(main, version) {
  const { name, homepage, bugs, license, author, repository } = main;
  const program = name.split('/').pop();
  const publishConfig = { access: 'public' };
  const platforms = Object.entries(PLATFORMS).map(([target, platform]) => [
    target,
    {
      name: platformPackage(name, platform),
      version,
      description: `The ${program} program for ${target}. Install ${name} instead.`,
      homepage,
      bugs,
      license,
      author,
      repository,
      ...platform,
      // Yarn otherwise keeps packages in zip files, from which no program can start.
      preferUnplugged: true,
      publishConfig,
    },
  ]);
  return {
    main: {
      version,
      ...main,
      // Exact versions: the launcher and the program always belong together.
      optionalDependencies: Object.fromEntries(platforms.map(([, p]) => [p.name, version])),
      publishConfig,
    },
    platforms: Object.fromEntries(platforms),
  };
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: 5 * 60_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

/** Writes package.json into `dir`, packs it and checks that npm left no file out. */
function pack(dir, manifest, out) {
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  const file = `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
  run('npm', ['pack', '--ignore-scripts', '--pack-destination', out], dir);
  const packed = path.join(out, file);
  const list = run('tar', ['-tzf', packed], out).trim().split('\n');
  assert.deepEqual(
    list.map((entry) => entry.replace(/^package\//, '')).sort(),
    Object.keys(fileDigests(dir)).sort(),
    `npm changed the file list of ${manifest.name}.`,
  );
  return { name: manifest.name, version: manifest.version, file };
}

export function build({ from, out, all }) {
  const main = readJson(path.join(root, 'npm/package.json'));
  const version = readJson(path.join(root, 'package.json')).version;
  const program = main.name.split('/').pop();
  const wanted = manifests(main, version);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const work = fs.mkdtempSync(path.join(out, 'work-'));
  const packages = [];
  try {
    for (const [target, manifest] of Object.entries(wanted.platforms)) {
      const base = `${program}-${version}-${target}`;
      const archive = path.join(from, `${base}.tar.gz`);
      if (!fs.existsSync(archive)) {
        assert.ok(!all, `Missing release archive: ${archive}`);
        continue;
      }
      const inventory = verifyPackageChecksums(archive);
      run('tar', ['-xzf', archive, '-C', work], out);
      const install = path.join(work, base);
      const provenance = verifyEmbeddedInventory(install, inventory, program, version);
      assert.equal(provenance.target, target, 'The archive is for another platform.');
      assert.ok(!all || provenance.sourceDirty === 'false', 'Publish only clean release archives.');
      // The documentation is on GitHub and for the main package on npm.
      const dir = path.join(work, target);
      fs.mkdirSync(dir);
      for (const entry of ['bin', 'share', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'sbom.cdx.json'])
        fs.renameSync(path.join(install, entry), path.join(dir, entry));
      fs.writeFileSync(
        path.join(dir, 'README.md'),
        `# ${manifest.name}\n\n${manifest.description}\n`,
      );
      packages.push(pack(dir, manifest, out));
    }
    assert.ok(packages.length, `No release archive of ${program} ${version} in ${from}.`);
    const dir = path.join(work, 'main');
    fs.mkdirSync(dir);
    for (const file of ['launcher.mjs', 'README.md'])
      fs.copyFileSync(path.join(root, 'npm', file), path.join(dir, file));
    fs.chmodSync(path.join(dir, 'launcher.mjs'), 0o755);
    fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dir, 'LICENSE'));
    packages.push(pack(dir, wanted.main, out));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(out, 'packages.json'), JSON.stringify(packages, null, 2) + '\n');
  return packages;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, fallback) =>
    path.resolve(root, args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const out = option('--out', 'target/npm');
  for (const { name, version, file } of build({
    from: option('--from', 'target/package'),
    out,
    all: args.includes('--all'),
  })) {
    const size = (fs.statSync(path.join(out, file)).size / 1024 / 1024).toFixed(1);
    console.log(`${name}@${version}  ${path.relative(root, path.join(out, file))} (${size} MiB)`);
  }
}
