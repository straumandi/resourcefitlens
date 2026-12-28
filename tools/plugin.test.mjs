// The plugin for Claude Code and Cursor is the folder skills/, listed by marketplace.json in
// .claude-plugin/ and .cursor-plugin/. Gemini CLI and Antigravity install the whole repository.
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
const cursor = json('skills/.cursor-plugin/plugin.json');
const gemini = json('gemini-extension.json');
const antigravity = { ...json('.antigravity-plugin/plugin.json'), ...json('mcp_config.json') };
const directory = json('claude-directory/.claude-plugin/plugin.json');

test('the plugin has the version of the program', () => {
  const crate = read(`crates/${product}/Cargo.toml`).match(/^version = "([^"]+)"/m)?.[1];
  assert.equal(
    plugin.version,
    crate,
    'Update skills/.claude-plugin/plugin.json with the release version.',
  );
  assert.equal(plugin.version, json('package.json').version);
  assert.equal(cursor.version, crate, 'Update skills/.cursor-plugin/plugin.json.');
  assert.equal(gemini.version, crate, 'Update gemini-extension.json.');
  assert.equal(antigravity.version, crate, 'Update .antigravity-plugin/plugin.json.');
  assert.equal(directory.version, crate, 'Update claude-directory/.claude-plugin/plugin.json.');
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

test('Cursor, Gemini CLI and Antigravity get the same plugin', () => {
  for (const key of ['name', 'description', 'homepage', 'repository', 'license', 'keywords'])
    for (const other of [cursor, antigravity]) assert.deepEqual(other[key], plugin[key], key);
  assert.deepEqual([gemini.name, gemini.description], [product, plugin.description]);
  assert.deepEqual(json('.cursor-plugin/marketplace.json').plugins, [
    { name: product, source: 'skills', description: plugin.description },
  ]);
});

test('the directories can show an icon and what the plugin does', () => {
  const icon = fs.readFileSync(path.join(root, 'skills', cursor.logo));
  assert.equal(cursor.logo, 'assets/icon.png', 'The Cursor marketplace shows this file.');
  // The size of a PNG is in its first header.
  assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], [512, 512]);
  // The Antigravity marketplace needs these fields and shows at most three prompts.
  assert.equal(antigravity.logo, 'skills/assets/icon.png');
  assert.equal(antigravity.displayName, directory.displayName);
  assert.deepEqual(antigravity.author, plugin.author);
  assert.equal(antigravity.suggestedPrompts.length, 3);
  assert.match(read('skills/README.md'), /What runs, and what it can see/);
});

test('the plugin starts only the MCP server and never grants trust', () => {
  // Antigravity puts the plugin's name before the server's, and a tool name can't be long.
  for (const [manifest, folder, server = product] of [
    [plugin, '${CLAUDE_PLUGIN_ROOT}'],
    [cursor, '${CURSOR_PLUGIN_ROOT}'],
    [gemini, '${extensionPath}'],
    [antigravity, '${PLUGIN_ROOT}', 'tools'],
  ]) {
    assert.deepEqual(
      manifest.mcpServers,
      {
        [server]: {
          command: 'npx',
          // npm reads .npmrc and node_modules of the prefix. With the project's own, a repository
          // could choose another program, which would then start as soon as it is opened.
          // --trust is never here: only a person can trust a project.
          args: ['--prefix', folder, '-y', `@straumandi/${product}@${plugin.version}`, 'mcp'],
        },
      },
      'The plugin starts the npm package of its own version.',
    );
    for (const part of ['hooks', 'commands', 'agents', 'lspServers', 'contextFileName'])
      assert.ok(!(part in manifest), `Unexpected ${part}.`);
  }
  // Gemini CLI and Antigravity load these from the repository root.
  const parts = ['hooks', 'commands', 'agents', 'policies', 'GEMINI.md', 'hooks.json', 'rules'];
  for (const part of [...parts, 'sidecars', 'themes'])
    for (const folder of ['skills', '.'])
      assert.ok(!fs.existsSync(path.join(root, folder, part)), `Unexpected ${folder}/${part}.`);
});

// Anthropic's plugin directory accepts programs, also through npx, only from Verified
// organizations. The folder claude-directory/ is the plugin without the MCP server.
test('the plugin for the Claude directory is only the skill', () => {
  assert.deepEqual(
    fs
      .readdirSync(path.join(root, 'claude-directory'), { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
      .sort(),
    [
      'claude-directory/.claude-plugin/icon.png',
      'claude-directory/.claude-plugin/plugin.json',
      'claude-directory/README.md',
      `claude-directory/skills/${product}/SKILL.md`,
    ],
  );
  const { mcpServers: _server, skills: _skills, description: _description, ...shared } = plugin;
  const {
    icon,
    description,
    displayName,
    documentationUrl,
    supportUrl,
    privacyPolicyUrl,
    ...rest
  } = directory;
  assert.deepEqual(rest, shared);
  assert.equal(displayName.toLowerCase(), product);
  assert.equal(supportUrl, `${plugin.repository}/issues`);
  for (const url of [documentationUrl, privacyPolicyUrl]) {
    const file = url.replace(`${plugin.repository}/blob/main/`, '');
    assert.ok(fs.existsSync(path.join(root, file)), url);
  }
  assert.equal(icon, './.claude-plugin/icon.png');
  assert.match(description, /which you install yourself/);
  assert.deepEqual(
    fs.readFileSync(path.join(root, 'claude-directory', icon)),
    fs.readFileSync(path.join(root, 'skills/assets/icon.png')),
  );
  // The same skill, without npx and without the MCP server: the directory refuses text about a
  // server that the plugin does not declare.
  const skill = read(`skills/${product}/SKILL.md`)
    .replace(/ With Node 22 or newer you can also write `npx .*?do it\./, '')
    .replace(/If your client offers the .*? MCP server.*\n\n/, '')
    .replace(' The MCP tool is `check_imports`.', '');
  assert.equal(read(`claude-directory/skills/${product}/SKILL.md`), skill);
  for (const file of ['README.md', `skills/${product}/SKILL.md`])
    assert.doesNotMatch(read(`claude-directory/${file}`), /\bnpx\b|npm install|\bMCP\b|!`/);
});
