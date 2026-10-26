#!/usr/bin/env node
// Protocol double, not a Docker engine. Exercises orchestration and ownership, never performance.
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
const rawArgs = process.argv.slice(2);
const endpoint = rawArgs[0] === '--host' ? rawArgs[1] : null;
const args = endpoint ? rawArgs.slice(2) : rawArgs;
const filename = process.env.RESOURCEFITLENS_FAKE_STATE;
// Never outlive the test: a killed runner can leave this process blocked on a pipe that never
// closes. Exit once the test removed its state directory, and in any case after 10 minutes.
// Unreferenced, so it never keeps an otherwise finished process alive.
const started = Date.now();
setInterval(() => {
  if (!existsSync(dirname(filename)) || Date.now() - started > 10 * 60_000) process.exit(0);
}, 1000).unref();
// Stats readers run in separate processes. Publish a complete state snapshot so none can
// observe a truncation while a command records container creation or cleanup.
function publish(file, value) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(value));
  renameSync(temporary, file);
}
// Engine stats stream over `docker system dial-stdio`. It runs concurrently with other fake
// calls, so it never rewrites the shared state file; it only appends its endpoint.
if (args[0] === 'system' && args[1] === 'dial-stdio') {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(filename + '.stats', JSON.stringify(endpoint) + '\n');
  let request = '';
  process.stdin.on('data', (chunk) => {
    request += chunk;
    if (!request.includes('\r\n\r\n') || request === null) return;
    const name = request.match(/containers\/([^/]+)\/stats/)?.[1] ?? '';
    request = null;
    const mode = process.env.RESOURCEFITLENS_FAKE_STATS;
    const known =
      existsSync(filename) && JSON.parse(readFileSync(filename, 'utf8')).containers[name];
    if (mode === 'none' || (mode === 'target-failed' && !name.endsWith('-measured')) || !known) {
      process.stdout.write(`HTTP/1.1 ${known ? 500 : 404} X\r\nContent-Length: 0\r\n\r\n`);
      process.exit(0);
    }
    const generator = name.endsWith('-measured');
    const cpu = generator ? (mode === 'saturated' ? 7.6e9 : 0.4e9) : 0.5e9;
    const sample = (i, mib) =>
      JSON.stringify({
        read: `2026-10-25T03:16:1${i}.000000000Z`,
        memory_stats:
          mode === 'target-empty' && !generator
            ? {}
            : { usage: mib * 1048576, limit: 134217728, stats: { inactive_file: 1048576 } },
        cpu_stats: {
          cpu_usage: { total_usage: 1e9 + (cpu / 2) * i },
          system_cpu_usage: 100e9 + 4e9 * i,
          online_cpus: 4,
          throttling_data: { periods: 10 * i, throttled_periods: 2 * i, throttled_time: 1e6 * i },
        },
      }) + '\n';
    const frame = (text) => `${Buffer.byteLength(text).toString(16)}\r\n${text}\r\n`;
    process.stdout.write('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n');
    process.stdout.write(frame(sample(0, 21)) + frame(sample(1, 49)) + frame(sample(2, 31)));
    // Tell the fake measured phase that this container's samples were delivered.
    appendFileSync(filename + '.served', name + '\n');
    if (mode === 'closed') process.exit(0);
    // Like a live stream: stay open until the runner stops sampling.
    setInterval(() => {}, 1000);
  });
  process.stdin.on('end', () => process.exit(0));
} else {
  let state = existsSync(filename)
    ? JSON.parse(readFileSync(filename, 'utf8'))
    : { containers: {}, networks: {}, calls: [] };
  state.calls.push(args);
  (state.endpoints ||= []).push(endpoint);
  const flag = (k) => args[args.indexOf(k) + 1];
  const label = () => flag('--label')?.split('=').slice(1).join('=');
  const output = (v) => process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v));
  const fail = process.env.RESOURCEFITLENS_FAKE_PREFLIGHT;
  const ids = {
    baseline: 'sha256:' + 'a'.repeat(64),
    candidate: 'sha256:' + 'b'.repeat(64),
    generator: 'sha256:' + 'c'.repeat(64),
  };
  if (args[0] === 'context') {
    if (args[1] === 'show') output('fake-local');
    else
      output({
        Name: 'fake-local',
        Endpoints: {
          docker: { Host: fail === 'remote' ? 'ssh://example' : 'unix:///fake/docker.sock' },
        },
      });
  } else if (args[0] === 'image') {
    if (fail === 'missing-image') {
      publish(filename, state);
      process.exit(1);
    }
    const id = args[2].includes('grafana/k6')
      ? ids.generator
      : args[2].includes('candidate')
        ? ids.candidate
        : ids.baseline;
    output({
      Id: id,
      RepoDigests: [],
      Os: 'linux',
      Architecture: fail === 'wrong-arch' ? 'amd64' : 'arm64',
    });
  } else if (args[0] === 'version') {
    output({ Version: '29.8.2', ApiVersion: fail === 'api' ? '1.99' : '1.56' });
  } else if (args[0] === 'info') {
    output({
      ID:
        fail === 'daemon-change' && state.calls.some((a) => a[0] === 'network')
          ? 'changed'
          : 'fake-daemon',
      OSType: 'linux',
      Architecture: 'aarch64',
      OperatingSystem: 'Protocol double (not measurement)',
      KernelVersion: 'fake',
      CgroupVersion: fail === 'cgroup' ? '' : '2',
      CgroupDriver: 'cgroupfs',
      NCPU: 4,
      MemTotal: fail === 'capacity' ? 256 * 1024 * 1024 : 8 * 1024 * 1024 * 1024,
      MemoryLimit: fail !== 'memory',
      SwapLimit: fail !== 'swap',
      CpuCfsQuota: fail !== 'cpu',
      CpuCfsPeriod: true,
      SecurityOptions: [],
    });
  } else if (args[0] === 'network') {
    if (args[1] === 'create') {
      state.networks[args.at(-1)] = label();
      output('fake-network');
    } else if (args[1] === 'inspect') {
      const id = state.networks[args[2]];
      if (!id) {
        publish(filename, state);
        process.exit(1);
      }
      output([{ Labels: { 'dev.resourcefitlens.run': id } }]);
    } else if (args[1] === 'rm') {
      delete state.networks[args[2]];
      output('removed');
    } else if (args[1] === 'ls') {
      const wanted = args.includes('--filter') ? flag('--filter').replace(/^label=/, '') : null;
      output(
        Object.entries(state.networks)
          .filter(([, id]) => !wanted || `dev.resourcefitlens.run=${id}` === wanted)
          .map(([name]) => name)
          .join('\n'),
      );
    }
  } else if (args[0] === 'create') {
    state.containers[flag('--name')] = {
      Config: { Labels: { 'dev.resourcefitlens.run': label() } },
      HostConfig: {
        Memory: Number(flag('--memory')),
        MemorySwap: Number(flag('--memory-swap')),
        NanoCpus: Number(flag('--cpus')) * 1e9,
      },
      Image: args.at(-1),
      State: { OOMKilled: false, ExitCode: 0, Running: true },
    };
    output('fake-container');
  } else if (args[0] === 'start') {
    output(args[1]);
  } else if (args[0] === 'inspect') {
    const v = state.containers[args[1]];
    if (!v) {
      publish(filename, state);
      process.exit(1);
    }
    output([v]);
  } else if (args[0] === 'rm') {
    for (const name of args.slice(1).filter((x) => !x.startsWith('-')))
      delete state.containers[name];
    output('removed');
  } else if (args[0] === 'ps') {
    const wanted = args.includes('--filter') ? flag('--filter').replace(/^label=/, '') : null;
    output(
      Object.entries(state.containers)
        .filter(
          ([, c]) =>
            !wanted ||
            `dev.resourcefitlens.run=${c.Config.Labels['dev.resourcefitlens.run']}` === wanted,
        )
        .map(([name]) => name)
        .join('\n'),
    );
  } else if (args[0] === 'run' && args.at(-1) === 'version') {
    output(fail === 'k6-version' ? 'k6 v9.0.0' : 'k6 v1.0.0 (fake)');
  } else if (args[0] === 'run') {
    state.containers[flag('--name')] = {
      Config: { Labels: { 'dev.resourcefitlens.run': label() } },
      State: { OOMKilled: false, ExitCode: 0, Running: false },
    };
    // Like Docker, the container exists while it runs, so the stats stream can attach.
    publish(filename, state);
    // A real measured phase lasts its configured duration; the double ends only after every
    // stats stream this mode serves (target and generator) was delivered, so sampler startup
    // time cannot drop samples. Bounded, so a regression fails assertions instead of hanging.
    const measured = flag('--name');
    if (measured.endsWith('-measured')) {
      const mode = process.env.RESOURCEFITLENS_FAKE_STATS;
      const target = measured.slice(0, -'-measured'.length);
      const expected = [
        ...(mode === 'none' ? [] : [measured]),
        ...(mode === 'none' || mode === 'target-failed' ? [] : [target]),
      ];
      const served = () => {
        const names = existsSync(filename + '.served')
          ? readFileSync(filename + '.served', 'utf8').split('\n')
          : [];
        return expected.every((name) => names.includes(name));
      };
      for (let waited = 0; !served() && waited < 10000; waited += 25)
        await new Promise((r) => setTimeout(r, 25));
    }
    if (process.env.RESOURCEFITLENS_FAKE_HOLD === 'measure' && measured.endsWith('-measured')) {
      // Signal the test that the measured phase is running, then stay until killed.
      publish(filename + '.holding', { name: measured, pid: process.pid });
      // A killed runner leaves this CLI alive, like a Docker client attached to a container.
      // Exit when cleanup removes that container, or the test removes its state directory.
      for (;;) {
        await new Promise((r) => setTimeout(r, 25));
        if (
          !existsSync(filename) ||
          !JSON.parse(readFileSync(filename, 'utf8')).containers[measured]
        )
          process.exit(0);
      }
    }
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    if (
      process.env.RESOURCEFITLENS_FAKE_FAIL === 'measure' &&
      flag('--name').endsWith('-measured')
    ) {
      publish(filename, state);
      process.stderr.write(
        process.env.RESOURCEFITLENS_FAKE_STDERR ?? 'Deliberate generator failure',
      );
      process.exit(1);
    }
    // Keep the script the runner sent so tests can check what the generator would run.
    if (flag('--name').endsWith('-measured')) writeFileSync(filename + '.script', input);
    // Like k6 with the runner's thresholds: totals include setup traffic, the measured
    // submetrics do not.
    output({
      metrics: {
        checks: { values: { rate: 1 } },
        http_reqs: { values: { count: 107 } },
        'http_reqs{scenario:measured}': { values: { count: 100 } },
        'iterations{scenario:measured}': { values: { count: 100 } },
        http_req_duration: { values: { 'p(95)': 900 } },
        'http_req_duration{scenario:measured}': { values: { 'p(95)': 42 } },
        'http_req_failed{scenario:measured}': { values: { rate: 0 } },
        dropped_iterations: { values: { count: 0 } },
      },
    });
  } else {
    process.stderr.write('Unknown fake operation');
    process.exit(1);
  }
  publish(filename, state);
}
