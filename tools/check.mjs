import { spawnSync } from 'node:child_process';

function run(command, args) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit', timeout: 10 * 60_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
for (const script of ['check:policy', 'format:check', 'lint', 'typecheck']) run(pnpm, [script]);
run('cargo', ['fmt', '--all', '--check']);
run('cargo', ['clippy', '--locked', '--all-targets', '--all-features', '--', '-D', 'warnings']);
// One build for the program and its tests: the next steps need both.
run('cargo', ['build', '--locked', '--all-targets', '--all-features']);
run('cargo', ['test', '--locked', '--all-features']);
run(pnpm, ['check:contracts']);
run(pnpm, ['test:contracts']);
run(pnpm, ['build']);
// The loopback demo servers require apps/web/dist before they can start.
run(pnpm, ['test:integration']);
