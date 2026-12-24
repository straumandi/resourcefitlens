import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import { serve } from '../support/session.mjs';
import { docker } from '../../tools/validation-docker.mjs';
import { parseRunList } from '../../packages/contracts/index.ts';

// Explicitly provisioned local images. The application resolves them to immutable IDs.
const image = 'resourcefitlens-fixture:baseline';
const owned = () =>
  docker('ps', '-aq', '--filter', 'label=dev.resourcefitlens.run') +
  docker('network', 'ls', '-q', '--filter', 'label=dev.resourcefitlens.run');
for (const theme of ['light', 'dark']) {
  test(`packaged real-engine ${theme === 'light' ? 'completion' : 'cancellation'} (${theme})`, async ({
    page,
  }, info) => {
    docker('image', 'inspect', image);
    expect(owned(), 'Use an idle validation engine; other sessions are never cleaned up.').toBe('');
    const dir = await mkdtemp(path.join(tmpdir(), 'resourcefitlens-browser-'));
    const output = path.join(dir, 'runs');
    await mkdir(output);
    const plan = JSON.parse(await readFile('fixtures/resourcefitlens.plan.json', 'utf8'));
    Object.assign(plan, {
      name: 'Packaged real-engine browser acceptance',
      baseline: image,
      candidate: image,
      budgets: [{ id: 'browser', memoryMiB: 256, cpu: 1 }],
      repetitions: 1,
      warmupSeconds: 0,
      durationSeconds: 8,
      requestsPerSecond: 2,
      policy: { minValidTrials: 1, allowedFailures: 0, p95MaxMs: 1000, errorRateMax: 0.01 },
    });
    const config = path.join(dir, 'plan.json');
    await writeFile(config, JSON.stringify(plan));
    let session;
    try {
      session = await serve(
        ['session', '--plan', config, '--output-dir', output, '--allow-runs'],
        process.env,
      );
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(session.url);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const panel = page.getByRole('region', { name: 'Run an experiment' });
      const start = panel.getByRole('button', { name: 'Start run' });
      await expect(start).toBeDisabled();
      await panel.getByRole('checkbox').focus();
      await page.keyboard.press('Space');
      await start.focus();
      await page.keyboard.press('Enter');
      const progress = page.getByRole('group', { name: 'Run progress' });
      await expect(progress.locator('[aria-current="step"]')).toHaveText('Measuring', {
        timeout: 30000,
      });
      const response = await session.api('/runs');
      expect(response.status).toBe(200);
      const runs = parseRunList(await response.json()).runs;
      expect(runs).toHaveLength(1);
      if (theme === 'dark') {
        await page.reload();
        await page.getByRole('button', { name: 'Cancel run' }).click();
        await expect(progress).toContainText('Cancelled', { timeout: 30000 });
      } else {
        await expect(progress).toContainText('Complete', { timeout: 60000 });
        await expect(progress).toContainText('2 of 2 trials recorded');
      }
      await page.getByRole('button', { name: 'Inspect evidence' }).click();
      await expect(page.getByText('Measured run · this session')).toBeVisible();
      await expect(page.getByRole('group', { name: 'Report verdict' })).toContainText(
        theme === 'dark' ? 'inconclusive CLI exit code 2' : 'pass CLI exit code 0',
      );
      const audit = await new AxeBuilder({ page }).analyze();
      expect(audit.violations).toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: info.outputPath('measured-run.png'), fullPage: true });
      for (const file of await import('node:fs/promises').then((fs) => fs.readdir(output))) {
        if (!file.endsWith('.json')) continue;
        const evidence = await readFile(path.join(output, file), 'utf8');
        expect(evidence).not.toContain(homedir() + '/');
        expect(evidence).not.toContain(new URL(session.url).hash.slice('#session='.length));
      }
    } finally {
      if (session) await session.stop();
      expect(owned(), 'No validation resources may remain after session shutdown.').toBe('');
      await rm(dir, { recursive: true, force: true });
    }
  });
}
