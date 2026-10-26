import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  validateApiError,
  validateRunStatus,
} from '../../packages/contracts/generated/validators.js';
const bin = path.resolve('target/debug/resourcefitlens');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function session() {
  const child = spawn(bin, ['demo', '--no-browser'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGINT');
      reject(new Error('Session timed out'));
    }, 15000);
    child.stdout.on('data', (d) => {
      output += d;
      const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Session exited (${code}): ${output}`));
    });
  });
  return {
    url,
    close: () =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill('SIGINT');
      }),
  };
}

// Starts `resourcefitlens <args>` (with --no-browser) and resolves with an API client once it prints its link.
export async function serve(args, env) {
  const child = spawn(bin, [...args, '--no-browser'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stderr.on('data', (d) => (output += d));
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  const link = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Session timed out: ' + output)), 15000);
    child.stdout.on('data', (d) => {
      output += d;
      const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/#session=[a-f0-9-]+/);
      if (m) {
        clearTimeout(timer);
        resolve(new URL(m[0]));
      }
    });
    exited.then((code) => reject(new Error(`Session exited (${code}): ${output}`)));
  });
  const token = link.hash.slice('#session='.length);
  const api = (route, { body, headers, ...options } = {}) =>
    fetch(link.origin + '/api' + route, {
      ...options,
      method: options.method ?? (body === undefined ? 'GET' : 'POST'),
      body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...headers },
    });
  // Asserts the status and the generated contract, then returns the typed body.
  const json = async (route, options, validator, status = 200) => {
    const response = await api(route, options);
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    assert.ok(validator(body), JSON.stringify(validator.errors) + ' ' + JSON.stringify(body));
    return body;
  };
  const refused = async (route, options, status, pattern) => {
    const body = await json(route, options, validateApiError, status);
    if (pattern) assert.match(body.error, pattern);
  };
  // Polls a run until `done(status)` holds.
  const until = async (id, done, what) => {
    let run;
    // The double may wait up to 10 s per measured phase for its stats streams.
    for (let i = 0; i < 1200; i++) {
      run = await json(`/runs/${id}`, {}, validateRunStatus);
      if (await done(run)) return run;
      await sleep(50);
    }
    assert.fail(`${what}: ${JSON.stringify(run)} ${output}`);
  };
  return {
    api,
    json,
    refused,
    until,
    exited,
    output: () => output,
    stop: async (signal = 'SIGINT') => {
      child.kill(signal);
      return exited;
    },
  };
}
