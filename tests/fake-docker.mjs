#!/usr/bin/env node
// Protocol double, not a Docker engine. Exercises orchestration and ownership, never performance.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const args = process.argv.slice(2);
const filename = process.env.RESOURCEFITLENS_FAKE_STATE;
let state = existsSync(filename)
  ? JSON.parse(readFileSync(filename, 'utf8'))
  : { containers: {}, networks: {}, calls: [] };
state.calls.push(args);
const flag = (k) => args[args.indexOf(k) + 1];
const label = () => flag('--label')?.split('=').slice(1).join('=');
const output = (v) => process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v));
if (args[0] === 'image') {
  output(
    args.includes('--format')
      ? `sha256:${args.includes('resourcefitlens-fixture:candidate') ? 'b' : 'a'}`
      : '[]',
  );
} else if (args[0] === 'info') {
  output('Fake engine for lifecycle tests only');
} else if (args[0] === 'network') {
  if (args[1] === 'create') {
    state.networks[args.at(-1)] = label();
    output('fake-network');
  } else if (args[1] === 'inspect') {
    const id = state.networks[args[2]];
    if (!id) {
      writeFileSync(filename, JSON.stringify(state));
      process.exit(1);
    }
    output([{ Labels: { 'dev.headroom.run': id } }]);
  } else if (args[1] === 'rm') {
    delete state.networks[args[2]];
    output('removed');
  } else if (args[1] === 'ls') {
    output(Object.keys(state.networks).join('\n'));
  }
} else if (args[0] === 'create') {
  state.containers[flag('--name')] = {
    Config: { Labels: { 'dev.headroom.run': label() } },
    HostConfig: { Memory: Number(flag('--memory')), NanoCpus: Number(flag('--cpus')) * 1e9 },
    State: { OOMKilled: false, ExitCode: 0, Running: true },
  };
  output('fake-container');
} else if (args[0] === 'start') {
  output(args[1]);
} else if (args[0] === 'inspect') {
  const v = state.containers[args[1]];
  if (!v) {
    writeFileSync(filename, JSON.stringify(state));
    process.exit(1);
  }
  output([v]);
} else if (args[0] === 'rm') {
  for (const name of args.slice(1).filter((x) => !x.startsWith('-'))) delete state.containers[name];
  output('removed');
} else if (args[0] === 'ps') {
  output(Object.keys(state.containers).join('\n'));
} else if (args[0] === 'run') {
  state.containers[flag('--name')] = {
    Config: { Labels: { 'dev.headroom.run': label() } },
    State: { OOMKilled: false, ExitCode: 0, Running: false },
  };
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  if (process.env.RESOURCEFITLENS_FAKE_FAIL === 'measure' && flag('--name').endsWith('-measured')) {
    writeFileSync(filename, JSON.stringify(state));
    process.stderr.write(process.env.RESOURCEFITLENS_FAKE_STDERR ?? 'Deliberate generator failure');
    process.exit(1);
  }
  output({
    metrics: {
      checks: { values: { rate: 1 } },
      http_reqs: { values: { count: 100 } },
      http_req_duration: { values: { 'p(95)': 42 } },
      http_req_failed: { values: { rate: 0 } },
      dropped_iterations: { values: { count: 0 } },
    },
  });
} else {
  process.stderr.write('Unknown fake operation');
  process.exit(1);
}
writeFileSync(filename, JSON.stringify(state));
