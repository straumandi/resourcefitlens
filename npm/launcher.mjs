#!/usr/bin/env node
// Starts the native program from the npm package for this computer. That package is an optional
// dependency, so the package manager installs only the matching one. Nothing is downloaded here.
// The same file is used by RebuildLens, ModuleLens and ResourceFitLens.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const program = pkg.name.split('/').pop();
const computer = `${process.platform}-${process.arch}`;
const wanted = `${pkg.name}-${computer}`;

function fail(reason) {
  console.error(`${program}: ${reason}\nHelp: ${pkg.homepage}`);
  process.exit(2);
}
const isMusl = () => {
  process.report.excludeNetwork = true;
  return process.platform === 'linux' && !process.report.getReport().header.glibcVersionRuntime;
};
const supported = 'It runs on macOS with Apple Silicon and on Linux x64 with glibc.';

function find() {
  if (!pkg.optionalDependencies[wanted])
    fail(`there is no version for this Node.js (${computer}). ${supported}`);
  if (isMusl()) fail(`Alpine and other Linux systems without glibc don't work. ${supported}`);
  try {
    const manifest = createRequire(import.meta.url).resolve(`${wanted}/package.json`);
    return path.join(path.dirname(manifest), 'bin', program);
  } catch {
    return fail(
      `the package ${wanted} is missing. Install ${pkg.name} again on this computer, with optional dependencies.`,
    );
  }
}

const child = spawn(find(), process.argv.slice(2), { stdio: 'inherit' });
child.once('error', (error) => fail(`could not start: ${error.message}`));
// The program decides how to stop: it may first have to clean up. Handling these signals also
// keeps this process alive until then, so that the exit code is the program's own.
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
for (const signal of signals) process.on(signal, () => child.kill(signal));
child.once('exit', (code, signal) => {
  if (!signal) return process.exit(code);
  for (const name of signals) process.removeAllListeners(name);
  process.kill(process.pid, signal);
});
