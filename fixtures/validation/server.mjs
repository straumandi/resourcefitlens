// Controlled validation target (#11). MODE is fixed when the image is built, so baseline and
// candidate differ only in the behavior under test. These are fault fixtures, not benchmarks.
import http from 'node:http';
const mode = process.env.MODE ?? 'stable';
const retained = [];
let served = 0;
const spin = (rounds) => {
  let value = 0;
  for (let i = 0; i < rounds; i++) value = Math.sin(i) + value * 0.0001;
  return value;
};
// Measure process CPU time rather than a fixed loop count so CPU-quota enforcement behaves
// reproducibly across Apple Silicon arm64 and x86_64 CI hosts.
const burnCpuMs = (ms) => {
  const targetUs = ms * 1000;
  const start = process.cpuUsage();
  let value = 0;
  while (true) {
    for (let i = 0; i < 5000; i++) value = Math.sin(i) + value * 0.0001;
    const used = process.cpuUsage(start);
    if (used.user + used.system >= targetUs) return value;
  }
};
http
  .createServer((req, res) => {
    if (req.url === '/health') {
      res.statusCode = mode === 'never-ready' ? 503 : 200;
      res.end(mode === 'never-ready' ? 'starting' : 'ready');
      return;
    }
    served++;
    if (mode === 'crash' && served > 5) process.exit(1);
    // Exit 137 without the kernel OOM killer: the runner must not call this OOM.
    if (mode === 'self-kill' && served > 5) process.kill(process.pid, 'SIGKILL');
    // Retain 4 MiB per request until the cgroup memory limit is reached.
    if (mode === 'memory') retained.push(Buffer.alloc(4 * 1024 * 1024, served));
    const reply = (value) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, mode, value }));
    };
    // Waits without using CPU, so a high request rate needs more concurrent generator VUs.
    if (mode === 'slow') setTimeout(() => reply(0), 1500);
    else reply(mode === 'cpu' ? burnCpuMs(25) : spin(10_000));
  })
  .listen(3000, '0.0.0.0');
