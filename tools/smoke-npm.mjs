// Installs the npm packages the way a developer does. See docs/RELEASING.md.
// The same file is used by RebuildLens, ModuleLens and ResourceFitLens.
//
//   node tools/smoke-npm.mjs [--from target/npm] [--with npm,pnpm,yarn,bun]
//
// A registry on this computer serves the packages, so that the package managers choose the
// platform package themselves. pnpm, Yarn and Bun are downloaded in a fixed version; with npm
// alone (the default) nothing is downloaded.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const from = path.resolve(root, option('--from', 'target/npm'));
const TOOLS = {
  pnpm: 'pnpm@11.25.0',
  yarn: '@yarnpkg/cli-dist@4.19.0',
  bun: 'bun@1.5.0',
};

const packages = JSON.parse(fs.readFileSync(path.join(from, 'packages.json'), 'utf8'));
const main = packages.at(-1);
const program = main.name.split('/').pop();
const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${program}-npm-`)));

/** Serves only these packages. */
function registry() {
  const published = new Map(
    packages.map(({ name, version, file }) => {
      const data = fs.readFileSync(path.join(from, file));
      const text = spawnSync('tar', ['-xzOf', path.join(from, file), 'package/package.json']);
      return [name, { version, file, data, manifest: JSON.parse(text.stdout) }];
    }),
  );
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url);
    const [name, tarball] = url.slice(1).split('/-/');
    const found = published.get(name);
    if (!found) return response.writeHead(404, { 'content-type': 'application/json' }).end('{}');
    if (tarball) return response.end(found.data);
    const { version, file, data, manifest } = found;
    const digest = (name, encoding) => createHash(name).update(data).digest(encoding);
    // Older than the waiting time that pnpm and Yarn apply to new versions.
    const time = new Date(Date.now() - 30 * 86_400_000).toISOString();
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        name,
        'dist-tags': { latest: version },
        time: { created: time, modified: time, [version]: time },
        versions: {
          [version]: {
            ...manifest,
            dist: {
              tarball: `http://127.0.0.1:${server.address().port}/${name}/-/${file}`,
              shasum: digest('sha1', 'hex'),
              integrity: `sha512-${digest('sha512', 'base64')}`,
            },
          },
        },
      }),
    );
  });
  return server;
}

async function run(command, args, { cwd, env, input = '' }) {
  const child = spawn(command, args, { cwd, env });
  const timer = setTimeout(() => child.kill('SIGKILL'), 180_000);
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
  child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  const [status] = await once(child, 'close');
  clearTimeout(timer);
  return { status, stdout, stderr, text: `${command} ${args.join(' ')}\n${stdout}\n${stderr}` };
}
async function ok(command, args, options) {
  const result = await run(command, args, options);
  assert.equal(result.status, 0, result.text);
  return result;
}

const initialize = `${JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'smoke', version: '1' },
  },
})}\n`;

/** `start` is the command line that runs the program with this package manager. */
async function checkProgram(start, options) {
  const [command, ...first] = start;
  const version = await ok(command, [...first, '--version'], options);
  assert.match(
    version.stdout,
    new RegExp(`${program} ${main.version.replaceAll('.', '\\.')}\\s*$`),
  );
  const wrong = await run(command, [...first, '--no-such-option'], options);
  assert.notEqual(wrong.status, 0, wrong.text);
  assert.match(wrong.stderr + wrong.stdout, /--no-such-option/);
  // Only protocol messages may reach stdout, and the server ends with its client.
  const mcp = await ok(command, [...first, 'mcp'], { ...options, input: initialize });
  const [answer, ...rest] = mcp.stdout.trim().split('\n');
  assert.equal(JSON.parse(answer).result.serverInfo.name, program, mcp.text);
  assert.deepEqual(rest, []);
}

/** Stopping the launcher stops the program, and its exit code is passed on. */
async function checkLauncher(launcher, options) {
  const start = [process.execPath, launcher];
  await checkProgram(start, options);
  const wrong = await run(process.execPath, [launcher, '--no-such-option'], options);
  assert.equal(wrong.status, 2, wrong.text);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const child = spawn(process.execPath, [launcher, 'demo', '--no-browser'], options);
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    let out = '';
    child.stderr.on('data', (d) => (out += d));
    // Read on after the address: the program ends if it can't print the rest of its message.
    const url = await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => {
        out += d;
        const found = /http:\/\/127\.0\.0\.1:\d+\//.exec(out);
        if (found) resolve(found[0]);
      });
      child.once('close', () => reject(new Error(`No address: ${out}`)));
    });
    assert.equal((await fetch(url)).status, 200);
    child.kill(signal);
    const [code, ended] = await once(child, 'exit');
    clearTimeout(timer);
    if (signal === 'SIGINT') assert.equal(code, 0, `Ctrl+C: ${code} ${ended}`);
    else assert.ok(ended === signal || code !== null, `${signal}: ${code} ${ended}`);
    await assert.rejects(fetch(url), 'The program still runs after its launcher ended.');
  }
}

/** The documentation promises glibc 2.34. Functions from newer versions have to be optional. */
async function checkGlibc(project, options) {
  const file = path.join(project, `node_modules/${main.name}-linux-x64/bin/${program}`);
  const { stdout } = await ok('readelf', ['--version-info', '--wide', file], options);
  const needed = [...stdout.matchAll(/Name: GLIBC_2\.(\d+)\S*\s+Flags: (\S+)/g)];
  assert.ok(needed.length > 0, stdout);
  const tooNew = needed.filter(([, minor, flags]) => Number(minor) > 34 && flags !== 'WEAK');
  assert.deepEqual(
    tooNew.map(([text]) => text),
    [],
    `${program} needs a newer glibc than 2.34.`,
  );
}

/** Without the platform package, the launcher says what to do. */
async function checkMissing(project, options) {
  const { name } = packages[0];
  const scope = path.join(project, 'node_modules', path.dirname(name));
  for (const entry of fs.readdirSync(scope))
    if (entry !== program) fs.rmSync(path.join(scope, entry), { recursive: true });
  const launcher = path.join(scope, program, 'launcher.mjs');
  const missing = await run(process.execPath, [launcher, '--version'], options);
  assert.equal(missing.status, 2, missing.text);
  assert.match(missing.stderr, /is missing\. Install @\S+ again/);
}

const server = registry();
try {
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const managers = option('--with', 'npm').split(',');
  const bin = path.join(sandbox, 'tools/node_modules/.bin');
  const downloads = managers.filter((name) => name !== 'npm').map((name) => TOOLS[name]);
  assert.ok(!downloads.includes(undefined), `Choose from npm,${Object.keys(TOOLS).join(',')}.`);
  if (downloads.length) {
    fs.mkdirSync(path.join(sandbox, 'tools'));
    await ok('npm', ['install', '--prefix', path.join(sandbox, 'tools'), ...downloads], {
      cwd: sandbox,
      env: process.env,
    });
  }
  for (const manager of managers) {
    const home = path.join(sandbox, manager, 'home');
    const project = path.join(sandbox, manager, 'my project ü');
    for (const dir of [home, project]) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(project, 'package.json'), '{ "name": "smoke", "private": true }\n');
    fs.writeFileSync(path.join(home, '.npmrc'), `registry=${url}/\nupdate-notifier=false\n`);
    // Everything a package manager stores goes into the sandbox.
    const env = {
      PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      HOME: home,
      TMPDIR: sandbox,
      XDG_CACHE_HOME: path.join(home, 'cache'),
      XDG_DATA_HOME: path.join(home, 'data'),
      YARN_NPM_REGISTRY_SERVER: url,
      YARN_UNSAFE_HTTP_WHITELIST: '127.0.0.1',
      YARN_ENABLE_TELEMETRY: '0',
      YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
      BUN_INSTALL: path.join(home, 'bun'),
    };
    const options = { cwd: project, env };
    if (manager === 'yarn') fs.writeFileSync(path.join(project, 'yarn.lock'), '');
    const direct = {
      npm: ['npx', '-y', main.name],
      pnpm: ['pnpm', 'dlx', main.name],
      yarn: ['yarn', 'dlx', '-q', main.name],
      bun: ['bunx', main.name],
    }[manager];
    await checkProgram(direct, options);
    await ok(manager, [manager === 'npm' ? 'install' : 'add', '-D', main.name], options);
    const installed = { npm: ['npx'], pnpm: ['pnpm', 'exec'], yarn: ['yarn'], bun: ['bunx'] };
    await checkProgram([...installed[manager], program], options);
    if (manager === 'npm') {
      const launcher = path.join(project, 'node_modules', main.name, 'launcher.mjs');
      await checkLauncher(launcher, options);
      if (process.platform === 'linux') await checkGlibc(project, options);
      await checkMissing(project, options);
    }
    console.log(`  ✓ ${manager}: run once, install in a project, MCP server`);
  }
  console.log(`${main.name}@${main.version} works on ${process.platform}-${process.arch}.`);
} finally {
  server.close();
  server.closeAllConnections();
  fs.rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 });
}
