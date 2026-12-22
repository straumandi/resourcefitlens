import { defineConfig } from '@playwright/test';
// Opt-in only: the packaged application and real local Docker/k6, without a protocol double.
export default defineConfig({
  testDir: './tests/release',
  forbidOnly: true,
  failOnFlakyTests: true,
  retries: 0,
  workers: 1,
  timeout: 120000,
  globalTimeout: 5 * 60000,
  outputDir: 'test-results/release-engine',
  reporter: [['list']],
  use: { viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure' },
});
