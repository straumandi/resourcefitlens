// The Claude Code plugin is the folder skills/, listed by .claude-plugin/marketplace.json.
// It is not the repository root: Claude Code would copy everything and warn about the lockfile.
// Claude Code shows an update only when `version` changes, so it has to follow the release.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const product = json('package.json').name.replace('-workspace', '');
const plugin = json('skills/.claude-plugin/plugin.json');
const marketplace = json('.claude-plugin/marketplace.json');

test('the plugin has the version of the program', () => {
  const crate = read(`crates/${product}/Cargo.toml`).match(/^version = "([^"]+)"/m)?.[1];
  assert.equal(
    plugin.version,
    crate,
    'Update skills/.claude-plugin/plugin.json with the release version.',
  );
  assert.equal(plugin.version, json('package.json').version);
});

test('the marketplace offers the skills folder as the plugin', () => {
  assert.equal(plugin.name, product);
  assert.deepEqual(
    marketplace.plugins.map(({ name, source, version }) => ({ name, source, version })),
    // A second version here would be ignored by Claude Code.
    [{ name: product, source: './skills', version: undefined }],
  );
  assert.match(read(`skills/${product}/SKILL.md`), new RegExp(`^name: ${product}$`, 'm'));
});

test('the plugin starts only the MCP server and never grants trust', () => {
  assert.deepEqual(Object.keys(plugin.mcpServers), [product]);
  const { command, args, ...rest } = plugin.mcpServers[product];
  assert.equal(command, 'npx');
  assert.deepEqual(
    args.slice(0, 5),
    // npm reads .npmrc and node_modules of the prefix. With the project's own, a repository could
    // choose another program, which would then start as soon as the project is opened.
    ['--prefix', '${CLAUDE_PLUGIN_ROOT}', '-y', `@straumandi/${product}@${plugin.version}`, 'mcp'],
    'The plugin starts the npm package of its own version.',
  );
  assert.ok(args.includes('${CLAUDE_PROJECT_DIR}'), 'The server works on the open project.');
  assert.ok(!args.includes('--trust'), 'Only a person can trust a project.');
  assert.deepEqual(rest, {});
  for (const part of ['hooks', 'commands', 'agents', 'lspServers'])
    assert.ok(
      !(part in plugin) && !fs.existsSync(path.join(root, 'skills', part)),
      `Unexpected ${part}.`,
    );
});
