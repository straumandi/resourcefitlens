// Builds the release archive for this machine's platform. See docs/RELEASING.md.
//
//   node tools/package.mjs [--skip-build] [--out target/package]
//
// Output: <out>/<name>-<version>-<target>.tar.gz, its CycloneDX inventory and SHA256SUMS.
// The archive is self-contained: binary, browser UI and the illustrative sample/plan examples.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseBuildEnv, sourceProvenance } from './release-helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const product = {
  name: 'resourcefitlens',
  /** Files copied from the checkout into share/<name>/. */
  share: [
    ['apps/web/dist', 'web'],
    ['fixtures/illustrative.json', 'examples/illustrative.json'],
    ['fixtures/resourcefitlens.plan.json', 'examples/resourcefitlens.plan.json'],
  ],
  demo: null,
  docs: [
    ['LICENSE', 'LICENSE'],
    ['README.md', 'README.md'],
    ['CONTRIBUTING.md', 'CONTRIBUTING.md'],
    ['SECURITY.md', 'SECURITY.md'],
    ['SUPPORT.md', 'SUPPORT.md'],
    ['CODE_OF_CONDUCT.md', 'CODE_OF_CONDUCT.md'],
    ['AGENTS.md', 'AGENTS.md'],
    ['docs', 'docs'],
    ['assets', 'assets'],
    ['docs/THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
  ],
};
/** Required first-release platforms (owner decision, 18 October 2026). */
export const SUPPORTED = new Set(['aarch64-apple-darwin', 'x86_64-unknown-linux-gnu']);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    timeout: 20 * 60_000,
    env: { ...process.env, ...options.env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited ${result.status}`);
  return result.stdout;
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** Finds `name` the way Node does from `from`: the nearest node_modules/<name> upwards. */
function locate(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name, 'package.json');
    if (fs.existsSync(candidate)) return fs.realpathSync(path.dirname(candidate));
    if (dir === path.dirname(dir)) return null;
  }
}
/**
 * Runtime dependency closure of `names` as installed by the lockfile: dependencies, required
 * peers and the optional dependencies present for this platform. With `flat`, two versions of
 * one package fail instead of guessing a nested layout.
 */
export function closure(names, from, { flat = false } = {}) {
  const found = new Map();
  const queue = names.map((name) => ({ name, from, optional: false }));
  while (queue.length) {
    const { name, from, optional } = queue.shift();
    const dir = locate(name, from);
    if (!dir) {
      if (optional) continue;
      throw new Error(`${name} is not installed; run pnpm install --frozen-lockfile.`);
    }
    if (found.has(dir)) continue;
    const pkg = readJson(path.join(dir, 'package.json'));
    found.set(dir, { name, version: pkg.version, license: pkg.license ?? null, dir });
    const optionalPeers = pkg.peerDependenciesMeta ?? {};
    for (const dep of Object.keys(pkg.dependencies ?? {}))
      queue.push({ name: dep, from: dir, optional: false });
    for (const dep of Object.keys(pkg.optionalDependencies ?? {}))
      queue.push({ name: dep, from: dir, optional: true });
    for (const dep of Object.keys(pkg.peerDependencies ?? {}))
      if (!optionalPeers[dep]?.optional) queue.push({ name: dep, from: dir, optional: false });
  }
  const result = [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  if (flat)
    for (let i = 1; i < result.length; i++)
      if (result[i].name === result[i - 1].name)
        throw new Error(
          `Conflicting ${result[i].name} versions ${result[i - 1].version} and ${result[i].version}.`,
        );
  return result;
}

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true, dereference: true, preserveTimestamps: false });
}
const purl = (ecosystem, name, version) =>
  `pkg:${ecosystem}/${name.startsWith('@') ? '%40' + name.slice(1) : name}@${version}`;

/** Normal (shipped) Rust dependencies of the binary for this target. */
function rustComponents(target) {
  const meta = JSON.parse(
    run('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', target], {
      capture: true,
    }),
  );
  const packages = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const start = meta.packages.find((p) => p.name === product.name).id;
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id).deps)
      if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
  }
  seen.delete(start);
  return [...seen]
    .map((id) => packages.get(id))
    .map((p) => ({ name: p.name, version: p.version, license: p.license ?? null, eco: 'cargo' }));
}

function inventory(version, target, npm) {
  const component = ({ name, version, license, eco }) => ({
    type: 'library',
    name,
    version,
    purl: purl(eco, name, version),
    ...(license ? { licenses: [{ expression: license }] } : {}),
  });
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      component: {
        type: 'application',
        name: product.name,
        version,
        purl: purl('cargo', product.name, version),
      },
      properties: [
        { name: 'target', value: target },
        ...Object.entries(
          sourceProvenance(root, { requireClean: process.env.LENS_RELEASE_CLEAN === '1' }),
        ).map(([key, value]) => ({
          name: `source${key[0].toUpperCase()}${key.slice(1)}`,
          value: String(value),
        })),
      ],
    },
    components: [...rustComponents(target), ...npm.map((p) => ({ ...p, eco: 'npm' }))]
      .sort(
        (a, b) =>
          a.purl?.localeCompare(b.purl) || `${a.eco}${a.name}`.localeCompare(`${b.eco}${b.name}`),
      )
      .map(component),
  };
}

export function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = path.resolve(
    root,
    args.includes('--out') ? args[args.indexOf('--out') + 1] : 'target/package',
  );
  const target = /host: (\S+)/.exec(run('rustc', ['-vV'], { capture: true }))[1];
  if (!SUPPORTED.has(target))
    throw new Error(
      `${target} is not a validated release platform (${[...SUPPORTED].join(', ')}).`,
    );
  const version = readJson(path.join(root, 'package.json')).version;
  const crateVersion = /^version = "(.+)"/m.exec(
    fs.readFileSync(path.join(root, `crates/${product.name}/Cargo.toml`), 'utf8'),
  )[1];
  if (version !== crateVersion)
    throw new Error(`package.json ${version} and Cargo.toml ${crateVersion} versions differ.`);
  if (!args.includes('--skip-build')) {
    // Remap build-machine paths so the binary does not embed the builder's home directory.
    run('cargo', ['build', '--release', '--locked'], {
      env: releaseBuildEnv(root, os.homedir()),
    });
    run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['build:web']);
  }
  const name = `${product.name}-${version}-${target}`;
  const stage = path.join(out, name);
  fs.rmSync(stage, { recursive: true, force: true });
  const share = path.join(stage, 'share', product.name);
  copy(path.join(root, 'target/release', product.name), path.join(stage, 'bin', product.name));
  for (const [from, to] of product.share) copy(path.join(root, from), path.join(share, to));
  for (const [from, to] of product.docs) copy(path.join(root, from), path.join(stage, to));
  let npm = [];
  if (product.demo) {
    const demo = path.join(root, product.demo.from);
    for (const file of product.demo.files)
      copy(path.join(demo, file), path.join(share, 'demo', file));
    npm = closure(product.demo.packages, demo, { flat: true });
    for (const p of npm) copy(p.dir, path.join(share, 'demo/node_modules', p.name));
  }
  // Browser bundle dependencies are compiled into web/; list them for license review.
  const web = closure(Object.keys(readJson(path.join(root, 'package.json')).dependencies), root);
  const bom = inventory(
    version,
    target,
    [...npm, ...web].filter(
      (p, i, all) => all.findIndex((q) => q.name === p.name && q.version === p.version) === i,
    ),
  );
  fs.writeFileSync(path.join(stage, 'sbom.cdx.json'), JSON.stringify(bom, null, 2) + '\n');
  fs.copyFileSync(path.join(stage, 'sbom.cdx.json'), path.join(out, `${name}.cdx.json`));
  const archive = path.join(out, `${name}.tar.gz`);
  fs.rmSync(archive, { force: true });
  // COPYFILE_DISABLE stops macOS tar from adding AppleDouble (._*) metadata files.
  run('tar', ['-czf', archive, '-C', out, name], { env: { COPYFILE_DISABLE: '1' } });
  const sums = [archive, path.join(out, `${name}.cdx.json`)]
    .map((file) => `${sha256(file)}  ${path.basename(file)}`)
    .join('\n');
  fs.writeFileSync(path.join(out, `${name}.SHA256SUMS`), sums + '\n');
  const size = (fs.statSync(archive).size / 1024 / 1024).toFixed(1);
  console.log(
    `\n${path.relative(root, archive)} (${size} MiB, ${bom.components.length} inventoried components)\n${sums}`,
  );
}
