// Adversarial checks for the trust boundaries in docs/engineering/THREAT_MODEL.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, copyFile, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { validateApiError, validateReport } from '../packages/contracts/generated/validators.js';
import { session } from './support/session.mjs';

const bin = path.resolve('target/debug/resourcefitlens');
const fixture = async () => JSON.parse(await readFile('fixtures/illustrative.json', 'utf8'));
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors) + ' ' + JSON.stringify(body));
  return body;
};
// Each rejection must be a contract-shaped JSON error the browser can display.
async function rejects(response, status, pattern) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  const body = valid(validateApiError, await response.json());
  if (pattern) assert.match(body.error, pattern);
}
// Control characters other than tab/newline, and Unicode bidirectional overrides.
const unsafeText = (text) =>
  [...text].some((c) => {
    const n = c.codePointAt(0) ?? 0;
    return (
      (n < 32 && n !== 9 && n !== 10) ||
      n === 127 ||
      (n >= 0x202a && n <= 0x202e) ||
      (n >= 0x2066 && n <= 0x2069)
    );
  });

test('credentials, cross-site requests and malformed evidence are rejected as API errors', async () => {
  const s = await session();
  const url = new URL(s.url);
  const token = url.hash.slice('#session='.length);
  const api = (route, options = {}) =>
    fetch(url.origin + '/api' + route, {
      ...options,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
  try {
    const sameLength = token.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a'));
    await rejects(
      await api('/report', { headers: { Authorization: 'Bearer ' + sameLength } }),
      401,
    );
    await rejects(await api('/report', { headers: { Authorization: token } }), 401);
    for (const site of ['cross-site', 'same-site']) {
      await rejects(await api('/report', { headers: { 'Sec-Fetch-Site': site } }), 403);
    }
    const sibling = url.origin.replace(/:(\d+)$/, (_, p) => ':' + (Number(p) + 1));
    for (const origin of [sibling, 'null']) {
      await rejects(await api('/report', { headers: { Origin: origin } }), 403);
    }
    assert.equal(
      (await api('/report', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status,
      200,
    );

    await rejects(
      await api('/compare', { method: 'POST', body: '{"trials":' }),
      400,
      /not valid JSON/,
    );
    await rejects(
      await api('/compare', {
        method: 'POST',
        body: JSON.stringify(await fixture()),
        headers: { 'Content-Type': 'text/plain' },
      }),
      415,
    );
    await rejects(
      await api('/compare', { method: 'POST', body: 'x'.repeat(8 * 1024 * 1024 + 1) }),
      413,
      /8 MiB/,
    );
    const long = await fixture();
    long.name = 'x'.repeat(1025);
    await rejects(
      await api('/compare', { method: 'POST', body: JSON.stringify(long) }),
      422,
      /`name` exceeds 1024/,
    );
    const shell = await fixture();
    shell.command = 'rm -rf ~';
    await rejects(
      await api('/compare', { method: 'POST', body: JSON.stringify(shell) }),
      422,
      /unknown field/,
    );
    const oversizedKey = await fixture();
    oversizedKey['𝒳'.repeat(5000)] = true;
    await rejects(
      await api('/compare', { method: 'POST', body: JSON.stringify(oversizedKey) }),
      422,
      /unknown field/,
    );
    // Imported markup stays inert data: it is returned as text for the escaped UI to render.
    const markup = await fixture();
    markup.name = '<img src=x onerror=alert(1)>';
    const analyzed = valid(
      validateReport,
      await (await api('/compare', { method: 'POST', body: JSON.stringify(markup) })).json(),
    );
    assert.equal(analyzed.experiment.name, markup.name);

    for (const route of ['/api/report', '/']) {
      const response = await fetch(url.origin + route, {
        headers: { Authorization: 'Bearer ' + token },
      });
      assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal((await response.text()).includes(token), false);
    }
  } finally {
    await s.close();
  }
});

test('terminal output strips control sequences and bidirectional overrides from evidence', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-term-'));
  try {
    const data = await fixture();
    data.name = '\u001b]0;pwned\u0007Checkout' + String.fromCodePoint(0x202e) + 'gpj.exe';
    data.source = '\u001b[2Jillustrative sample';
    const input = path.join(dir, 'bundle.json');
    await writeFile(input, JSON.stringify(data));
    const result = spawnSync(bin, ['compare', input], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    assert.ok([0, 1, 2].includes(result.status ?? -1), result.stderr);
    assert.match(result.stdout, /Checkoutgpj\.exe/);
    assert.equal(unsafeText(result.stdout), false);
    assert.equal(unsafeText(result.stderr), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('exports and runner files refuse to follow or replace planted paths', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-files-'));
  try {
    const victim = path.join(dir, 'victim.txt');
    await writeFile(victim, 'keep');
    const input = path.join(dir, 'bundle.json');
    await writeFile(input, JSON.stringify(await fixture()));
    const link = path.join(dir, 'report.json');
    await symlink(victim, link);
    const exported = spawnSync(bin, ['compare', input, '--output', link], { encoding: 'utf8' });
    assert.equal(exported.status, 2);
    assert.equal(await readFile(victim, 'utf8'), 'keep');

    const executable = path.join(dir, 'docker');
    await copyFile('tests/fake-docker.mjs', executable);
    await chmod(executable, 0o755);
    const env = {
      ...process.env,
      PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      RESOURCEFITLENS_FAKE_STATE: path.join(dir, 'state.json'),
    };
    const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
    Object.assign(plan, { repetitions: 1, warmupSeconds: 0, durationSeconds: 1 });
    plan.policy.minValidTrials = 1;
    const config = path.join(dir, 'plan.json');
    await writeFile(config, JSON.stringify(plan));
    // Planted symlinks must not redirect the runner's writes: ledger temporaries use fresh
    // unpredictable names with create_new, and an existing checkpoint path stops the run.
    await symlink(victim, path.join(dir, 'experiment.owned.tmp'));
    await symlink(victim, path.join(dir, 'experiment.partial.json'));
    const run = spawnSync(
      bin,
      ['run', config, '--output', path.join(dir, 'experiment.json'), '--trust'],
      {
        env,
        encoding: 'utf8',
        timeout: 30000,
      },
    );
    assert.equal(run.status, 2);
    assert.match(run.stderr, /already exists/);
    assert.equal(await readFile(victim, 'utf8'), 'keep');

    const hostile = { ...plan, name: 'release\u001b[2J' };
    await writeFile(config, JSON.stringify(hostile));
    const planned = spawnSync(bin, ['plan', config], { env, encoding: 'utf8' });
    assert.equal(planned.status, 2);
    assert.match(planned.stderr, /without control characters/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runner diagnostics redact secrets and the home directory', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-redact-'));
  try {
    const executable = path.join(dir, 'docker');
    await copyFile('tests/fake-docker.mjs', executable);
    await chmod(executable, 0o755);
    const secret = 'rfl-test-' + 'z'.repeat(24);
    const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
    Object.assign(plan, { repetitions: 1, warmupSeconds: 0, durationSeconds: 1 });
    plan.policy.minValidTrials = 1;
    const config = path.join(dir, 'plan.json');
    await writeFile(config, JSON.stringify(plan));
    const out = path.join(dir, 'partial.json');
    const failure = spawnSync(bin, ['run', config, '--output', out, '--trust'], {
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
        RESOURCEFITLENS_FAKE_STATE: path.join(dir, 'state.json'),
        RESOURCEFITLENS_FAKE_FAIL: 'measure',
        RESOURCEFITLENS_FAKE_STDERR: `open ${homedir()}/.docker/config.json: token ${secret}`,
        REGISTRY_AUTH_TOKEN: secret,
      },
    });
    assert.equal(failure.status, 2, failure.stderr);
    const evidence = await readFile(out, 'utf8');
    assert.match(evidence, /~\/\.docker\/config\.json: token \[redacted\]/);
    assert.equal(evidence.includes(secret), false);
    assert.equal(evidence.includes(homedir()), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('unavailable Docker and missing UI assets fail with actionable messages', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-unavailable-'));
  try {
    const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
    const config = path.join(dir, 'plan.json');
    await writeFile(config, JSON.stringify(plan));
    const run = spawnSync(bin, ['run', config, '--output', path.join(dir, 'out.json'), '--trust'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: path.join(dir, 'no-docker') },
    });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /Docker CLI unavailable/);
    assert.equal(existsSync(path.join(dir, 'out.json')), false);
    const bundle = path.join(dir, 'bundle.json');
    await writeFile(bundle, JSON.stringify(await fixture()));
    const open = spawnSync(bin, ['compare', bundle, '--open', '--no-browser'], {
      encoding: 'utf8',
      timeout: 10000,
      env: { ...process.env, APP_ASSETS: dir },
    });
    assert.equal(open.status, 2);
    assert.match(open.stderr, /Build the UI first: pnpm build:web/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
