import { defineConfig } from '@playwright/test';
// Visual baselines only; run through `pnpm test:visual` inside the pinned container.
export default defineConfig({
  testDir: './tests/visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 180_000,
  // Under emulation the runner has been seen to hang outside any test; fail instead of spinning.
  globalTimeout: 20 * 60_000,
  reporter: [['list']],
  // Generous timeouts: rendering is slow under emulation; they do not affect the comparison.
  expect: {
    timeout: 60_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      maxDiffPixelRatio: 0,
    },
  },
  use: {
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
    trace: 'retain-on-failure',
    // Software rendering in-process: deterministic, and the only GPU path that also works
    // when the pinned amd64 image is emulated on Apple silicon.
    launchOptions: {
      args: [
        '--in-process-gpu',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--no-zygote',
        '--font-render-hinting=none',
      ],
    },
  },
  webServer: [
    {
      command:
        'pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command:
        'pnpm exec vite preview --config apps/site/vite.config.ts --host 127.0.0.1 --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174/resourcefitlens/',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
