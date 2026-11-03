import { spawnSync } from 'node:child_process';

/** Real-engine validation must fail closed when Docker cannot provide an inventory. */
export function docker(...args) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 });
  if (result.error)
    throw new Error(`docker ${args.join(' ')} could not finish`, { cause: result.error });
  if (result.status !== 0)
    throw new Error(`docker ${args.join(' ')} failed (${result.status}): ${result.stderr.trim()}`);
  return result.stdout.trim();
}
