// Which folder the MCP server reads. Clients disagree: Claude Code names the project in a
// variable, others start the server in the project, and VS Code starts a server that was installed
// for all projects in the home folder and only tells it on request which folder is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const product = JSON.parse(await readFile('package.json', 'utf8')).name.replace('-workspace', '');
const bin = path.resolve(`target/debug/${product}`);
const { option, tool, input } = {
  rebuildlens: {
    option: '--root',
    tool: 'compare_builds',
    input: { before: 'here.json', after: 'here.json' },
  },
  modulelens: { option: '--project', tool: 'read_report', input: { path: 'here.json' } },
  resourcefitlens: { option: '--root', tool: 'check_plan', input: { path: 'here.json' } },
}[product];

/** Calls one tool; `open` are the folders the client reports, undefined if it can't. */
async function ask({ cwd, args = [], env = {}, open }) {
  const { CLAUDE_PROJECT_DIR: _, ...inherited } = process.env;
  const child = spawn(bin, ['mcp', ...args], { cwd, env: { ...inherited, ...env } });
  const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
  const send = (message) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  let asked = 0;
  try {
    send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: open ? { roots: {} } : {},
        clientInfo: { name: 'test', version: '1' },
      },
    });
    let buffer = '';
    for await (const chunk of child.stdout) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const message of lines.map((line) => JSON.parse(line))) {
        if (message.id === 1 && message.result) {
          send({ method: 'notifications/initialized' });
          send({ id: 2, method: 'tools/call', params: { name: tool, arguments: input } });
        } else if (message.method === 'roots/list') {
          asked += 1;
          if (open === 'error') send({ id: message.id, error: { code: -32603, message: 'no' } });
          else {
            const roots = open.map((folder) => ({ uri: pathToFileURL(folder).href }));
            send({ id: message.id, result: { roots } });
          }
        } else if (message.id === 2) {
          return { text: message.result.content[0].text, asked };
        }
      }
    }
    throw new Error('The server ended without an answer.');
  } finally {
    clearTimeout(timer);
    child.kill();
  }
}

test('the server reads the project, wherever the client starts it', async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), `${product}-folder-`)));
  const app = path.join(base, 'my app');
  const lib = path.join(base, 'lib');
  for (const folder of [app, lib]) await mkdir(folder);
  // The file exists only in the project. It is not valid evidence, so the answer is always an
  // error, and the text says whether the server found the file.
  await writeFile(path.join(app, 'here.json'), '{}');
  const missing = /here\.json could not be opened/;
  const finds = async (options, asked) => {
    const answer = await ask(options);
    assert.doesNotMatch(answer.text, missing);
    assert.doesNotMatch(answer.text, /Several folders/);
    assert.equal(answer.asked, asked);
  };
  try {
    await finds({ cwd: app }, 0);
    await finds({ cwd: base, args: [option, app] }, 0);
    await finds({ cwd: base, env: { CLAUDE_PROJECT_DIR: app } }, 0);
    await finds({ cwd: base, open: [app] }, 1);
    // A package of the open repository stays selected.
    await finds({ cwd: app, open: [base] }, 1);
    await finds({ cwd: app, open: 'error' }, 1);

    const several = await ask({ cwd: base, open: [app, lib] });
    assert.match(several.text, /Several folders are open/);

    // What the person chose is not replaced by what is open.
    const chosen = await ask({ cwd: base, args: [option, lib], open: [app] });
    assert.match(chosen.text, missing);
    assert.equal(chosen.asked, 0);

    if (product === 'modulelens') {
      // Trust was given for one folder, not for each one that is opened later.
      const trusted = await ask({ cwd: lib, args: ['--trust'], open: [app] });
      assert.match(trusted.text, missing);
      assert.equal(trusted.asked, 0);
    }
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
