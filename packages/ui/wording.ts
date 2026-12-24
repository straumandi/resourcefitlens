// Plain sentences for an experiment, derived only from the report's computed outcomes and
// measurements. The limits of the evidence stay in the words: an exit code is not proof of an
// out-of-memory stop, missing evidence is never a pass, and a pass is not a sizing advice.
import type { Budget, Cell, EvaluatedTrial, Group, GroupOutcome, Report } from '../contracts';
import type { TrialOutcome, VerdictOutcome } from '../contracts';
import type { Tone } from './workbench';

export interface Names {
  baseline: string;
  candidate: string;
}
interface Word {
  word: string;
  tone: Tone;
}
export const releaseWords: Record<GroupOutcome, Word> = {
  pass: { word: 'passes', tone: 'good' },
  fail: { word: 'fails', tone: 'bad' },
  inconclusive: { word: 'not decided', tone: 'neutral' },
};
export const verdictWords: Record<VerdictOutcome, Word> = {
  pass: { word: 'pass', tone: 'good' },
  regression: { word: 'regression', tone: 'bad' },
  inconclusive: { word: 'inconclusive', tone: 'warn' },
};
const trialWords: Record<TrialOutcome, Word> = {
  pass: { word: 'passed', tone: 'good' },
  oom: { word: 'out of memory', tone: 'bad' },
  target_failed: { word: 'stopped with an error', tone: 'bad' },
  threshold_failed: { word: 'over the threshold', tone: 'bad' },
  inconclusive: { word: 'evidence missing', tone: 'warn' },
  invalid: { word: 'did not count', tone: 'warn' },
};

const round = (v: number) => Number(v.toFixed(1)).toLocaleString('en-US');
export const ms = (v: number | null | undefined) => (v == null ? 'not measured' : `${round(v)} ms`);
export const mib = (v: number | null | undefined) =>
  v == null ? 'not measured' : `${round(v)} MiB`;
/** Small shares keep enough digits that 0.04 % never reads as zero. */
export const percent = (v: number | null | undefined) =>
  v == null ? 'not measured' : `${Number((v * 100).toPrecision(3))}%`;
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const limit = (b: Budget) => `${round(b.memoryMiB)} MiB, ${b.cpu} CPU`;

/** `name` and `version` of an image reference; a registry port is not a tag. */
function image(reference: string): { name: string; version: string } {
  const plain = reference.replace(/\s*\(.*\)$/, '').trim();
  const digest = plain.indexOf('@');
  if (digest > 0) {
    const value = plain.slice(digest + 1).replace(/^sha256:/, '');
    return { name: plain.slice(0, digest), version: value.slice(0, 12) };
  }
  const colon = plain.lastIndexOf(':');
  return colon > plain.lastIndexOf('/')
    ? { name: plain.slice(0, colon), version: plain.slice(colon + 1) }
    : { name: plain, version: '' };
}
/** Short names for the two releases: their versions when only those differ. */
export function releaseNames(report: Report): Names {
  const [a, b] = [image(report.experiment.baseline), image(report.experiment.candidate)];
  const usable = (s: string) => s.length > 0 && s.length <= 24;
  if (a.name === b.name && a.version !== b.version && usable(a.version) && usable(b.version))
    return { baseline: a.version, candidate: b.version };
  return { baseline: 'the baseline', candidate: 'the candidate' };
}

/** Why one run failed or passed, in one or two words. */
export function runWord(t: EvaluatedTrial, report: Report): Word {
  if (t.outcome !== 'threshold_failed') return trialWords[t.outcome];
  const { p95MaxMs, errorRateMax } = report.experiment.policy;
  const slow = t.p95Ms != null && t.p95Ms > p95MaxMs;
  const errors = t.errorRate != null && t.errorRate > errorRateMax;
  return {
    word:
      slow && errors
        ? 'too slow, too many errors'
        : slow
          ? 'too slow'
          : errors
            ? 'too many errors'
            : 'over the threshold',
    tone: 'bad',
  };
}
/** What the failed runs of one release have in common, or null when they differ. */
function failure(g: Group, report: Report): string | null {
  const words = new Set(
    g.trials.filter((t) => t.valid && t.outcome !== 'pass').map((t) => runWord(t, report).word),
  );
  const [word] = words;
  return words.size === 1 && word ? word : null;
}
const failedRuns = (g: Group, report: Report) => {
  const word = failure(g, report);
  return `${word ? capital(word) : 'Failed'} in ${g.failedTrials} of ${count(g.validTrials, 'run', 'runs')}`;
};

/** One line for the list. */
export function reason(c: Cell, report: Report, names: Names): string {
  switch (c.outcome) {
    case 'regression':
    case 'both_fail':
      return failedRuns(c.candidate, report);
    case 'improved':
      return `${capital(names.baseline)}: ${failedRuns(c.baseline, report).toLowerCase()}`;
    case 'stable':
      return c.baseline.medianTrialP95Ms == null
        ? 'Both passed'
        : `${ms(c.baseline.medianTrialP95Ms)} with ${names.baseline}`;
    case 'inconclusive': {
      const open = (['baseline', 'candidate'] as const).filter(
        (v) => c[v].outcome === 'inconclusive',
      );
      return open.length === 1
        ? `Not enough valid runs of ${names[open[0]]}`
        : 'Not enough valid runs of either release';
    }
  }
}

const verbs: Record<string, string> = {
  'out of memory': 'runs out of memory',
  'stopped with an error': 'stops with an error',
  'too slow': 'is too slow',
  'too many errors': 'answers with too many errors',
  'too slow, too many errors': 'is too slow and answers with too many errors',
};
/** What was observed for one failing release, with the measured value next to the threshold. */
function observed(g: Group, name: string, c: Cell, report: Report): string {
  const { p95MaxMs, errorRateMax } = report.experiment.policy;
  const runs = `${g.failedTrials} of ${count(g.validTrials, 'valid run', 'valid runs')}`;
  switch (failure(g, report)) {
    case 'out of memory':
      return `Docker recorded an out-of-memory stop in ${runs} of ${name}, with a limit of ${mib(c.budget.memoryMiB)}.`;
    case 'stopped with an error':
      return `The container of ${name} ended with an error in ${runs}. The exit code alone doesn't say that memory was the reason.`;
    case 'too slow':
      return [
        `In ${runs} of ${name}, more than 5% of the answers took longer than ${ms(p95MaxMs)}.`,
        g.medianTrialP95Ms != null &&
          g.medianTrialP95Ms > p95MaxMs &&
          `In its median run, 95% took up to ${ms(g.medianTrialP95Ms)}.`,
      ]
        .filter(Boolean)
        .join(' ');
    case 'too many errors':
      return `More than ${percent(errorRateMax)} of the requests to ${name} failed in ${runs}.`;
    default:
      return `${capital(name)} failed in ${runs}, not always in the same way.`;
  }
}
const passed = (g: Group, name: string) =>
  g.failedTrials
    ? `${capital(name)} passed ${g.validTrials - g.failedTrials} of ${count(g.validTrials, 'valid run', 'valid runs')}, which is enough.`
    : `${capital(name)} passed ${g.validTrials === 1 ? 'its only valid run' : `all ${g.validTrials} valid runs`}.`;

/** The finding for one limit: a headline and what was observed. */
export function answer(c: Cell, report: Report, n: Names): { title: string; why: string } {
  const verb = (g: Group) => verbs[failure(g, report) ?? ''] ?? 'fails';
  switch (c.outcome) {
    case 'regression':
      return {
        title: `${capital(n.candidate)} ${verb(c.candidate)} at this limit. ${capital(n.baseline)} passes.`,
        why: `${observed(c.candidate, n.candidate, c, report)} ${passed(c.baseline, n.baseline)}`,
      };
    case 'improved':
      return {
        title: `${capital(n.candidate)} passes at this limit. ${capital(n.baseline)} ${verb(c.baseline)}.`,
        why: `${observed(c.baseline, n.baseline, c, report)} ${passed(c.candidate, n.candidate)}`,
      };
    case 'both_fail':
      return {
        title: 'Both releases fail at this limit.',
        why: `${observed(c.candidate, n.candidate, c, report)} ${capital(n.baseline)} already failed in ${c.baseline.failedTrials} of ${count(c.baseline.validTrials, 'valid run', 'valid runs')}, so this doesn't show a new problem.`,
      };
    case 'stable': {
      const [a, b] = [c.baseline.medianTrialP95Ms, c.candidate.medianTrialP95Ms];
      return {
        title: 'Both releases pass at this limit.',
        why:
          a == null || b == null
            ? 'Both met the rules of this test.'
            : `In the median run, 95% of the answers took up to ${ms(a)} with ${n.baseline} and ${ms(b)} with ${n.candidate}. The test allows ${ms(report.experiment.policy.p95MaxMs)}.`,
      };
    }
    case 'inconclusive':
      return {
        title: 'There is not enough evidence at this limit.',
        why: `A decision needs every planned run and ${count(report.experiment.policy.minValidTrials, 'valid run', 'valid runs')} of each release. There ${c.baseline.validTrials === 1 ? 'is' : 'are'} ${c.baseline.validTrials} of ${n.baseline} and ${c.candidate.validTrials} of ${n.candidate}. Missing evidence never counts as a pass.`,
      };
  }
}
export function next(c: Cell): string {
  switch (c.outcome) {
    case 'regression':
      return 'Open the runs above before you change a limit in production. This shows the tested load only.';
    case 'both_fail':
      return 'Open the runs above. To test the new release on its own merits, use a limit that the old one passes.';
    case 'inconclusive':
      return 'Open the runs above to see what was missing, then run the experiment again.';
    case 'improved':
    case 'stable':
      return 'This shows the tested load only. Try your own load and other limits before you choose one for production.';
  }
}

const joined = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** The whole experiment in one sentence and a second line. */
export function opening(report: Report, n: Names): { title: string; rest: string } {
  const { cells, experiment: e } = report;
  const is = (o: Cell['outcome']) => cells.filter((c) => c.outcome === o);
  const [regressed, open, bothFail, improved] = [
    is('regression').length,
    is('inconclusive').length,
    is('both_fail').length,
    is('improved').length,
  ];
  const before = cells.filter((c) => c.baseline.outcome === 'pass').length;
  const passing = cells.filter((c) => c.candidate.outcome === 'pass');
  const [Candidate, Baseline] = [capital(n.candidate), capital(n.baseline)];
  let title: string;
  if (e.completion !== 'complete')
    title = `The run ${e.completion === 'cancelled' ? 'was cancelled' : 'ended early'}, so it can't pass.`;
  else if (regressed)
    title =
      before === 1
        ? `${Candidate} fails at the only limit that ${n.baseline} passed.`
        : regressed === before
          ? `${Candidate} fails at all ${before} limits that ${n.baseline} passed.`
          : `${Candidate} fails at ${regressed} of ${before} limits that ${n.baseline} passed.`;
  else if (open)
    title =
      open === cells.length
        ? 'There is not enough evidence to compare the releases.'
        : `There is not enough evidence at ${open} of ${cells.length} limits.`;
  else if (bothFail === cells.length)
    title = `Both releases fail at ${cells.length === 1 ? 'the tested limit' : `all ${cells.length} tested limits`}.`;
  else if (!before) title = `${Candidate} passes at limits where ${n.baseline} fails.`;
  else
    title = `${Candidate} passes ${before === 1 ? 'the only limit' : `all ${before} limits`} that ${n.baseline} passed.`;
  const rest = [
    e.completion !== 'complete' &&
      regressed > 0 &&
      `${Candidate} already failed at ${count(regressed, 'limit', 'limits')} that ${n.baseline} passed.`,
    regressed > 0 &&
      passing.length > 0 &&
      (passing.length <= 3
        ? `It passes at ${joined(passing.map(({ budget: b }) => `${mib(b.memoryMiB)} with ${b.cpu} CPU`))}.`
        : `It passes at ${passing.length} other limits.`),
    regressed > 0 && !passing.length && !open && 'It passes at none of the tested limits.',
    open > 0 &&
      (regressed > 0 || e.completion !== 'complete') &&
      `At ${count(open, 'limit', 'limits')} there is not enough evidence.`,
    improved > 0 &&
      before > 0 &&
      `It also passes at ${count(improved, 'limit', 'limits')} where ${n.baseline} fails.`,
    bothFail > 0 &&
      bothFail < cells.length &&
      `Both fail at ${count(bothFail, 'limit', 'limits')}.`,
    e.completion === 'complete' && open < cells.length && 'This holds for the tested load only.',
  ].filter((s): s is string => !!s);
  if (!before && bothFail === cells.length) rest.unshift(`${Baseline} already failed there.`);
  return { title, rest: rest.join(' ') };
}

/** The rules of the experiment in words. */
export function rules(report: Report): { run: string; release: string } {
  const { policy: p, plannedRepetitions } = report.experiment;
  return {
    run: `95% of the answers take ${ms(p.p95MaxMs)} or less, and ${p.errorRateMax ? `at most ${percent(p.errorRateMax)}` : 'none'} of the requests fail`,
    release: `${plannedRepetitions === 1 ? 'The planned run is' : `All ${plannedRepetitions} planned runs are`} recorded, at least ${count(p.minValidTrials, 'is', 'are')} valid, and ${p.allowedFailures ? `at most ${count(p.allowedFailures, 'fails', 'fail')}` : 'none fails'}`,
  };
}
