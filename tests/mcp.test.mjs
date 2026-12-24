// The MCP server as an agent's client sees it, and the matching short CLI answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { CURRENT, connect } from './support/mcp.mjs';

const bin = path.resolve('target/debug/resourcefitlens');
const plan = JSON.parse(fs.readFileSync('fixtures/resourcefitlens.plan.json', 'utf8'));
const { requestPath: _, ...scripted } = plan;
const schemaErrors = (schema, value) => {
  // Strict like the official SDKs: an unknown keyword or number format is an error here.
  const ajv = new Ajv2020({ strict: true, strictRequired: false, allowUnionTypes: true });
  return ajv.validate(schema, value) ? null : ajv.errorsText();
};
function project() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'resourcefitlens mcp ')));
  const root = path.join(base, 'app');
  fs.mkdirSync(root);
  fs.copyFileSync('fixtures/illustrative.json', path.join(root, 'evidence.json'));
  const put = (name, value) =>
    fs.writeFileSync(
      path.join(root, name),
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  put('plan.json', plan);
  put('scripted.json', { ...scripted, workload: { script: 'load.js' } });
  put('load.js', fs.readFileSync('fixtures/workloads/checkout.js', 'utf8'));
  return { base, root, put, remove: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('an agent checks a plan and reads the evidence on both protocol revisions', async () => {
  const p = project();
  try {
    for (const current of [false, true]) {
      // Neither tool may need Docker, Node or anything else on PATH.
      const client = connect(bin, ['--root', p.root], { current, env: { PATH: p.base } });
      if (current) {
        const { result } = await client.request('server/discover');
        assert.ok(result.supportedVersions.includes(CURRENT));
        assert.match(result.instructions, /never add it without their agreement/);
      } else {
        const info = await client.initialize();
        assert.equal(info.serverInfo.name, 'resourcefitlens');
        assert.match(info.instructions, /never add it without their agreement/);
      }
      const { tools } = (await client.request('tools/list')).result;
      // Some clients cannot read a list of types, such as ["string", "null"].
      assert.doesNotMatch(JSON.stringify(tools), /"type":\[|"default":null/);
      const named = Object.fromEntries(tools.map((t) => [t.name, t]));
      assert.deepEqual(Object.keys(named).sort(), ['check_plan', 'compare_releases']);
      for (const tool of tools) {
        assert.equal(tool.annotations.readOnlyHint, true, tool.name);
        assert.equal(tool.annotations.openWorldHint, false, tool.name);
      }
      const ask = async (name, args) => {
        assert.equal(schemaErrors(named[name].inputSchema, args), null);
        const answer = await client.call(name, args);
        assert.ok(!answer.isError, JSON.stringify(answer));
        assert.equal(schemaErrors(named[name].outputSchema, answer.structuredContent), null);
        // Clients without structured output read the same answer as text.
        assert.deepEqual(JSON.parse(answer.content[0].text), answer.structuredContent);
        return answer.structuredContent;
      };
      const saved = await ask('check_plan', { path: 'plan.json' });
      assert.deepEqual([saved.trials, saved.loadSeconds], [6, 72]);
      assert.deepEqual(await ask('check_plan', { plan }), saved, 'a draft gets the same answer');
      const script = await ask('check_plan', { path: 'scripted.json' });
      assert.equal(script.script.name, 'load.js');
      const short = await ask('check_plan', { plan: { ...plan, durationSeconds: 2 } });
      assert.match(short.advice.join(), /durationSeconds is 2/);

      const all = await ask('compare_releases', { path: 'evidence.json' });
      assert.equal(all.verdict, 'regression');
      assert.equal(all.budgets[0].outcome, 'regression');
      assert.ok(all.budgets[0].candidate.oomKills > 0);
      assert.match(all.limits[0], /not benchmark measurements/);
      assert.ok(!('trials' in all));
      assert.equal(all.budgets.length, 6, 'every tested budget is listed');
      const stable = all.budgets.filter((b) => b.outcome === 'stable');
      assert.ok(stable.length > 0);
      for (const b of stable) {
        assert.ok(!('baseline' in b) && b.memoryMiB > 0 && b.cpu > 0, JSON.stringify(b));
        assert.ok(b.baselineP95Ms > 0 && b.candidateP95Ms > 0, JSON.stringify(b));
      }
      const full = await ask('compare_releases', {
        path: 'evidence.json',
        budget: stable[0].budget,
      });
      assert.equal(full.budgets[0].candidate.outcome, 'pass');
      const { budget } = all.budgets[0];
      const one = await ask('compare_releases', { path: 'evidence.json', budget });
      assert.deepEqual([one.budgets.length, one.trials.length], [1, 6]);
      assert.deepEqual(await client.close(), { code: 0, stray: [] });
    }
  } finally {
    p.remove();
  }
});

test('the tool list and the answers stay small', async () => {
  const p = project();
  try {
    const client = connect(bin, ['--root', p.root]);
    await client.initialize();
    const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
    const answer = async (...call) => (await client.call(...call)).structuredContent;
    for (const [what, size, limit] of [
      ['tools/list', bytes((await client.request('tools/list')).result.tools), 11_300],
      [
        'compare_releases',
        bytes(await answer('compare_releases', { path: 'evidence.json' })),
        3_800,
      ],
      ['check_plan', bytes(await answer('check_plan', { path: 'plan.json' })), 650],
    ]) {
      assert.ok(
        size <= limit,
        `${what} is ${size} bytes, the limit is ${limit}. Shorten it, or raise the limit and give the reason in the pull request.`,
      );
    }
    await client.close();
  } finally {
    p.remove();
  }
});

test('refused calls stay inside the project and name the reason', async () => {
  const p = project();
  try {
    fs.copyFileSync('fixtures/illustrative.json', path.join(p.base, 'outside.json'));
    fs.symlinkSync(path.join(p.base, 'outside.json'), path.join(p.root, 'link.json'));
    p.put('broken.json', 'TOKEN=do-not-repeat');
    p.put('escape.json', { ...scripted, workload: { script: '../outside.json' } });
    if (process.platform !== 'win32') execFileSync('mkfifo', [path.join(p.root, 'pipe.json')]);
    const client = connect(bin, ['--root', p.root]);
    await client.initialize();
    const outside = path.join(p.base, 'outside.json');
    for (const [name, args, reason] of [
      ['compare_releases', { path: '../outside.json' }, /outside the project/],
      ['compare_releases', { path: outside }, /outside the project/],
      ['compare_releases', { path: 'link.json' }, /outside the project/],
      ['compare_releases', { path: 'pipe.json' }, /not a regular file/],
      ['compare_releases', { path: 'missing.json' }, /could not be opened/],
      ['compare_releases', { path: 'broken.json' }, /is not JSON/],
      ['compare_releases', { path: 'plan.json' }, /not usable experiment evidence/],
      ['compare_releases', { path: 'evidence.json', budget: 'nope' }, /has no budget "nope"/],
      ['check_plan', { path: '../outside.json' }, /outside the project/],
      ['check_plan', { path: 'evidence.json' }, /not a valid plan/],
      ['check_plan', { path: 'escape.json' }, /relative path inside the plan's folder/],
      ['check_plan', { plan: { ...scripted, workload: { script: 'load.js' } } }, /`path`/],
      ['check_plan', { plan: { ...plan, port: 0 } }, /Invalid port/],
      ['check_plan', { plan: { ...plan, trust: true } }, /unknown field/],
      ['check_plan', { path: 'plan.json', plan }, /either `path` or `plan`/],
      ['check_plan', {}, /either `path` or `plan`/],
    ]) {
      const label = JSON.stringify([name, args]);
      const result = await client.call(name, args);
      assert.equal(result.isError, true, label);
      const text = result.content[0].text;
      assert.match(text, reason, label);
      assert.ok(!text.includes('do-not-repeat') && !text.includes(p.root), text);
    }
    client.raw('this is not JSON\n');
    const after = await client.call('check_plan', { plan });
    assert.ok(!after.isError, 'still serving after a bad line');
    assert.equal((await client.close()).code, 0);
  } finally {
    p.remove();
  }
});

test('compare --brief gives the same answer and keeps the exit code of the verdict', async () => {
  const p = project();
  try {
    const run = (...args) => spawnSync(bin, args, { cwd: p.root, encoding: 'utf8' });
    const short = run('compare', 'evidence.json', '--brief');
    assert.equal(short.status, 1, short.stderr);
    const schema = JSON.parse(run('schema', '--contract', 'brief').stdout);
    assert.equal(schemaErrors(schema, JSON.parse(short.stdout)), null);
    const client = connect(bin, ['--root', p.root]);
    await client.initialize();
    const budget = JSON.parse(short.stdout).budgets[0].budget;
    const one = run('compare', 'evidence.json', '--brief', '--budget', budget);
    for (const [args, cli] of [
      [{}, short],
      [{ budget }, one],
    ]) {
      const answer = await client.call('compare_releases', { path: 'evidence.json', ...args });
      assert.deepEqual(answer.structuredContent, JSON.parse(cli.stdout));
    }
    await client.close();

    const unknown = run(
      ...['compare', 'evidence.json', '--brief', '--budget', 'nope', '--output', 'report.json'],
    );
    assert.equal(unknown.status, 2);
    assert.equal(unknown.stdout, '');
    assert.ok(!fs.existsSync(path.join(p.root, 'report.json')), 'nothing was saved');
    assert.equal(run('compare', 'evidence.json', '--brief', '--json').status, 2);
    assert.equal(run('compare', 'evidence.json', '--budget', budget).status, 2);
    const missing = run('mcp', '--root', 'nowhere');
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /nowhere could not be opened/);
  } finally {
    p.remove();
  }
});

test('every command and option in the agent documentation exists', () => {
  const help = new Map();
  const options = (command) => {
    if (!help.has(command)) {
      const result = spawnSync(bin, [command, '--help'], { encoding: 'utf8' });
      assert.equal(result.status, 0, `resourcefitlens ${command} is documented but does not exist`);
      help.set(command, result.stdout);
    }
    return help.get(command);
  };
  let checked = 0;
  for (const file of ['skills/resourcefitlens/SKILL.md', 'docs/MCP.md', 'README.md']) {
    const text = fs.readFileSync(file, 'utf8').replaceAll('\\\n', ' ');
    for (const [, command, rest] of text.matchAll(/\bresourcefitlens ([a-z]+)\b([^\n`]*)/g)) {
      // Only lines that are written as commands: in a code block or in backticks.
      const line = `resourcefitlens ${command}${rest}`;
      if (!text.includes(`\`${line}`) && !text.includes(`\n${line}`)) continue;
      const known = options(command);
      for (const [option] of rest.split(/#(?= )/)[0].matchAll(/--[a-z][a-z-]*/g)) {
        assert.ok(known.includes(option), `${file}: ${line}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 5, 'the documentation still contains commands to check');
});
