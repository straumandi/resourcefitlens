import { CreatorCredit } from './CreatorCredit';
import { RunPanel } from './Runs';
import { Fragment, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight } from 'lucide-react';
import recordedSample from '../contracts/demo.json';
import {
  apiErrorMessage,
  parseExperiment,
  parseReport,
  type Budget,
  type Cell,
  type EvaluatedTrial,
  type Group as Runs,
  type Report,
} from '../contracts';
import { AppHeader, Copy, Export, Import, plural, useReport } from './shared';
import {
  Answer,
  Next,
  Opening,
  Section,
  Tag,
  Workbench,
  type Filter,
  type Group,
} from './workbench';
import {
  answer,
  capital,
  limit,
  mib,
  ms,
  next,
  opening,
  percent,
  reason,
  releaseNames,
  releaseWords,
  rules,
  runWord,
  verdictWords,
  type Names,
} from './wording';
// The bundled example is checked like any other boundary input; it renders nothing otherwise.
const sample = parseReport(recordedSample, 'The bundled example');
const VERSIONS = ['baseline', 'candidate'] as const;

export function Inspector({ embedded = false }: { embedded?: boolean }) {
  const { report, token, setReport, error, loading } = useReport<Report>(sample, parseReport);
  // Set when the shown report is a run of this session rather than imported evidence.
  const [runLabel, setRunLabel] = useState('');
  const [shown, setShown] = useState(0);
  const e = report.experiment;
  const illustrative = e.source.includes('illustrative');
  // Embedded in the site, the page owns h1 and the section h2; the inspector starts at h3.
  const level = (n: number) => (embedded ? n + 2 : n);
  const Workspace = embedded ? 'section' : 'main';
  const Footer = embedded ? 'div' : 'footer';
  const show = (next: Report, label: string) => {
    setRunLabel(label);
    setReport(next);
    setShown((n) => n + 1);
  };
  return (
    <div
      className={'inspector ' + (embedded ? 'embedded' : '')}
      id={embedded ? 'sample-inspector' : 'top'}
    >
      {!embedded && (
        <a className="skip" href="#result">
          Skip to the result
        </a>
      )}
      <AppHeader label={illustrative ? 'Example data' : runLabel || 'Imported evidence'}>
        <Import<Report>
          token={embedded ? '' : token}
          onImport={(r) => show(r, '')}
          checkInput={parseExperiment}
          parseResult={parseReport}
          errorMessage={apiErrorMessage}
        />
        <Export report={report} />
      </AppHeader>
      <Workspace id="workspace">
        {!embedded && (
          <RunPanel
            token={token}
            headingLevel={level(2)}
            onEvidence={(r, label) => {
              show(r, label);
              document.getElementById('result')?.focus();
            }}
          />
        )}
        {loading && (
          <p role="status" className="notice">
            Loading the experiment…
          </p>
        )}
        {error && (
          <p role="alert" className="notice error-text">
            {error}
          </p>
        )}
        {illustrative && (
          <p className="notice">
            <strong>Example data.</strong> These numbers show how the tool works. They are not
            measurements.
          </p>
        )}
        {e.completion !== 'complete' && (
          <p className="notice incomplete" role="status">
            <strong>
              This run {e.completion === 'cancelled' ? 'was cancelled' : 'ended early'}.
            </strong>{' '}
            {plural(e.trials.length, 'trial was', 'trials were')} recorded of{' '}
            {e.budgets.length * e.plannedRepetitions * 2} planned. If the runner was interrupted on
            your machine, remove its leftover containers with{' '}
            <code>resourcefitlens cleanup --ledger &lt;output&gt;.owned.json</code>.
          </p>
        )}
        <div id="result" className="comparison" tabIndex={-1}>
          <Comparison key={shown} report={report} level={level} />
        </div>
      </Workspace>
      <Footer className="app-footer">
        <span>Runs on your computer. No telemetry.</span>
        <span>A tested limit is not a production recommendation.</span>
        {!embedded && <CreatorCredit />}
      </Footer>
    </div>
  );
}

/** A full image digest is too long for the first line; the evidence section shows it whole. */
const shortImage = (s: string) => s.replace(/(sha256:[0-9a-f]{12})[0-9a-f]{52}/i, '$1…');
/** The images as they were given, and the engine's verdict with the CLI exit code. */
function Verdict({ report }: { report: Report }) {
  const { word, tone } = verdictWords[report.verdict.outcome];
  return (
    <div role="group" aria-label="Report verdict">
      <dl className="builds">
        <div>
          <dt>Baseline</dt>
          <dd>
            <code>{shortImage(report.experiment.baseline)}</code>
          </dd>
        </div>
        <div>
          <dt>Candidate</dt>
          <dd>
            <code>{shortImage(report.experiment.candidate)}</code>
          </dd>
        </div>
        <div>
          <dt>Verdict</dt>
          <dd>
            <Tag tone={tone}>{word}</Tag> CLI exit code {report.verdict.exitCode}
          </dd>
        </div>
      </dl>
    </div>
  );
}
const FILTERS: Filter<Cell>[] = [
  { id: 'regression', label: 'Newly failing', test: (c) => c.outcome === 'regression' },
  { id: 'inconclusive', label: 'Not decided', test: (c) => c.outcome === 'inconclusive' },
];
function groupCells(cells: readonly Cell[], names: Names): Group<Cell>[] {
  const groups: [Cell['outcome'], string][] = [
    ['regression', `Only ${names.candidate} fails`],
    ['inconclusive', 'Not enough evidence'],
    ['both_fail', 'Both fail'],
    ['improved', `Only ${names.candidate} passes`],
    ['stable', 'Both pass'],
  ];
  return groups
    .map(([id, title]) => ({ id, title, items: cells.filter((c) => c.outcome === id) }))
    .filter((g) => g.items.length);
}
const cellId = (c: Cell) => c.budget.id;
const cellText = (c: Cell) => `${limit(c.budget)} ${c.budget.memoryMiB} ${c.budget.cpu}`;

function Comparison({ report, level }: { report: Report; level: (n: number) => number }) {
  const names = useMemo(() => releaseNames(report), [report]);
  const groups = useMemo(() => groupCells(report.cells, names), [report, names]);
  const [chosen, setChosen] = useState('');
  // A report can replace the example while this stays mounted; its limits may have other names.
  const cell = report.cells.find((c) => c.budget.id === chosen) ?? groups[0]?.items[0];
  const { title, rest } = opening(report, names);
  return (
    <>
      <Opening level={level(1)} title={title} aside={<Verdict report={report} />}>
        {rest}
      </Opening>
      <Workbench
        label="Limits"
        searchLabel="Search limits"
        placeholder="Find a limit"
        groups={groups}
        filters={FILTERS}
        idOf={cellId}
        textOf={cellText}
        selected={cell?.budget.id ?? ''}
        onSelect={setChosen}
        detailLabel="Selected limit"
        back="All limits"
        level={level(2)}
        empty={<p className="wb-empty">This experiment tested no limits.</p>}
        row={(c) => (
          <>
            <span>{limit(c.budget)}</span>
            {c.candidate.medianTrialP95Ms == null ? (
              <span />
            ) : (
              <span className="wb-row-end">
                <span className="sr-only">95% of answers within </span>
                {ms(c.candidate.medianTrialP95Ms)}
              </span>
            )}
            <small>{reason(c, report, names)}</small>
          </>
        )}
      >
        {cell && (
          <LimitDetail
            key={cell.budget.id}
            cell={cell}
            report={report}
            names={names}
            level={level}
          />
        )}
      </Workbench>
    </>
  );
}

function LimitDetail({
  cell,
  report,
  names,
  level,
}: {
  cell: Cell;
  report: Report;
  names: Names;
  level: (n: number) => number;
}) {
  const e = report.experiment;
  const { title, why } = answer(cell, report, names);
  const decided = rules(report);
  return (
    <>
      <Answer
        level={level(2)}
        title={title}
        subject={
          <>
            <strong>{limit(cell.budget)}</strong>
            <span className="outcomes">
              {VERSIONS.map((v, i) => (
                <Fragment key={v}>
                  {i > 0 && <ArrowRight size={14} aria-hidden="true" />}
                  <Tag tone={releaseWords[cell[v].outcome].tone}>
                    {capital(names[v])} {releaseWords[cell[v].outcome].word}
                  </Tag>
                </Fragment>
              ))}
            </span>
          </>
        }
        action={
          <Copy
            value={`${limit(cell.budget)}\n${title}\n${why}\nNext: ${next(cell)}\nSource: ${e.source}`}
          />
        }
      >
        {why}
      </Answer>
      <Section level={level(3)} title="Every run">
        <RunTable cell={cell} report={report} names={names} />
      </Section>
      <Next>{next(cell)}</Next>
      <Section level={level(3)} title="How it was decided">
        <table className="wb-table rules">
          <tbody>
            <tr>
              <th scope="row">A run passes when</th>
              <td>{decided.run}</td>
            </tr>
            <tr>
              <th scope="row">A release passes when</th>
              <td>{decided.release}</td>
            </tr>
            <tr>
              <th scope="row">Load</th>
              <td>{e.workload}</td>
            </tr>
            <tr>
              <th scope="row">Computer</th>
              <td>{e.host}</td>
            </tr>
          </tbody>
        </table>
      </Section>
      <details className="wb-more">
        <summary>Where this comes from, and its limits</summary>
        <dl className="wb-facts">
          <dt>Source</dt>
          <dd>{e.source}</dd>
          <dt>Baseline image</dt>
          <dd>
            <code>{e.baseline}</code>
          </dd>
          <dt>Candidate image</dt>
          <dd>
            <code>{e.candidate}</code>
          </dd>
          <dt>Verdict</dt>
          <dd>{report.verdict.summary}</dd>
          <dt>Recording</dt>
          <dd>
            {e.completion}; {plural(e.plannedRepetitions, 'run', 'runs')} planned per release and
            limit
          </dd>
          {e.workloadIdentity && (
            <>
              <dt>Load script</dt>
              <dd>
                {e.workloadIdentity.kind === 'script' ? 'Your k6 script' : 'Built-in GET request'}
                {e.workloadIdentity.sha256 && (
                  <>
                    , SHA-256 <code>{e.workloadIdentity.sha256}</code>
                  </>
                )}
              </dd>
              <dt>Load generator</dt>
              <dd>
                <code>{e.workloadIdentity.generator}</code>, k6 {e.workloadIdentity.k6Version}
              </dd>
              <dt>Phases</dt>
              <dd>{e.workloadIdentity.phases}</dd>
            </>
          )}
        </dl>
        {report.warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
      </details>
    </>
  );
}

function RunTable({ cell, report, names }: { cell: Cell; report: Report; names: Names }) {
  const [open, setOpen] = useState('');
  return (
    <table className="wb-table runs">
      <thead>
        <tr>
          <th scope="col">Run</th>
          <th scope="col">Result</th>
          <th scope="col">95% of answers within</th>
          <th scope="col">Peak memory</th>
        </tr>
      </thead>
      {VERSIONS.map((v) => (
        <tbody key={v}>
          <tr className="release">
            <th scope="rowgroup" colSpan={4}>
              {capital(names[v])}
              <small>{coverage(cell[v])}</small>
            </th>
          </tr>
          {cell[v].trials.map((t) => {
            const id = `${v}-${t.repetition}`;
            const { word, tone } = runWord(t, report);
            const Chevron = open === id ? ChevronDown : ChevronRight;
            return (
              <Fragment key={id}>
                <tr>
                  <th scope="row">
                    <button
                      className="wb-link"
                      aria-expanded={open === id}
                      aria-label={`Run ${t.repetition} of ${names[v]}`}
                      onClick={() => setOpen(open === id ? '' : id)}
                    >
                      <Chevron size={14} aria-hidden="true" /> {t.repetition}
                    </button>
                  </th>
                  <td>
                    <Tag tone={tone}>{word}</Tag>
                  </td>
                  <td>{ms(t.p95Ms)}</td>
                  <td>
                    <Memory trial={t} budget={cell.budget} />
                  </td>
                </tr>
                {open === id && (
                  <tr className="evidence">
                    <td colSpan={4}>
                      <Evidence trial={t} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}
/** The engine's own reason, preceded by the counts it was computed from. */
const coverage = (g: Runs) =>
  `${g.recordedTrials} of ${plural(g.plannedTrials, 'planned run', 'planned runs')} recorded. ${g.reason}`;

function Memory({ trial: t, budget }: { trial: EvaluatedTrial; budget: Budget }) {
  return (
    <>
      {t.peakMemoryMiB != null && (
        <span className="meter" aria-hidden="true">
          <i style={{ width: `${Math.min(100, (t.peakMemoryMiB / budget.memoryMiB) * 100)}%` }} />
        </span>
      )}
      {mib(t.peakMemoryMiB)}
    </>
  );
}
const known = (v: boolean | null | undefined) => (v == null ? 'Unknown' : v ? 'Yes' : 'No');
function Evidence({ trial: t }: { trial: EvaluatedTrial }) {
  const { targetResources: target, generatorResources: generator } = t;
  const facts: [string, string][] = [
    ['Counts for the decision', t.valid ? 'Yes' : 'No'],
    ['Requests', t.requests?.toLocaleString('en-US') ?? 'Not measured'],
    ['Failed requests', percent(t.errorRate)],
    ['Limits verified', known(t.limitsVerified)],
    ['Out-of-memory stop (OOMKilled)', known(t.oomKilled)],
    ['Exit code', t.exitCode == null ? 'Unknown' : String(t.exitCode)],
    ['Load generator healthy', known(t.generatorHealthy)],
    ['CPU used, of its limit', percent(target?.cpuUtilization)],
    [
      'CPU slowed down (throttled periods)',
      target?.throttledPeriods == null || target.periods == null
        ? 'not measured'
        : `${target.throttledPeriods} of ${target.periods}`,
    ],
    ['CPU used by the load generator, of the computer', percent(generator?.cpuUtilization)],
    [
      'Resource samples',
      target || generator
        ? `${target?.samples ?? 0} of the release, ${generator?.samples ?? 0} of the load generator`
        : 'not measured',
    ],
  ];
  return (
    <>
      <p>{t.reason}</p>
      {t.error && (
        <p className="error-text">
          <strong>Error:</strong> {t.error}
        </p>
      )}
      <dl className="wb-facts">
        {facts.map(([name, value]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      {!!target?.samples && t.peakMemoryMiB != null && (
        <p>
          The peak memory is the largest of {plural(target.samples, 'sample', 'samples')}. Short
          spikes can be missed.
        </p>
      )}
      <p>{t.evidence}</p>
    </>
  );
}
