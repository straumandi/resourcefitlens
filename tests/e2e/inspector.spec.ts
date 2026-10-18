import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { session } from '../support/session.mjs';
const preview = (name: string) =>
  process.env.PREVIEW_DIR ? path.join(process.env.PREVIEW_DIR, name) : test.info().outputPath(name);
async function audit(page: import('@playwright/test').Page) {
  const a = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(a.violations).toEqual([]);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}
test('matrix workflow, trial evidence, themes, export, and mobile', async ({ page }) => {
  if (process.env.PREVIEW_DIR) await mkdir(process.env.PREVIEW_DIR, { recursive: true });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'The candidate fails this tested budget.' }),
  ).toBeVisible();
  await page.getByText('Container & collection evidence').click();
  await expect(page.getByText('OOMKilled', { exact: true })).toBeVisible();
  await expect(page.getByText('true', { exact: true })).toBeVisible();
  await audit(page);
  await page.screenshot({ path: preview('app-dark.png'), fullPage: true });
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await audit(page);
  await page.screenshot({ path: preview('app-light.png'), fullPage: true });
  await page.getByRole('button', { name: 'Inspect 512 MiB / 1 CPU', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Both versions pass this tested budget.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Trial 2 Pass', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Trial 2 evidence' })).toBeVisible();
  await page.getByRole('tab', { name: 'Policy & context' }).click();
  await expect(page.getByRole('heading', { name: 'Transparent decision policy' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search budgets' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Search budgets' }).fill('99999');
  await expect(page.getByRole('heading', { name: 'No matching budgets' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toBe('resourcefitlens-comparison.json');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('app-mobile.png'), fullPage: true });
});
test('live Rust session imports evidence and preserves inconclusive state', async ({ page }) => {
  const s = await session();
  try {
    await page.goto(s.url);
    await expect(
      page.getByRole('heading', { name: 'What does the next release need?' }),
    ).toBeVisible();
    expect(page.url()).not.toContain('session=');
    await page.getByRole('button', { name: 'Open evidence' }).click();
    const parsed: unknown = JSON.parse(await readFile('fixtures/illustrative.json', 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('Expected object fixture');
    const data: Record<string, unknown> = { ...parsed };
    data.source = 'test capture producer';
    data.trials = [];
    await page.getByLabel('Experiment bundle').setInputFiles({
      name: 'experiment.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
    await page.getByRole('button', { name: 'Analyze evidence' }).click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(
      page.getByRole('heading', { name: 'There is not enough valid evidence.' }),
    ).toBeVisible();
    await expect(page.getByText('Evidence imported', { exact: true })).toBeVisible();
  } finally {
    await s.close();
  }
});
test('site explorer, accessibility and mobile', async ({ page }) => {
  if (process.env.PREVIEW_DIR) await mkdir(process.env.PREVIEW_DIR, { recursive: true });
  await page.goto('http://127.0.0.1:5174/resourcefitlens/');
  await expect(
    page.getByRole('heading', { name: 'Ship the change. Know its limits.' }),
  ).toBeVisible();
  await audit(page);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({ path: preview('site-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Switch to light theme' }).first().click();
  await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toHaveCount(2);
  await audit(page);
  await page.getByRole('link', { name: 'Explore the matrix' }).click();
  await expect(
    page.getByRole('heading', { name: 'The candidate fails this tested budget.' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('site-mobile.png'), fullPage: true });
});
