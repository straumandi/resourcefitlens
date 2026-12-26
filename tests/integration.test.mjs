import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { validateApiError, validateReport } from '../packages/contracts/generated/validators.js';
// Every real response must satisfy the generated browser contract before the UI may use it.
const valid = (validator, body) => {
  assert.ok(validator(body), JSON.stringify(validator.errors));
  return body;
};
const bin = path.resolve('target/debug/resourcefitlens');
async function session() {
  const child = spawn(bin, ['demo', '--no-browser'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let errors = '';
  child.stderr.on('data', (data) => {
    errors = (errors + data).slice(-16384);
  });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGINT');
      reject(new Error(`Session did not start: ${errors}`));
    }, 15000);
    child.stdout.on('data', (data) => {
      output += data;
      const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Session stopped (${code}): ${output}\n${errors}`));
    });
  });
  return {
    child,
    url: new URL(url),
    close: () =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill('SIGINT');
      }),
  };
}
test('authenticated local API analyzes evidence and rejects cross-origin imports', async () => {
  const s = await session();
  const origin = s.url.origin;
  const headers = { Authorization: `Bearer ${s.url.hash.slice(9)}` };
  try {
    const unauthorized = await fetch(origin + '/api/report');
    assert.equal(unauthorized.status, 401);
    valid(validateApiError, await unauthorized.json());
    assert.equal(
      (
        await fetch(origin + '/api/report', {
          headers: { ...headers, Origin: 'https://example.com' },
        })
      ).status,
      403,
    );
    const { request } = await import('node:http');
    const invalidHost = await new Promise((resolve, reject) => {
      const req = request(
        origin + '/api/report',
        { headers: { ...headers, Host: 'evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(invalidHost, 403);
    const current = await fetch(origin + '/api/report', { headers });
    assert.equal(current.status, 200);
    const report = valid(validateReport, await current.json());
    assert.equal(report.product, 'ResourceFitLens');
    assert.ok(!JSON.stringify(report).includes(s.url.hash.slice(9)));
    assert.match(current.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const payload = JSON.parse(await readFile('fixtures/illustrative.json', 'utf8'));
    const comparison = await fetch(origin + '/api/compare', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(comparison.status, 200);
    const analyzed = valid(validateReport, await comparison.json());
    assert.ok(analyzed.cells.some((c) => c.outcome === 'regression'));
    assert.ok(analyzed.cells.some((c) => c.outcome === 'stable'));
    const compare = (body) =>
      fetch(origin + '/api/compare', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    for (const [body, message] of [
      [{}, /missing field/],
      [{ ...payload, schemaVersion: 2 }, /unsupported experiment schema version 2/],
      [{ ...payload, trials: [{ ...payload.trials[0], cpuSeconds: 1 }] }, /unknown field/],
      [{ ...payload, trials: [{ ...payload.trials[0], variant: 'canary' }] }, /unknown variant/],
    ]) {
      const rejected = await compare(body);
      assert.equal(rejected.status, 422);
      assert.match(valid(validateApiError, await rejected.json()).error, message);
    }
    assert.equal(
      (
        await fetch(origin + '/api/compare', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: 'x'.repeat(8 * 1024 * 1024 + 1),
        })
      ).status,
      413,
    );
  } finally {
    await s.close();
  }
});
test('portable export escapes imported markup and refuses accidental overwrite', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-test-'));
  try {
    const data = JSON.parse(await readFile('fixtures/illustrative.json', 'utf8'));
    data.name = '<script>bad()</script>';
    const input = path.join(dir, 'experiment.json');
    await writeFile(input, JSON.stringify(data));
    const out = path.join(dir, 'report.html');
    const result = spawnSync(bin, ['compare', input, '--output', out, '--html'], {
      encoding: 'utf8',
    });
    assert.ok([0, 1].includes(result.status), result.stderr);
    const html = await readFile(out, 'utf8');
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('<script>'));
    assert.match(html, /No external resources/);
    const second = spawnSync(bin, ['compare', input, '--output', out, '--html'], {
      encoding: 'utf8',
    });
    assert.equal(second.status, 2);
    // First-use review: name the file and the fix instead of a raw OS error.
    assert.match(
      second.stderr,
      /already exists\. Existing files are never replaced; choose a new --output path/,
    );
    assert.doesNotMatch(second.stderr, /os error/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('concurrent fake Docker stats readers never observe an incomplete state publication', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-state-publication-'));
  const state = path.join(dir, 'state.json');
  const paused = state + '.paused';
  const resume = state + '.resume';
  const { existsSync } = await import('node:fs');
  const original = { containers: { target: {} }, networks: {}, calls: [] };
  await writeFile(state, JSON.stringify(original));
  // Widen the state-write window in this writer only. A published file must remain readable
  // even while a write is incomplete; no reader retries or timing assumptions mask failures.
  const hook = path.join(dir, 'pause-write.cjs');
  await writeFile(
    hook,
    `
    const fs = require('node:fs');
    const write = fs.writeFileSync;
    const state = process.env.RESOURCEFITLENS_FAKE_STATE;
    fs.writeFileSync = function(file, data, ...options) {
      if (String(file).startsWith(state)) {
        write(file, '', ...options);
        write(state + '.paused', '');
        const deadline = Date.now() + 5000;
        while (!fs.existsSync(state + '.resume')) {
          if (Date.now() >= deadline) throw new Error('State writer was not resumed');
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        }
      }
      return write(file, data, ...options);
    };
    require('node:module').syncBuiltinESMExports();
  `,
  );
  const env = { ...process.env, RESOURCEFITLENS_FAKE_STATE: state };
  const fake = path.resolve('tests/fake-docker.mjs');
  const writer = spawn(process.execPath, ['--require', hook, fake, 'info'], { env });
  const exited = new Promise((resolve) => writer.once('exit', resolve));
  let reader;
  try {
    for (let i = 0; i < 300 && !existsSync(paused); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(existsSync(paused), 'writer reached an incomplete write');
    reader = spawn(process.execPath, [fake, 'system', 'dial-stdio'], { env });
    let response = '',
      errors = '';
    const received = new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Stats response timed out: ' + errors)),
        3000,
      );
      reader.stdout.on('data', (data) => {
        response += data;
        if (response.includes('cpu_stats')) {
          clearTimeout(timer);
          resolve();
        }
      });
      reader.stderr.on('data', (data) => {
        errors += data;
      });
      reader.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Stats reader exited ${code}: ${errors}`));
      });
    });
    reader.stdin.write('GET /containers/target/stats?stream=true HTTP/1.1\r\nHost: docker\r\n\r\n');
    await received;
    assert.match(response, /^HTTP\/1\.1 200 OK/);
    assert.deepEqual(JSON.parse(await readFile(state, 'utf8')), original);
    await writeFile(resume, '');
    assert.equal(await exited, 0);
    assert.ok(JSON.parse(await readFile(state, 'utf8')).calls.some((args) => args[0] === 'info'));
  } finally {
    await writeFile(resume, '');
    writer.kill('SIGKILL');
    reader?.kill('SIGKILL');
    await rm(dir, { recursive: true, force: true });
  }
});

test('plan is side-effect free, runner uses immutable images and cleans only owned resources', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-runner-'));
  try {
    const { copyFile, chmod } = await import('node:fs/promises');
    const executable = path.join(dir, 'docker');
    await copyFile('tests/fake-docker.mjs', executable);
    await chmod(executable, 0o755);
    const state = path.join(dir, 'state.json');
    const env = {
      ...process.env,
      PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      RESOURCEFITLENS_FAKE_STATE: state,
    };
    const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
    plan.repetitions = 1;
    plan.policy.minValidTrials = 1;
    plan.warmupSeconds = 0;
    plan.durationSeconds = 1;
    const config = path.join(dir, 'plan.json');
    await writeFile(config, JSON.stringify(plan));
    const dry = spawnSync(bin, ['plan', config], { env, encoding: 'utf8' });
    assert.equal(dry.status, 0, dry.stderr);
    const { existsSync } = await import('node:fs');
    assert.ok(!existsSync(state));
    const denied = spawnSync(bin, ['run', config, '--output', path.join(dir, 'denied.json')], {
      env,
      encoding: 'utf8',
    });
    assert.equal(denied.status, 2);
    assert.ok(!existsSync(state));
    const out = path.join(dir, 'experiment.json');
    const run = spawnSync(bin, ['run', config, '--output', out, '--trust'], {
      env,
      encoding: 'utf8',
      timeout: 30000,
    });
    const captured = existsSync(out) ? JSON.parse(await readFile(out, 'utf8')) : null;
    assert.equal(run.status, 0, run.stderr + JSON.stringify(captured?.trials));
    assert.ok(captured, 'the runner saved its experiment');
    assert.equal(captured.trials.length, 2);
    assert.ok(captured.trials.every((t) => t.limitsVerified));
    // Measured-phase samples from the Engine stats stream (protocol double values).
    for (const t of captured.trials) {
      assert.equal(t.targetResources.phase, 'measured');
      assert.equal(t.targetResources.samples, 3);
      assert.equal(t.targetResources.peakWorkingSetMiB, 48);
      assert.equal(t.peakMemoryMiB, 48, 'peak memory is the sampled working set');
      assert.equal(t.targetResources.cpuUtilization, 0.25);
      assert.equal(t.targetResources.throttledPeriods, 4);
      assert.equal(t.generatorResources.cpuUtilization, 0.05);
      assert.equal(t.generatorHealthy, true);
    }
    const statsEndpoints = (await readFile(state + '.stats', 'utf8')).trim().split('\n');
    assert.ok(statsEndpoints.every((e) => JSON.parse(e) === 'unix:///fake/docker.sock'));
    for (const [mode, healthy] of [
      ['saturated', false],
      ['none', null],
      ['target-failed', null],
      ['target-empty', null],
      ['closed', null],
    ]) {
      const variantOut = path.join(dir, `${mode}.json`);
      const variant = spawnSync(bin, ['run', config, '--output', variantOut, '--trust'], {
        env: { ...env, RESOURCEFITLENS_FAKE_STATS: mode },
        encoding: 'utf8',
        timeout: 30000,
      });
      const trials = JSON.parse(await readFile(variantOut, 'utf8')).trials;
      assert.ok(
        trials.every((t) => t.generatorHealthy === healthy),
        `${mode}: ${JSON.stringify(trials.map((t) => ({ healthy: t.generatorHealthy, error: t.error })))}`,
      );
      if (mode !== 'saturated') {
        assert.ok(
          trials.every((t) => /sampling/.test(t.error)),
          `${mode}: diagnostics survive`,
        );
      }
      if (mode === 'closed')
        assert.ok(
          trials.every((t) => t.generatorResources.samples === 3),
          'partial samples survive',
        );
      // A saturated or unobserved generator can never produce a passing comparison.
      assert.equal(variant.status, 2, `${mode}: ${variant.stdout}`);
    }
    const ledger = JSON.parse(await readFile(state, 'utf8'));
    assert.deepEqual(ledger.containers, {});
    assert.deepEqual(ledger.networks, {});
    assert.ok(
      ledger.calls.filter((a) => a[0] === 'create').every((a) => a.at(-1).startsWith('sha256:')),
    );
    assert.ok(!ledger.calls.some((a) => a.includes('prune')));
    assert.ok(
      ledger.calls
        .filter((a) => a[0] === 'run')
        .every((a) => a.includes('sha256:' + 'c'.repeat(64))),
    );
    assert.ok(
      ledger.calls.every((call, i) =>
        call[0] === 'context'
          ? ledger.endpoints[i] === null
          : ledger.endpoints[i] === 'unix:///fake/docker.sock',
      ),
    );
    const metadata = JSON.parse(await readFile(out.replace('.json', '.preflight.json'), 'utf8'));
    assert.equal(metadata.context, 'fake-local');
    assert.equal(metadata.generator.id, 'sha256:' + 'c'.repeat(64));
    assert.equal(metadata.k6Version, '1.0.0');
    const failOut = path.join(dir, 'partial.json');
    const failure = spawnSync(bin, ['run', config, '--output', failOut, '--trust'], {
      env: { ...env, RESOURCEFITLENS_FAKE_FAIL: 'measure' },
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(failure.status, 2, failure.stderr);
    const partial = JSON.parse(await readFile(failOut, 'utf8'));
    // A measured-phase failure keeps the verified limits, target state and samples so far.
    assert.equal(partial.trials[0].limitsVerified, true);
    assert.ok(partial.trials[0].error);
    assert.equal(partial.trials[0].oomKilled, false);
    assert.equal(partial.trials[0].targetResources.samples, 3);
    const clean = JSON.parse(await readFile(state, 'utf8'));
    assert.deepEqual(clean.containers, {});
    assert.deepEqual(clean.networks, {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('preflight rejects remote, missing, incompatible and unenforceable engines before creating resources', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-preflight-'));
  try {
    const { copyFile, chmod } = await import('node:fs/promises');
    await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
    await chmod(path.join(dir, 'docker'), 0o755);
    const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
    const config = path.join(dir, 'plan.json');
    await writeFile(config, JSON.stringify(plan));
    for (const failure of [
      'remote',
      'missing-image',
      'wrong-arch',
      'api',
      'cgroup',
      'memory',
      'swap',
      'cpu',
      'capacity',
    ]) {
      const state = path.join(dir, failure + '.state.json');
      const env = {
        ...process.env,
        PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
        RESOURCEFITLENS_FAKE_STATE: state,
        RESOURCEFITLENS_FAKE_PREFLIGHT: failure,
      };
      const run = spawnSync(
        bin,
        ['run', config, '--trust', '--output', path.join(dir, failure + '.json')],
        { env, encoding: 'utf8', timeout: 15000 },
      );
      assert.equal(run.status, 2, failure + ': ' + run.stderr);
      const calls = JSON.parse(await readFile(state, 'utf8')).calls;
      assert.ok(calls.length > 0);
      assert.ok(
        calls.every((a) => ['context', 'info', 'version', 'image'].includes(a[0])),
        failure + ': no container/network/pull operations allowed',
      );
    }
    const over = {
      ...plan,
      budgets: Array.from({ length: 24 }, (_, i) => ({ id: 'b' + i, memoryMiB: 128, cpu: 1 })),
      repetitions: 10,
    };
    await writeFile(config, JSON.stringify(over));
    const state = path.join(dir, 'bounded-state.json');
    const planned = spawnSync(bin, ['plan', config], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
        RESOURCEFITLENS_FAKE_STATE: state,
      },
    });
    assert.equal(planned.status, 2);
    assert.match(planned.stderr, /120 total trials/);
    const { existsSync } = await import('node:fs');
    assert.equal(existsSync(state), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('k6 version mismatch runs only an owned isolated probe and no measured target', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-k6-version-'));
  try {
    const { copyFile, chmod } = await import('node:fs/promises');
    await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
    await chmod(path.join(dir, 'docker'), 0o755);
    const state = path.join(dir, 'state.json');
    const run = spawnSync(
      bin,
      [
        'run',
        'fixtures/resourcefitlens.plan.json',
        '--trust',
        '--output',
        path.join(dir, 'out.json'),
      ],
      {
        encoding: 'utf8',
        timeout: 15000,
        env: {
          ...process.env,
          PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
          RESOURCEFITLENS_FAKE_STATE: state,
          RESOURCEFITLENS_FAKE_PREFLIGHT: 'k6-version',
        },
      },
    );
    assert.equal(run.status, 2);
    const ledger = JSON.parse(await readFile(state, 'utf8'));
    assert.equal(ledger.calls.filter((a) => a[0] === 'run').length, 1);
    assert.ok(
      !ledger.calls.some((a) => a[0] === 'create' || (a[0] === 'network' && a[1] === 'create')),
    );
    assert.deepEqual(ledger.containers, {});
    assert.deepEqual(ledger.networks, {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('replacement daemon blocks scheduling and cleanup, preserving the original ledger', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-daemon-'));
  try {
    const { copyFile, chmod } = await import('node:fs/promises');
    await copyFile('tests/fake-docker.mjs', path.join(dir, 'docker'));
    await chmod(path.join(dir, 'docker'), 0o755);
    const state = path.join(dir, 'state.json');
    const out = path.join(dir, 'out.json');
    const env = {
      ...process.env,
      PATH: [dir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      RESOURCEFITLENS_FAKE_STATE: state,
      RESOURCEFITLENS_FAKE_PREFLIGHT: 'daemon-change',
    };
    const run = spawnSync(
      bin,
      ['run', 'fixtures/resourcefitlens.plan.json', '--trust', '--output', out],
      { encoding: 'utf8', timeout: 15000, env },
    );
    assert.equal(run.status, 2);
    assert.match(
      run.stderr,
      /Cleanup could not finish .*Recover with: resourcefitlens cleanup --ledger .*out\.owned\.json/s,
    );
    assert.ok(JSON.parse(await readFile(out, 'utf8')).completion === 'failed', 'evidence saved');
    const calls = JSON.parse(await readFile(state, 'utf8')).calls;
    assert.equal(calls.filter((a) => a[0] === 'create').length, 0);
    assert.equal(calls.filter((a) => a[0] === 'network' && a[1] === 'rm').length, 0);
    const ledgerPath = path.join(dir, 'out.owned.json');
    const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    assert.equal(ledger.endpoint, 'unix:///fake/docker.sock');
    const denied = spawnSync(bin, ['cleanup', '--ledger', ledgerPath], {
      encoding: 'utf8',
      timeout: 15000,
      env,
    });
    assert.equal(denied.status, 2);
    assert.match(denied.stderr, /daemon changed/);
    const recovered = spawnSync(bin, ['cleanup', '--ledger', ledgerPath], {
      encoding: 'utf8',
      timeout: 15000,
      env: { ...env, RESOURCEFITLENS_FAKE_PREFLIGHT: '' },
    });
    assert.equal(recovered.status, 0, recovered.stderr);
    assert.deepEqual(JSON.parse(await readFile(state, 'utf8')).networks, {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a session keeps running when nobody reads its start message', async () => {
  const reserved = createServer().listen(0, '127.0.0.1');
  await once(reserved, 'listening');
  const { port } = reserved.address();
  await new Promise((resolve) => reserved.close(resolve));
  // The reader is gone before the program prints, as after `demo | head`.
  const child = spawn(bin, ['demo', '--no-browser', '--port', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.destroy();
  let errors = '';
  child.stderr.on('data', (data) => (errors += data));
  const exited = once(child, 'exit');
  try {
    let status;
    for (let i = 0; i < 100 && !status && child.exitCode === null; i++) {
      status = await fetch(`http://127.0.0.1:${port}/`).then(
        (response) => response.status,
        () => undefined,
      );
      if (!status) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(status, 200, errors);
  } finally {
    child.kill('SIGINT');
  }
  const [code] = await exited;
  assert.equal(code, 0, errors);
});
