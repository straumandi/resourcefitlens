// Deterministic visual baselines for critical app/site views and launch-specific states.
// Live states use the production build with every /api response fixed, a fixed clock and
// fixed data, so only rendering can change a screenshot. Run with `pnpm test:visual`.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  parseReport,
  type PlanPreview,
  type Report,
  type RunStatus,
  type SessionInfo,
} from '../../packages/contracts';

const sample = parseReport(JSON.parse(readFileSync('packages/contracts/demo.json', 'utf8')));
const app = 'http://127.0.0.1:4173/';
const site = 'http://127.0.0.1:4174/resourcefitlens/';
type Theme = 'light' | 'dark';

async function open(page: Page, url: string, theme: Theme) {
  await page.clock.setFixedTime(new Date('2026-10-26T12:00:00Z'));
  await page.addInitScript((t) => localStorage.setItem('resourcefitlens-theme', t), theme);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
}
const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });

// A measured-looking report derived from the bundled sample; decisions are unchanged.
function measured(change: (r: Report) => void = () => {}): Report {
  const r: Report = structuredClone(sample);
  r.experiment.source =
    'experimental Docker/k6 capture; target and generator sampled via Engine stats';
  r.experiment.host = 'Docker Desktop / arm64 / Engine 29.8.2 API 1.56 / 14 CPUs / cgroup 2';
  change(r);
  return r;
}
const digest = 'd2f44273edef38696373e5c52783e15598aeddbe01d5da24bdf132bd6d1fa89d';
const plan: PlanPreview = {
  summary: { id: 'plan-1', name: 'Checkout service budgets', digest, totalTrials: 12 },
  baseline: 'registry.example.test/checkout:1.41.0',
  candidate: 'registry.example.test/checkout:1.42.0-rc.1',
  port: 3000,
  healthPath: '/health',
  workload: {
    kind: 'script',
    name: 'checkout.js',
    sha256: '9c1e4b0f2a7d3e6c8b5a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c',
    bytes: 1180,
    imports: ['k6/http', 'k6'],
    setup: true,
    teardown: false,
  },
  budgets: [
    { id: '256-05', memoryMiB: 256, cpu: 0.5 },
    { id: '512-1', memoryMiB: 512, cpu: 1 },
  ],
  policy: { minValidTrials: 3, allowedFailures: 0, p95MaxMs: 250, errorRateMax: 0.01 },
  repetitions: 3,
  warmupSeconds: 2,
  durationSeconds: 20,
  requestsPerSecond: 20,
  measuredSeconds: 240,
  warmupTotalSeconds: 24,
  risks: [
    'The script is code: it runs in the k6 generator container with access to the target network.',
    'Runs the baseline and candidate images on the selected local Docker engine under the listed limits.',
  ],
};
const runBase: RunStatus = {
  id: '6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  planId: 'plan-1',
  planDigest: digest,
  phase: 'measuring',
  current: { budgetId: '512-1', variant: 'candidate', repetition: 2 },
  completedTrials: 7,
  totalTrials: 12,
  cancelRequested: false,
  context: {
    dockerContext: 'desktop-linux',
    engineVersion: '29.8.2',
    apiVersion: '1.56',
    operatingSystem: 'Docker Desktop',
    architecture: 'arm64',
    cgroupVersion: '2',
    cpus: 14,
    memoryBytes: 8318976000,
    baselineImage: 'sha256:' + 'a1'.repeat(32),
    candidateImage: 'sha256:' + 'b2'.repeat(32),
    generatorImage: 'sha256:' + 'c3'.repeat(32),
  },
  error: null,
  residual: [],
  output: null,
  revision: 31,
  events: [
    { sequence: 29, phase: 'preparing', message: '512 MiB / 1 CPU · candidate · repetition 2' },
    { sequence: 30, phase: 'readiness', message: 'Readiness' },
    { sequence: 31, phase: 'measuring', message: 'Measuring' },
  ],
};
interface Live {
  report?: Report | 'down';
  session?: SessionInfo;
  run?: RunStatus;
  runDown?: boolean;
}
async function live(page: Page, theme: Theme, options: Live = {}) {
  const session: SessionInfo = options.session ?? {
    capability: 'experiments',
    capabilityReason:
      'Started with resourcefitlens session --allow-runs; each start needs consent for the reviewed plan.',
    plans: [plan.summary],
    maxActiveRuns: 1,
  };
  let polls = 0;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname === '/api/report')
      return options.report === 'down'
        ? json({ error: 'Session unavailable.' }, 503)
        : json(options.report ?? sample);
    if (url.pathname === '/api/session') return json(session);
    if (url.pathname === '/api/plans/plan-1') return json(plan);
    if (url.pathname === '/api/runs') return json({ runs: options.run ? [options.run] : [] });
    if (url.pathname.startsWith('/api/runs/') && options.run) {
      polls++;
      if (options.runDown && polls > 0) return route.abort('connectionrefused');
      return json(options.run);
    }
    return json({ error: 'Not mocked' }, 404);
  });
  await open(page, `${app}#session=visual-test`, theme);
}

for (const theme of ['light', 'dark'] as const) {
  test(`recorded sample (${theme})`, async ({ page }) => {
    await open(page, app, theme);
    await expect(
      page.getByRole('heading', { name: '1.9.0 fails at 4 of 6 limits that 1.8.2 passed.' }),
    ).toBeVisible();
    await shot(page, `app-sample-${theme}`);
  });
  test(`project site (${theme})`, async ({ page }) => {
    await open(page, site, theme);
    await expect(
      page.getByRole('heading', { name: 'Ship the change. Know its limits.' }),
    ).toBeVisible();
    await shot(page, `site-${theme}`);
  });
}

test('phone layout (dark)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, 'dark');
  await expect(
    page.getByRole('heading', { name: '1.9.0 fails at 4 of 6 limits that 1.8.2 passed.' }),
  ).toBeVisible();
  await shot(page, 'app-phone-dark');
});

test('one limit on a phone (dark)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, 'dark');
  await page.getByRole('option', { name: /^128 MiB, 0.5 CPU/ }).click();
  await page.getByRole('button', { name: 'Run 1 of 1.9.0' }).click();
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, 'app-phone-detail-dark');
});

test('measured evidence with a run plan to review (light)', async ({ page }) => {
  await live(page, 'light', { report: measured() });
  await expect(
    page.getByRole('heading', { name: /Review Checkout service budgets/ }),
  ).toBeVisible();
  await shot(page, 'run-review-light');
});

test('preview-only session (dark)', async ({ page }) => {
  await live(page, 'dark', {
    session: {
      capability: 'analysis',
      capabilityReason:
        'Plans are preview-only; restart with resourcefitlens session --allow-runs to run them.',
      plans: [plan.summary],
      maxActiveRuns: 1,
    },
  });
  await expect(page.getByText('Preview only')).toBeVisible();
  await shot(page, 'run-preview-only-dark');
});

test('run in progress (light)', async ({ page }) => {
  await live(page, 'light', { run: runBase });
  await expect(page.locator('[aria-current="step"]')).toHaveText('Measuring');
  await shot(page, 'run-measuring-light');
});

test('run cancelling after a lost connection (dark)', async ({ page }) => {
  await live(page, 'dark', { run: { ...runBase, cancelRequested: true }, runDown: true });
  await expect(page.getByText(/Connection to the local service lost/)).toBeVisible({
    timeout: 10_000,
  });
  await shot(page, 'run-connection-lost-dark');
});

test('run whose cleanup failed (dark)', async ({ page }) => {
  await live(page, 'dark', {
    run: {
      ...runBase,
      phase: 'cleanupFailed',
      current: null,
      cancelRequested: true,
      error:
        "Owned resources remain: container looks-owned (carries this run's label but not its name prefix; not removed). The evidence was saved. Recover with: resourcefitlens cleanup --ledger runs/run-6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.owned.json",
      residual: [
        "container looks-owned (carries this run's label but not its name prefix; not removed)",
      ],
      output: 'run-6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.json',
    },
  });
  await expect(page.getByText('Owned resources may remain.')).toBeVisible();
  await shot(page, 'run-cleanup-failed-dark');
});

test('cancelled capture is announced before any numbers (light)', async ({ page }) => {
  await live(page, 'light', {
    report: measured((r) => {
      r.experiment.completion = 'cancelled';
      r.verdict = {
        ...r.verdict,
        outcome: 'inconclusive',
        exitCode: 2,
        summary: 'The capture was cancelled; no budget can pass.',
      };
    }),
  });
  await expect(page.getByText('This run was cancelled.')).toBeVisible();
  await shot(page, 'cancelled-light');
});

test('local service unavailable (dark)', async ({ page }) => {
  await live(page, 'dark', { report: 'down' });
  await expect(page.getByRole('alert').first()).toBeVisible();
  await shot(page, 'service-down-dark');
});

test('long identifiers wrap (dark)', async ({ page }) => {
  await live(page, 'dark', {
    report: measured((r) => {
      r.experiment.baseline = `registry.internal.example.test/platform/checkout-service-${'very-long-segment-'.repeat(8)}baseline:2026.10.26`;
      r.experiment.candidate = `registry.internal.example.test/platform/checkout-service-${'very-long-segment-'.repeat(8)}candidate:2026.10.26-rc.1`;
    }),
  });
  await expect(page.getByText(/very-long-segment/).first()).toBeVisible();
  await shot(page, 'long-identifiers-dark');
});

test('empty search offers a way back (light)', async ({ page }) => {
  await open(page, app, 'light');
  await page.getByPlaceholder('Find a limit').fill('9999');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
  await shot(page, 'empty-search-light');
});

test('export review dialog (dark)', async ({ page }) => {
  await open(page, app, 'dark');
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveScreenshot('export-dialog-dark.png');
});
