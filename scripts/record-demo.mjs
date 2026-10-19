import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
const result = spawnSync(
  process.env.CARGO ?? 'cargo',
  ['run', '--quiet', '--', 'compare', 'fixtures/illustrative.json', '--json'],
  { encoding: 'utf8' },
);
if (![0, 1].includes(result.status)) throw new Error(result.stderr);
JSON.parse(result.stdout);
await writeFile('packages/contracts/demo.json', result.stdout);
