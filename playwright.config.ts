import { defineConfig } from '@playwright/test';
export default defineConfig({
  forbidOnly: !!process.env.CI,
  failOnFlakyTests: !!process.env.CI,
  retries: 0,
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 2,
  timeout: 30000,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    viewport: { width: 1536, height: 1024 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PREVIEW_BROWSER
      ? {
          executablePath: process.env.PREVIEW_BROWSER,
          args: [
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--single-process',
            '--no-zygote',
            '--in-process-gpu',
            '--use-gl=angle',
            '--use-angle=swiftshader',
          ],
        }
      : {},
  },
  webServer: [
    {
      command:
        'pnpm build:web && pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
    },
    {
      command:
        'pnpm build:site && pnpm exec vite preview --config apps/site/vite.config.ts --host 127.0.0.1 --port 5174 --strictPort',
      url: 'http://127.0.0.1:5174/resourcefitlens/',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
