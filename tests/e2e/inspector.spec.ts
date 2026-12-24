import { parseReport, parseSessionInfo } from '../../packages/contracts';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { experimentSession, session } from '../support/session.mjs';
const preview = (name: string) =>
  process.env.PREVIEW_DIR ? path.join(process.env.PREVIEW_DIR, name) : test.info().outputPath(name);
async function audit(page: import('@playwright/test').Page) {
  const a = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  expect(a.violations).toEqual([]);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}
/** The value next to a label in the open evidence of a run. */
const fact = (page: import('@playwright/test').Page, label: string) =>
  page.locator('.evidence dt', { hasText: label }).locator('xpath=following-sibling::dd[1]');
test('limits, run evidence, themes, export, and mobile', async ({ page }) => {
  // Without a stored choice the theme follows the system; these journeys start dark.
  await page.emulateMedia({ colorScheme: 'dark' });
  if (process.env.PREVIEW_DIR) await mkdir(process.env.PREVIEW_DIR, { recursive: true });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: '1.9.0 runs out of memory at this limit. 1.8.2 passes.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Run 1 of 1.9.0' }).click();
  await expect(fact(page, 'Out-of-memory stop (OOMKilled)')).toHaveText('Yes');
  await audit(page);
  await page.screenshot({ path: preview('app-dark.png'), fullPage: true });
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await audit(page);
  await page.screenshot({ path: preview('app-light.png'), fullPage: true });
  await page.getByRole('option', { name: /^512 MiB, 1 CPU/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Both releases pass at this limit.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Run 2 of 1.8.2' }).click();
  await expect(fact(page, 'Counts for the decision')).toHaveText('Yes');
  await expect(page.getByRole('row', { name: /^A run passes when/ })).toContainText(
    '95% of the answers take 300 ms or less, and at most 1% of the requests fail',
  );
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search limits' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Search limits' }).fill('99999');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filter' }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toBe('resourcefitlens-comparison.json');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('app-mobile.png'), fullPage: true });
});
test('live Rust session imports evidence and preserves inconclusive state @live', async ({
  page,
}) => {
  const s = await session();
  try {
    await page.goto(s.url);
    await expect(
      page.getByRole('heading', { name: '1.9.0 fails at 4 of 6 limits that 1.8.2 passed.' }),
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
      page.getByRole('heading', { name: 'There is not enough evidence to compare the releases.' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'There is not enough evidence at this limit.' }),
    ).toBeVisible();
    await expect(page.getByText('Imported evidence', { exact: true })).toBeVisible();
    await expect(page.locator('.wb-tag.bad')).toHaveCount(0);
    // The engine verdict and CLI exit code are shown as computed, never recomputed in the UI.
    const verdict = page.getByRole('group', { name: 'Report verdict' });
    await expect(verdict).toContainText('inconclusive CLI exit code 2');
    await page.getByText('Where this comes from, and its limits').click();
    await expect(page.getByText(/6 of 6 budgets lack the valid evidence/)).toBeVisible();
    await expect(
      page.getByText(/0 of 3 planned runs recorded\. Only 0 of 3/).first(),
    ).toBeVisible();
    // A cancelled capture is announced before any numbers, with the recovery command.
    await page.getByRole('button', { name: 'Open evidence' }).click();
    data.completion = 'cancelled';
    await page.getByLabel('Experiment bundle').setInputFiles({
      name: 'cancelled.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
    await page.getByRole('button', { name: 'Analyze evidence' }).click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    const notice = page.getByRole('status').filter({ hasText: 'This run was cancelled.' });
    await expect(notice).toContainText('0 trials were recorded of 36 planned');
    await expect(notice).toContainText('resourcefitlens cleanup --ledger');
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze();
    expect(audit.violations).toEqual([]);
  } finally {
    await s.close();
  }
});
test('contract errors stop malformed evidence before upload and before rendering @live', async ({
  page,
}) => {
  const s = await session();
  const uploads: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/compare')) uploads.push(r.url());
  });
  try {
    await page.goto(s.url);
    await page.getByRole('button', { name: 'Open evidence' }).click();
    const parsed: unknown = JSON.parse(await readFile('fixtures/illustrative.json', 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('Expected object fixture');
    const upload = (data: object) =>
      page.getByLabel('Experiment bundle').setInputFiles({
        name: 'experiment.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      });
    await upload({ ...parsed, schemaVersion: 2 });
    await page.getByRole('button', { name: 'Analyze evidence' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'uses experiment format 2. This ResourceFitLens build reads format 1 only.',
    );
    expect(uploads).toEqual([]);
    const report: unknown = JSON.parse(await readFile('packages/contracts/demo.json', 'utf8'));
    if (typeof report !== 'object' || report === null) throw new Error('Expected report');
    await page.route('**/api/compare', (route) =>
      route.fulfill({ json: { ...report, cells: [], warnings: 'not a list' } }),
    );
    await upload(parsed);
    await page.getByRole('button', { name: 'Analyze evidence' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'The report did not match the expected format at /warnings',
    );
    expect(uploads).toHaveLength(1);
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByText('Imported evidence', { exact: true })).toHaveCount(0);
  } finally {
    await s.close();
  }
});
test('project site uses only bundled illustrative data and states the release boundary', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('http://127.0.0.1:5174/resourcefitlens/');
  await page.getByRole('link', { name: 'Try it in the browser' }).click();
  await expect(
    page.getByRole('heading', { name: '1.9.0 runs out of memory at this limit. 1.8.2 passes.' }),
  ).toBeVisible();
  // No visitor upload, hosted experiment or local session: one origin and no API calls.
  expect(requests.filter((url) => new URL(url).origin !== 'http://127.0.0.1:5174')).toEqual([]);
  expect(requests.filter((url) => new URL(url).pathname.includes('/api/'))).toEqual([]);
  await expect(page.getByRole('link', { name: 'Download the latest release' })).toHaveAttribute(
    'href',
    /\/releases\/latest$/,
  );
});
test('site explorer, accessibility and mobile', async ({ page }) => {
  // Without a stored choice the theme follows the system; these journeys start dark.
  await page.emulateMedia({ colorScheme: 'dark' });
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
  await page.getByRole('link', { name: 'Try it in the browser' }).click();
  await expect(
    page.getByRole('heading', { name: '1.9.0 runs out of memory at this limit. 1.8.2 passes.' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('site-mobile.png'), fullPage: true });
});
test('install commands and agent setup work with the keyboard', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/resourcefitlens/');
  const install = page.getByRole('region', { name: 'Install commands' });
  await page.getByRole('tab', { name: 'macOS' }).click();
  await expect(install).toContainText('/resourcefitlens/releases/download/v');
  await expect(install).toContainText('aarch64-apple-darwin');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Linux' })).toBeFocused();
  await expect(install).toContainText('x86_64-unknown-linux-gnu');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'From source' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(install).toContainText('pnpm install --frozen-lockfile');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'macOS' })).toBeFocused();
  const agents = page.getByRole('region', { name: 'Agent setup' });
  await expect(agents).toContainText('claude mcp add resourcefitlens -- resourcefitlens mcp');
  await page.getByRole('tab', { name: 'Codex' }).click();
  await expect(agents).toContainText('codex mcp add resourcefitlens -- resourcefitlens mcp');
});
async function smallestVisibleFontSize(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const hasText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      if (!hasText || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || el.closest('.sr-only,[aria-hidden="true"]')) continue;
      min = Math.min(min, parseFloat(style.fontSize));
    }
    return min;
  });
}
test('accessibility baseline: text floor and keyboard list', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: '1.9.0 runs out of memory at this limit. 1.8.2 passes.' }),
  ).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
  // The list is one tab stop; the arrow keys choose within it, Home and End jump.
  const options = page.getByRole('option');
  await options.first().focus();
  await page.keyboard.press('End');
  await expect(options.last()).toBeFocused();
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  await expect(options.first()).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('Home');
  await expect(options.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('heading', { name: /^1.9.0 is too slow at this limit/ }),
  ).toBeVisible();
});
test('theme follows the system and survives blocked storage', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(
    page.getByRole('heading', { name: '1.9.0 runs out of memory at this limit. 1.8.2 passes.' }),
  ).toBeVisible();
});
test('site keeps one heading outline and the text floor', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/resourcefitlens/');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(
    page.getByRole('heading', {
      level: 3,
      name: '1.9.0 fails at 4 of 6 limits that 1.8.2 passed.',
    }),
  ).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
});

test('creator attribution is accessible on app and site with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const url of ['http://127.0.0.1:5173/', 'http://127.0.0.1:5174/resourcefitlens/']) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: colorScheme === 'light' ? 390 : 1536, height: 960 });
      await page.goto(url);
      const credit = page.getByRole('link', {
        name: 'Made with love by Andreas Armanious — GitHub profile',
      });
      await expect(credit).toHaveCount(1);
      await expect(credit).toHaveAttribute('href', 'https://github.com/straumandi');
      await credit.scrollIntoViewIfNeeded();
      await expect(credit).toBeVisible();
      await credit.focus();
      await expect(credit).toBeFocused();
      await expect(credit).toHaveCSS('outline-style', 'solid');
      await credit.hover();
      await expect(credit.locator('.creator-heart')).toHaveCSS('animation-name', 'none');
      const heartRed = colorScheme === 'dark' ? 'rgb(255, 59, 59)' : 'rgb(225, 29, 46)';
      await expect(credit.locator('.creator-heart')).toHaveCSS('color', heartRed);
      await expect(credit.locator('.creator-heart')).toHaveCSS('fill', heartRed);
      const box = await credit.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: preview(
          'creator-resourcefitlens-' +
            colorScheme +
            (url.includes('5174') ? '-site.png' : '-app.png'),
        ),
        fullPage: false,
      });
    }
  }
});

test('experiment console stays readable and scrollable across layouts', async ({ page }) => {
  // Twelve app/site/theme/viewport combinations each include an axe audit.
  test.setTimeout(60000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 1200 });
      for (const url of ['http://127.0.0.1:5173/', 'http://127.0.0.1:5174/resourcefitlens/']) {
        await page.goto(url);
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${colorScheme} ${width}px ${url}`,
        ).toBeLessThanOrEqual(width);
        const logo = page.locator('.brand .mark').first();
        expect(
          await logo.evaluate(
            (el) => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0,
          ),
        ).toBe(true);
        if (width === 360) {
          // The list and the answer take turns, and focus follows.
          const first = page.getByRole('option').first();
          await first.click();
          await expect(first).toBeHidden();
          await expect(page.getByRole('region', { name: 'Selected limit' })).toBeFocused();
          await page.getByRole('button', { name: 'Run 1 of 1.9.0' }).click();
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          await audit(page);
          await page.getByRole('button', { name: 'All limits' }).click();
          await expect(first).toBeFocused();
        }
        await audit(page);
        await page.goto(url);
        await page.screenshot({
          path: preview(
            `redesign-${url.includes('5174') ? 'site' : 'app'}-${colorScheme}-${width}.png`,
          ),
          fullPage: true,
        });
        if (width === 1280 && url.includes('5174')) {
          const hero = await page.locator('.s-hero').boundingBox();
          if (!hero) throw new Error('Expected visible hero');
          await page.screenshot({
            path: preview(`hero-${colorScheme}.png`),
            fullPage: true,
            clip: { x: 0, y: 0, width, height: Math.ceil(hero.y + hero.height) },
          });
        }
      }
    }
  }
});

test('omitted optional health evidence stays unknown @live', async ({ page }) => {
  const s = await session();
  const report = parseReport(JSON.parse(await readFile('packages/contracts/demo.json', 'utf8')));
  const trial = report.cells[0].candidate.trials[0];
  delete trial.generatorHealthy;
  delete trial.oomKilled;
  await page.route('**/api/report', (route) => route.fulfill({ json: report }));
  try {
    await page.goto(s.url);
    await page.getByRole('button', { name: 'Run 1 of 1.9.0' }).click();
    await expect(fact(page, 'Load generator healthy')).toHaveText('Unknown');
    await expect(fact(page, 'Out-of-memory stop (OOMKilled)')).toHaveText('Unknown');
  } finally {
    await s.close();
  }
});
test('sampled resource evidence is labelled and missing samples stay unavailable @live', async ({
  page,
}) => {
  const s = await session();
  const report = parseReport(JSON.parse(await readFile('packages/contracts/demo.json', 'utf8')));
  const trial = report.cells[0].candidate.trials[0];
  const sampled = {
    source: 'docker-engine-stats-stream',
    phase: 'measured',
    samples: 11,
    firstRead: '2026-10-25T03:16:10Z',
    lastRead: '2026-10-25T03:16:20Z',
    peakWorkingSetMiB: 23.5,
    cpuSeconds: 4.1,
    cpuUtilization: 0.4127,
    periods: 99,
    throttledPeriods: 0,
    throttledSeconds: 0,
  };
  trial.peakMemoryMiB = 23.5;
  trial.targetResources = sampled;
  trial.generatorResources = { ...sampled, samples: 10, cpuUtilization: 0.0008, periods: null };
  await page.route('**/api/report', (route) => route.fulfill({ json: report }));
  try {
    await page.goto(s.url);
    await page.getByRole('button', { name: 'Run 1 of 1.9.0' }).click();
    await expect(
      page.getByText('The peak memory is the largest of 11 samples. Short spikes can be missed.'),
    ).toBeVisible();
    await expect(fact(page, 'CPU used, of its limit')).toHaveText('41.3%');
    await expect(fact(page, 'CPU slowed down')).toHaveText('0 of 99');
    await expect(fact(page, 'CPU used by the load generator')).toHaveText('0.08%');
    await expect(fact(page, 'Resource samples')).toHaveText(
      '11 of the release, 10 of the load generator',
    );
    await page.getByRole('button', { name: 'Run 1 of 1.8.2' }).click();
    await expect(fact(page, 'CPU used, of its limit')).toHaveText('not measured');
    await expect(fact(page, 'Resource samples')).toHaveText('not measured');
  } finally {
    await s.close();
  }
});

test('browser run: review, consent, follow, cancel, recover and inspect a run @live', async ({
  page,
}) => {
  const s = await experimentSession({ hold: true });
  try {
    await page.goto(s.url);
    const panel = page.getByRole('region', { name: 'Run an experiment' });
    await expect(panel.getByText('Runs enabled')).toBeVisible();
    await expect(panel).toContainText('resourcefitlens-fixture:candidate');
    await expect(panel).toContainText('(compare with the terminal)');
    const start = panel.getByRole('button', { name: 'Start run' });
    await expect(start).toBeDisabled();
    // Keyboard-only consent and start.
    await panel.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await expect(start).toBeEnabled();
    await start.focus();
    await page.keyboard.press('Enter');
    const progress = page.getByRole('group', { name: 'Run progress' });
    await expect(progress.locator('[aria-current="step"]')).toHaveText('Measuring', {
      timeout: 15000,
    });
    await expect(progress).toContainText('now 128-1 · baseline · repetition 1');
    await audit(page);
    // A reload loses nothing: the session lists its runs.
    await page.reload();
    await expect(page.getByRole('group', { name: 'Run progress' })).toContainText(
      'Run in progress',
    );
    await page.getByRole('button', { name: 'Cancel run' }).click();
    await expect(page.getByRole('group', { name: 'Run progress' })).toContainText('Cancelled', {
      timeout: 15000,
    });
    await expect(page.getByRole('group', { name: 'Run progress' })).toContainText(
      'Evidence saved as run-',
    );
    await page.getByRole('button', { name: 'Inspect evidence' }).click();
    await expect(page.getByText('Measured run · this session')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Report verdict' })).toContainText(
      'inconclusive CLI exit code 2',
    );
    await expect(
      page.getByRole('status').filter({ hasText: 'This run was cancelled.' }),
    ).toBeVisible();
    // Both themes through the app's own toggle.
    for (let i = 0; i < 2; i++) {
      const next =
        (await page.locator('html').getAttribute('data-theme')) === 'dark' ? 'light' : 'dark';
      await page
        .getByRole('button', { name: `Switch to ${next} theme` })
        .first()
        .click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', next);
      await audit(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: preview('run-mobile.png'), fullPage: true });
  } finally {
    await s.close();
  }
});

test('browser run: a completed run is inspected as measured evidence @live', async ({ page }) => {
  const s = await experimentSession();
  try {
    await page.goto(s.url);
    const panel = page.getByRole('region', { name: 'Run an experiment' });
    await panel.getByRole('checkbox').check();
    await panel.getByRole('button', { name: 'Start run' }).click();
    const progress = page.getByRole('group', { name: 'Run progress' });
    await expect(progress).toContainText('Complete', { timeout: 30000 });
    await expect(progress).toContainText('2 of 2 trials recorded');
    await page.getByRole('button', { name: 'Inspect evidence' }).click();
    await expect(page.getByText('Measured run · this session')).toBeVisible();
    // A finished run offers the reviewed plan again for another run.
    await panel.getByText('Review the plan and run it again').click();
    await expect(panel.getByRole('button', { name: 'Start run' })).toBeDisabled();
    await page.screenshot({ path: preview('run-complete.png'), fullPage: true });
  } finally {
    await s.close();
  }
});

test('browser run: an analysis-only session previews plans without a start control @live', async ({
  page,
}) => {
  const s = await experimentSession({ allowRuns: false });
  try {
    await page.goto(s.url);
    const panel = page.getByRole('region', { name: 'Run an experiment' });
    await expect(panel.getByText('Preview only')).toBeVisible();
    await expect(panel).toContainText('--allow-runs');
    await expect(panel.getByRole('button', { name: 'Start run' })).toHaveCount(0);
    await audit(page);
  } finally {
    await s.close();
  }
});

test('keyboard only: dialogs return focus to the control that opened them', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Export', 'Open evidence']) {
    const trigger = page.getByRole('button', { name });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  // Empty search: the next action is reachable and restores the list.
  await page.getByPlaceholder('Find a limit').fill('9999');
  const clear = page.getByRole('button', { name: 'Clear search and filter' });
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toHaveCount(0);
});

test('browser run: a pending or refused plan selection never retains consent for the previous plan', async ({
  page,
}) => {
  const s = await experimentSession();
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const info = parseSessionInfo(await (await s.api('/session')).json());
    info.plans.push({ ...info.plans[0], id: 'plan-2', name: 'Second plan' });
    await page.route('**/api/session', (route) => route.fulfill({ json: info }));
    await page.route('**/api/plans/plan-2', async (route) => {
      await pending;
      await route.fulfill({ status: 404, json: { error: 'Plan unavailable' } });
    });
    await page.goto(s.url);
    const panel = page.getByRole('region', { name: 'Run an experiment' });
    await panel.getByRole('checkbox').check();
    await expect(panel.getByRole('button', { name: 'Start run' })).toBeEnabled();
    await panel.getByRole('combobox', { name: 'Plan' }).selectOption('plan-2');
    await expect(panel.getByRole('button', { name: 'Start run' })).toHaveCount(0);
    release();
    await expect(panel.getByRole('alert')).toContainText('Plan unavailable');
    await expect(panel.getByRole('button', { name: 'Start run' })).toHaveCount(0);
    await panel.getByRole('combobox', { name: 'Plan' }).selectOption('plan-1');
    await expect(panel.getByRole('button', { name: 'Start run' })).toBeDisabled();
    await expect(panel.getByRole('alert')).toHaveCount(0);
  } finally {
    release();
    await s.close();
  }
});

test('browser run: a session description failure is reported, not hidden', async ({ page }) => {
  const s = await experimentSession();
  try {
    await page.route('**/api/session', (route) =>
      route.fulfill({ status: 500, json: { error: 'Session description unavailable' } }),
    );
    await page.goto(s.url);
    await expect(
      page.getByRole('alert').filter({ hasText: 'Session description unavailable' }),
    ).toBeVisible();
  } finally {
    await s.close();
  }
});
