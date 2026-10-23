import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { validateReport } from '../packages/contracts/generated/validators.js';
const result = spawnSync(
  process.env.CARGO ?? 'cargo',
  ['run', '--quiet', '--', 'compare', 'fixtures/illustrative.json', '--json'],
  { encoding: 'utf8' },
);
if (![0, 1].includes(result.status)) throw new Error(result.stderr);
if (!validateReport(JSON.parse(result.stdout))) {
  const [issue] = validateReport.errors ?? [];
  throw new Error(
    `Recorded report does not match the contract at ${issue?.instancePath || '/'}: ${issue?.message}. Regenerate contracts first.`,
  );
}
await writeFile('packages/contracts/demo.json', result.stdout);
