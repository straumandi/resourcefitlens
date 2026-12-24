// The sentences of the inspector, without a browser: they must not claim more than the evidence.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parseReport, type Report } from '../../packages/contracts';
import { answer, opening, reason, releaseNames, rules } from '../../packages/ui/wording';

const sample = parseReport(JSON.parse(readFileSync('packages/contracts/demo.json', 'utf8')));
const changed = (change: (r: Report) => void) => {
  const r = structuredClone(sample);
  change(r);
  return r;
};
const all = (r: Report) => {
  const n = releaseNames(r);
  return { ...opening(r, n), ...answer(r.cells[0], r, n), line: reason(r.cells[0], r, n) };
};

test('release names are versions only when the image is the same', () => {
  const names = (baseline: string, candidate: string) =>
    releaseNames(
      changed((r) => {
        r.experiment.baseline = baseline;
        r.experiment.candidate = candidate;
      }),
    );
  expect(names('shop:1.8.2 (illustrative)', 'shop:1.9.0')).toEqual({
    baseline: '1.8.2',
    candidate: '1.9.0',
  });
  const digest = (c: string) => `reg:5000/shop@sha256:${c.repeat(64)}`;
  expect(names(digest('a'), digest('b')).baseline).toBe('aaaaaaaaaaaa');
  const generic = { baseline: 'the baseline', candidate: 'the candidate' };
  // Another image, the same tag, no tag behind a registry port, and an unreadable long tag.
  expect(names('shop:1', 'cart:2')).toEqual(generic);
  expect(names('shop:1', 'shop:1')).toEqual(generic);
  expect(names('reg:5000/shop', 'reg:5000/shop:2')).toEqual(generic);
  expect(names('shop:1', `shop:${'x'.repeat(60)}`)).toEqual(generic);
});

test('the example is described with its counts and its passing limits', () => {
  expect(all(sample)).toMatchObject({
    title: '1.9.0 runs out of memory at this limit. 1.8.2 passes.',
    line: 'Out of memory in 3 of 3 runs',
    rest: 'It passes at 256 MiB with 1 CPU and 512 MiB with 1 CPU. This holds for the tested load only.',
  });
  expect(opening(sample, releaseNames(sample)).title).toBe(
    '1.9.0 fails at 4 of 6 limits that 1.8.2 passed.',
  );
  expect(rules(sample)).toEqual({
    run: '95% of the answers take 300 ms or less, and at most 1% of the requests fail',
    release: 'All 3 planned runs are recorded, at least 3 are valid, and none fails',
  });
});

test('an exit code is not called an out-of-memory stop, and mixed failures stay mixed', () => {
  const exited = changed((r) => {
    for (const t of r.cells[0].candidate.trials) t.outcome = 'target_failed';
  });
  expect(all(exited).title).toBe('1.9.0 stops with an error at this limit. 1.8.2 passes.');
  expect(all(exited).why).toContain("The exit code alone doesn't say that memory was the reason.");
  const mixed = changed((r) => {
    r.cells[0].candidate.trials[0].outcome = 'target_failed';
  });
  expect(all(mixed).title).toBe('1.9.0 fails at this limit. 1.8.2 passes.');
  expect(all(mixed).line).toBe('Failed in 3 of 3 runs');
});

test('a slow run is explained even when the median run is fast enough', () => {
  const r = changed((x) => {
    const g = x.cells[1].candidate;
    g.failedTrials = 1;
    g.medianTrialP95Ms = 120;
    g.trials[1] = { ...g.trials[1], outcome: 'pass', p95Ms: 120 };
    g.trials[2] = { ...g.trials[2], outcome: 'pass', p95Ms: 120 };
  });
  const { why } = answer(r.cells[1], r, releaseNames(r));
  expect(why).toBe(
    'In 1 of 3 valid runs of 1.9.0, more than 5% of the answers took longer than 300 ms. 1.8.2 passed all 3 valid runs.',
  );
});

test('missing evidence and an unfinished run never read as a pass', () => {
  const open = changed((r) => {
    for (const c of r.cells) {
      c.outcome = 'inconclusive';
      c.candidate.outcome = 'inconclusive';
      c.candidate.validTrials = 1;
    }
  });
  expect(opening(open, releaseNames(open)).title).toBe(
    'There is not enough evidence to compare the releases.',
  );
  expect(all(open).why).toContain('Missing evidence never counts as a pass.');
  expect(all(open).line).toBe('Not enough valid runs of 1.9.0');
  for (const completion of ['cancelled', 'failed'] as const) {
    const cut = changed((r) => {
      r.experiment.completion = completion;
    });
    const text = opening(cut, releaseNames(cut));
    expect(text.title).toMatch(/so it can't pass\.$/);
    expect(text.rest).toContain('1.9.0 already failed at 4 limits that 1.8.2 passed.');
  }
});

test('no regression, both failing and an improvement', () => {
  const to = (
    outcome: Report['cells'][number]['outcome'],
    a: 'pass' | 'fail',
    b: 'pass' | 'fail',
  ) =>
    changed((r) => {
      for (const c of r.cells) {
        c.outcome = outcome;
        c.baseline.outcome = a;
        c.candidate.outcome = b;
      }
    });
  const title = (r: Report) => opening(r, releaseNames(r)).title;
  expect(title(to('stable', 'pass', 'pass'))).toBe('1.9.0 passes all 6 limits that 1.8.2 passed.');
  expect(title(to('both_fail', 'fail', 'fail'))).toBe('Both releases fail at all 6 tested limits.');
  expect(title(to('improved', 'fail', 'pass'))).toBe('1.9.0 passes at limits where 1.8.2 fails.');
  expect(all(to('both_fail', 'fail', 'fail')).why).toContain("this doesn't show a new problem");
});
