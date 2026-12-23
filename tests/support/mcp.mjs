// A small MCP client: newline-delimited JSON-RPC over a real process, on the current protocol
// revision (`current`) or on the previous one that uses `initialize`.
import { spawn } from 'node:child_process';
import { afterEach } from 'node:test';

export const CURRENT = '2026-07-28';
// A failed test must not leave its server running: the suite would hang instead of failing.
const running = new Set();
afterEach(() => running.forEach((child) => child.kill('SIGKILL')));
export function connect(binary, args, { current = false, env = {}, cwd } = {}) {
  const child = spawn(binary, ['mcp', ...args], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  running.add(child);
  child.once('exit', () => running.delete(child));
  const waiting = new Map();
  const stray = [];
  let buffer = '';
  let id = 0;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      // Anything on stdout that is not a protocol message breaks every client.
      const message = JSON.parse(line);
      const resolve = waiting.get(message.id);
      if (resolve) resolve(message);
      else stray.push(message);
    }
  });
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  const write = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': CURRENT,
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const request = (method, params = {}) => {
    const next = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No answer to ${method}`)), 60_000);
      timer.unref();
      waiting.set(next, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      write({
        jsonrpc: '2.0',
        id: next,
        method,
        params: current ? { ...params, _meta } : params,
      });
    });
  };
  return {
    request,
    raw: (text) => child.stdin.write(text),
    call: async (name, args = {}) => {
      const answer = await request('tools/call', { name, arguments: args });
      return answer.result ?? answer;
    },
    initialize: async () => {
      const answer = await request('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      });
      write({ jsonrpc: '2.0', method: 'notifications/initialized' });
      return answer.result;
    },
    close: async () => {
      child.stdin.end();
      const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
      const code = await exited;
      clearTimeout(timer);
      return { code, stray };
    },
  };
}
