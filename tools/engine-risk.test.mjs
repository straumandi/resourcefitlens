import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiresEngine } from './engine-risk.mjs';
test('UI/prose-only paths do not require Docker', () => {
  assert.equal(
    requiresEngine([
      'README.md',
      'CHANGELOG.md',
      'LICENSE',
      'docs/guide.md',
      'apps/web/main.tsx',
      'packages/ui/Inspector.tsx',
      'tests/e2e/inspector.spec.ts',
      'tests/visual/__screenshots__/site-dark.png',
    ]),
    false,
  );
});
test('runner, contracts, policy, fixtures, lockfiles and unknown paths require Docker', () => {
  for (const file of [
    'crates/resourcefitlens/src/runner.rs',
    'packages/contracts/index.ts',
    '.github/workflows/ci.yml',
    '.engineering/policy.json',
    'tools/engine-risk.mjs',
    'fixtures/resourcefitlens.plan.json',
    'Cargo.lock',
    'pnpm-lock.yaml',
    'new-unknown-path',
    'fixtures/README.md',
    'LICENSE.rs',
    'crates/CHANGELOG.md',
    'tests/engine.test.mjs',
  ]) {
    assert.equal(requiresEngine(['README.md', file]), true, file);
  }
});
