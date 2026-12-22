import http from 'node:http';
// Candidate deliberately adds CPU work (measured in process CPU time so quota throttling
// behaves reproducibly across faster and slower hosts). Controlled smoke fixture, not a benchmark.
const candidate = process.env.VARIANT === 'candidate';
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
      res.end('ready');
      return;
    }
    let value = 0;
    if (candidate) {
      value = burnCpuMs(25);
    } else {
      for (let i = 0; i < 10_000; i++) value = Math.sin(i) + value * 0.0001;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, value }));
  })
  .listen(3000, '0.0.0.0');
