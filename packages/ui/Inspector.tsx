import { CreatorCredit } from './CreatorCredit';
import { RunPanel } from './Runs';
import { useState, useEffect, useId } from 'react';
import {
  ArrowRight,
  AlertTriangle,
  Cpu,
  MemoryStick,
  Activity,
  FlaskConical,
  Info,
  ChevronRight,
  ShieldCheck,
  Layers,
  Search,
  Check,
  X,
  Minus,
  ArrowDown,
  CircleAlert,
} from 'lucide-react';
import recordedSample from '../contracts/demo.json';
import {
  apiErrorMessage,
  parseExperiment,
  parseReport,
  type CellOutcome,
  type EvaluatedTrial,
  type GroupOutcome,
  type Report,
  type TrialOutcome,
  type VerdictOutcome,
} from '../contracts';
import {
  AppHeader,
  Badge,
  Export,
  Heading,
  Import,
  Copy,
  plural,
  useReport,
  useSearch,
} from './shared';
const TABS = ['trials', 'policy'] as const;
type TabId = (typeof TABS)[number];
// The bundled example is checked like any other boundary input; it renders nothing otherwise.
const sample = parseReport(recordedSample, 'The bundled example');
const number = (v: number | null | undefined, unit: string) =>
  v == null ? 'Unavailable' : `${Number(v.toFixed(1))}${unit}`;
type Outcome = TrialOutcome | GroupOutcome | CellOutcome;
// The engine's report verdict; the CLI exit code is the same value.
const verdictLabels: Record<VerdictOutcome, string> = {
  pass: 'Pass',
  regression: 'Regression',
  inconclusive: 'Inconclusive',
};
const labels: Record<Outcome, string> = {
  pass: 'Pass',
  fail: 'Fail',
  regression: 'Regression',
  stable: 'Both pass',
  both_fail: 'Both fail',
  inconclusive: 'Inconclusive',
  improved: 'Improved',
  oom: 'OOM',
  target_failed: 'Target exited',
  threshold_failed: 'Threshold fail',
  invalid: 'Invalid',
};
const tone = (s: Outcome) =>
  ['pass', 'stable', 'improved'].includes(s)
    ? 'good'
    : ['fail', 'regression', 'oom', 'target_failed', 'threshold_failed', 'both_fail'].includes(s)
      ? 'bad'
      : 'neutral';
function Status({ value }: { value: Outcome }) {
  const Icon = tone(value) === 'good' ? Check : tone(value) === 'bad' ? X : Minus;
  return (
    <Badge tone={tone(value)}>
      <Icon size={12} aria-hidden="true" />
      {labels[value]}
    </Badge>
  );
}
export function Inspector({ embedded = false }: { embedded?: boolean }) {
  const budgetLabelPrefix = useId();
  const { report, token, setReport, error, loading } = useReport<Report>(sample, parseReport);
  const e = report.experiment;
  const [selected, setSelected] = useState(report.cells[0]?.budget.id ?? '');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [variant, setVariant] = useState<'baseline' | 'candidate'>('candidate');
  const [repetition, setRepetition] = useState(1);
  const [tab, setTab] = useState<TabId>('trials');
  // Set when the shown report is a run of this session rather than imported evidence.
  const [runLabel, setRunLabel] = useState('');
  // Embedded in the site, the page owns h1 and the section h2; the inspector starts at h3.
  const level = (n: number) => (embedded ? n + 2 : n);
  const searchRef = useSearch();
  useEffect(() => {
    setSelected(report.cells[0]?.budget.id ?? '');
    setRepetition(1);
  }, [report]);
  const cell = report.cells.find((c) => c.budget.id === selected) ?? report.cells[0];
  const visible = report.cells.filter(
    (c) =>
      (filter === 'all' || c.outcome === filter) &&
      `${c.budget.memoryMiB} ${c.budget.cpu}`.includes(search),
  );
  const trial =
    cell?.[variant].trials.find((t) => t.repetition === repetition) ?? cell?.[variant].trials[0];
  const illustrative = e.source.includes('illustrative');
  const Workspace = embedded ? 'section' : 'main';
  return (
    <div
      className={'inspector resourcefitlens-app ' + (embedded ? 'embedded' : '')}
      id={embedded ? 'sample-inspector' : 'top'}
    >
      {!embedded && (
        <a className="skip" href="#workspace">
          Skip to budget matrix
        </a>
      )}
      <AppHeader
        label={
          illustrative
            ? 'Illustrative sample · not measured'
            : runLabel || 'Imported experiment evidence'
        }
      >
        <Import<Report>
          token={embedded ? '' : token}
          onImport={(r) => {
            setRunLabel('');
            setReport(r);
          }}
          checkInput={parseExperiment}
          parseResult={parseReport}
          errorMessage={apiErrorMessage}
        />
        <Export report={report} />
      </AppHeader>
      <Workspace id="workspace" tabIndex={-1}>
        <div className="workspace-title">
          <div>
            <div className="eyebrow">
              RELEASE COMPARISON <span>/</span> RESOURCE BUDGETS
            </div>
            <Heading level={level(1)}>What does the next release need?</Heading>
            <p>Same workload. Explicit limits. Every trial visible.</p>
          </div>
          <Badge tone={illustrative ? 'warn' : 'accent'}>
            {illustrative ? 'Illustrative sample' : runLabel ? 'Measured run' : 'Evidence imported'}
          </Badge>
        </div>
        {loading && (
          <p role="status" className="notice">
            Loading experiment evidence…
          </p>
        )}
        {error && (
          <p role="alert" className="notice error-text">
            {error}
          </p>
        )}
        {!embedded && (
          <RunPanel
            token={token}
            headingLevel={level(2)}
            onEvidence={(r, label) => {
              setRunLabel(label);
              setReport(r);
              document.getElementById('workspace')?.focus();
            }}
          />
        )}
        {illustrative && (
          <div className="sample-notice">
            <FlaskConical size={17} />
            <span>
              These numbers demonstrate the interface and policy. They are not benchmark
              measurements.
            </span>
          </div>
        )}
        {e.completion !== 'complete' && (
          <div className="incomplete-notice" role="status">
            <CircleAlert size={17} aria-hidden="true" />
            <span>
              <strong>
                This run {e.completion === 'cancelled' ? 'was cancelled' : 'ended early'}.
              </strong>{' '}
              {plural(e.trials.length, 'trial was', 'trials were')} recorded of{' '}
              {e.budgets.length * e.plannedRepetitions * 2} planned, so the comparison cannot pass.
              If the runner was interrupted on your machine, remove its leftover containers with{' '}
              <code>resourcefitlens cleanup --ledger &lt;output&gt;.owned.json</code>.
            </span>
          </div>
        )}
        <div className="release-pair">
          <div>
            <small>BASELINE</small>
            <code>{e.baseline}</code>
          </div>
          <ArrowRight size={20} />
          <div>
            <small>CANDIDATE</small>
            <code>{e.candidate}</code>
          </div>
          <div className="release-meta">
            <Layers size={16} />
            {plural(report.cells.length, 'tested budget', 'tested budgets')} <span>·</span>{' '}
            {plural(e.trials.length, 'recorded trial', 'recorded trials')}
          </div>
        </div>
        <div className="experiment-context">
          <div>
            <Activity size={17} />
            <span>
              <small>WORKLOAD</small>
              {e.workload}
              {e.workloadIdentity && (
                <details className="workload-identity">
                  <summary>Workload identity</summary>
                  <dl>
                    <dt>Kind</dt>
                    <dd>
                      {e.workloadIdentity.kind === 'script' ? 'User k6 script' : 'Built-in GET'}
                    </dd>
                    {e.workloadIdentity.sha256 && (
                      <>
                        <dt>Script SHA-256</dt>
                        <dd>
                          <code>{e.workloadIdentity.sha256}</code>
                        </dd>
                      </>
                    )}
                    <dt>Generator</dt>
                    <dd>
                      <code>{e.workloadIdentity.generator}</code> · k6{' '}
                      {e.workloadIdentity.k6Version}
                    </dd>
                    <dt>Phases</dt>
                    <dd>{e.workloadIdentity.phases}</dd>
                  </dl>
                </details>
              )}
            </span>
          </div>
          <div>
            <Cpu size={17} />
            <span>
              <small>HOST CONTEXT</small>
              {e.host}
            </span>
          </div>
        </div>
        <div
          className={'verdict-line ' + tone(report.verdict.outcome)}
          aria-label="Report verdict"
          role="group"
        >
          <span className="verdict-label">
            VERDICT · {verdictLabels[report.verdict.outcome].toUpperCase()} · CLI EXIT{' '}
            {report.verdict.exitCode}
          </span>
          <p>
            {report.verdict.summary}
            {e.completion !== 'complete' &&
              ` Capture ${e.completion}; ${plural(e.plannedRepetitions, 'repetition', 'repetitions')} were planned per version and budget.`}
          </p>
        </div>
        <div className="resourcefitlens-summary">
          <div>
            <span className="summary-number">{report.verdict.regressions}</span>
            <div>
              <strong>changed to failure</strong>
              <small>baseline pass → candidate fail</small>
            </div>
            <AlertTriangle size={19} />
          </div>
          <div>
            <span className="summary-number">{report.verdict.stable}</span>
            <div>
              <strong>still passing</strong>
              <small>under this tested workload</small>
            </div>
            <ShieldCheck size={20} />
          </div>
          <div>
            <span className="summary-number">{report.verdict.inconclusive}</span>
            <div>
              <strong>inconclusive</strong>
              <small>insufficient valid evidence</small>
            </div>
            <Info size={20} />
          </div>
        </div>
        <div className="matrix-workspace">
          <section className="matrix-panel" aria-label="Budget comparison">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">
                  <span className="step-number">01</span> COMPARE THE BUDGETS
                </span>
                <Heading level={level(2)}>Where behavior changes</Heading>
              </div>
              <Badge>
                {plural(e.policy.minValidTrials, 'valid trial', 'valid trials')} required
              </Badge>
            </div>
            <div className="matrix-controls">
              <div className="filter-row" role="group" aria-label="Budget filter">
                {[
                  ['all', 'All budgets'],
                  ['regression', 'Regressions'],
                  ['inconclusive', 'Inconclusive'],
                ].map(([v, l]) => (
                  <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v)}>
                    {l}
                  </button>
                ))}
              </div>
              <label className="search compact">
                <Search size={15} />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(ev) => setSearch(ev.target.value)}
                  placeholder="Budget…"
                  aria-label="Search budgets"
                />
              </label>
            </div>
            <div
              className="matrix-scroll"
              tabIndex={0}
              role="region"
              aria-label="Scrollable budget table"
            >
              <table className="budget-table">
                <caption className="sr-only">
                  Baseline and candidate policy outcomes by memory and CPU budget. Select a budget
                  for trial evidence.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Memory / CPU</th>
                    <th scope="col">Baseline</th>
                    <th scope="col">Candidate</th>
                    <th scope="col">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((c, index) => (
                    <tr
                      key={c.budget.id}
                      className={cell?.budget.id === c.budget.id ? 'selected' : ''}
                    >
                      <th scope="row">
                        <button
                          aria-labelledby={`${budgetLabelPrefix}-${index}-memory ${budgetLabelPrefix}-${index}-cpu ${budgetLabelPrefix}-${index}-status`}
                          onClick={() => {
                            setSelected(c.budget.id);
                            setRepetition(1);
                          }}
                          aria-pressed={cell?.budget.id === c.budget.id}
                        >
                          <span id={`${budgetLabelPrefix}-${index}-memory`}>
                            <MemoryStick size={16} />
                            <strong>
                              {c.budget.memoryMiB}
                              <small> MiB</small>
                            </strong>
                          </span>
                          <span id={`${budgetLabelPrefix}-${index}-cpu`}>
                            {c.budget.cpu} CPU
                            <ChevronRight size={14} />
                          </span>
                          <span className="sr-only" id={`${budgetLabelPrefix}-${index}-status`}>
                            : {labels[c.outcome]}
                          </span>
                        </button>
                      </th>
                      <td>
                        <Status value={c.baseline.outcome} />
                        <small>
                          {number(c.baseline.medianTrialP95Ms, ' ms')}
                          <span> median trial p95</span>
                        </small>
                      </td>
                      <td>
                        <Status value={c.candidate.outcome} />
                        <small>
                          {number(c.candidate.medianTrialP95Ms, ' ms')}
                          <span> median trial p95</span>
                        </small>
                      </td>
                      <td>
                        <Status value={c.outcome} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visible.length && (
                <div className="empty">
                  <Search size={25} />
                  <Heading level={level(3)}>No matching budgets</Heading>
                  <p>Try all budgets or clear the search.</p>
                  <button
                    className="button"
                    onClick={() => {
                      setFilter('all');
                      setSearch('');
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </div>
            <p className="matrix-hint">
              <ArrowRight size={14} /> Scroll across to compare all columns
            </p>
            {cell && (
              <a className="detail-jump" href="#budget-detail">
                Inspect selected budget evidence <ArrowDown size={15} />
              </a>
            )}
            <div className="policy-strip">
              <ShieldCheck size={16} />
              <span>
                Policy: p95 ≤ {e.policy.p95MaxMs} ms · errors ≤ {e.policy.errorRateMax * 100}% · ≤{' '}
                {plural(e.policy.allowedFailures, 'failed trial', 'failed trials')}
              </span>
            </div>
          </section>
          {cell && (
            <aside
              id="budget-detail"
              className="cell-panel"
              aria-label="Selected budget evidence"
              tabIndex={-1}
            >
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">
                    <span className="step-number">02</span> FOLLOW THE EVIDENCE
                  </span>
                  <Heading level={level(2)}>
                    {cell.budget.memoryMiB} MiB <span>/</span> {cell.budget.cpu} CPU
                  </Heading>
                </div>
                <Status value={cell.outcome} />
              </div>
              <article className={'finding ' + tone(cell.outcome)}>
                <span className="finding-label">COMPARISON FINDING</span>
                <Heading level={level(3)}>{cell.title}</Heading>
                <p>{cell.explanation}</p>
              </article>
              <div className="tabs" role="tablist" aria-label="Budget evidence">
                {(
                  [
                    ['trials', 'Repetitions'],
                    ['policy', 'Policy & context'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    id={`tab-${value}`}
                    key={value}
                    role="tab"
                    aria-selected={tab === value}
                    aria-controls="cell-evidence"
                    tabIndex={tab === value ? 0 : -1}
                    onClick={() => setTab(value)}
                    onKeyDown={(ev) => {
                      const i = TABS.indexOf(tab);
                      const next =
                        ev.key === 'ArrowRight'
                          ? TABS[(i + 1) % TABS.length]
                          : ev.key === 'ArrowLeft'
                            ? TABS[(i - 1 + TABS.length) % TABS.length]
                            : ev.key === 'Home'
                              ? TABS[0]
                              : ev.key === 'End'
                                ? TABS[TABS.length - 1]
                                : null;
                      if (!next) return;
                      ev.preventDefault();
                      setTab(next);
                      document.getElementById('tab-' + next)?.focus();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div id="cell-evidence" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
                {tab === 'trials' ? (
                  <>
                    <div className="variant-select" role="group" aria-label="Trial version">
                      {(['baseline', 'candidate'] as const).map((v) => (
                        <button
                          key={v}
                          aria-pressed={variant === v}
                          onClick={() => {
                            setVariant(v);
                            setRepetition(1);
                          }}
                        >
                          {v === 'baseline' ? 'Baseline' : 'Candidate'}
                          <Status value={cell[v].outcome} />
                        </button>
                      ))}
                    </div>
                    <p className="group-reason">
                      {cell[variant].recordedTrials} of {cell[variant].plannedTrials} planned
                      repetitions recorded. {cell[variant].reason}
                    </p>
                    <div className="trial-buttons" role="group" aria-label="Repetitions">
                      {cell[variant].trials.map((t) => (
                        <button
                          key={t.repetition}
                          aria-pressed={trial?.repetition === t.repetition}
                          onClick={() => setRepetition(t.repetition)}
                        >
                          <span>Trial {t.repetition}</span>
                          <Status value={t.outcome} />
                        </button>
                      ))}
                    </div>
                    {trial ? (
                      <TrialDetail trial={trial} headingLevel={level(3)} />
                    ) : (
                      <div className="empty">
                        <Heading level={level(3)}>No trial evidence</Heading>
                        <p>This version has no recorded repetitions for this budget.</p>
                      </div>
                    )}
                    <Copy
                      value={`${cell.budget.memoryMiB} MiB / ${cell.budget.cpu} CPU\n${cell.title}\n${cell.explanation}\nSource: ${e.source}`}
                    />
                  </>
                ) : (
                  <>
                    <Heading level={level(3)}>Transparent decision policy</Heading>
                    <div className="provenance">
                      <span>Minimum valid trials</span>
                      <strong>{e.policy.minValidTrials}</strong>
                      <span>Allowed failed trials</span>
                      <strong>{e.policy.allowedFailures}</strong>
                      <span>Planned repetitions</span>
                      <strong>{e.plannedRepetitions}</strong>
                      <span>Capture</span>
                      <strong>{e.completion}</strong>
                      <span>p95 threshold</span>
                      <strong>≤ {e.policy.p95MaxMs} ms</strong>
                      <span>Error threshold</span>
                      <strong>≤ {e.policy.errorRateMax * 100}%</strong>
                      <span>Valid baseline / candidate</span>
                      <strong>
                        {cell.baseline.validTrials} / {cell.candidate.validTrials}
                      </strong>
                    </div>
                    {report.warnings.map((w) => (
                      <p className="limit" key={w}>
                        <Info size={16} />
                        {w}
                      </p>
                    ))}
                  </>
                )}
              </div>
            </aside>
          )}
        </div>
        <div className="app-footer">
          <span>
            <span className="status-dot" />
            Local analysis · no telemetry
          </span>
          <span>A tested budget is not a production recommendation.</span>
          {!embedded && <CreatorCredit />}
        </div>
      </Workspace>
    </div>
  );
}
const percent = (v: number | null | undefined) =>
  v == null ? 'Unavailable' : `${Number((v * 100).toFixed(1))}%`;
function TrialDetail({ trial: t, headingLevel }: { trial: EvaluatedTrial; headingLevel: number }) {
  return (
    <div className="trial-detail">
      <div className="trial-title">
        <Heading level={headingLevel}>Trial {t.repetition} evidence</Heading>
        <Badge tone={t.valid ? 'accent' : 'warn'}>
          {t.valid ? 'Valid for policy' : 'Not valid for policy'}
        </Badge>
      </div>
      <p className="trial-reason">{t.reason}</p>
      <div className="metric-grid">
        <div>
          <small>REQUESTS</small>
          <strong>{t.requests?.toLocaleString() ?? 'Unavailable'}</strong>
        </div>
        <div>
          <small>TRIAL P95</small>
          <strong>{number(t.p95Ms, ' ms')}</strong>
        </div>
        <div>
          <small>ERROR RATE</small>
          <strong>{number(t.errorRate == null ? null : t.errorRate * 100, '%')}</strong>
        </div>
        <div>
          <small>SAMPLED PEAK MEMORY</small>
          <strong>{number(t.peakMemoryMiB, ' MiB')}</strong>
          {t.targetResources && t.targetResources.samples > 0 && (
            <span className="metric-note">
              Largest of {plural(t.targetResources.samples, 'sample', 'samples')}; short spikes can
              be missed
            </span>
          )}
        </div>
      </div>
      <details className="state-evidence">
        <summary>Container & collection evidence</summary>
        <dl>
          <div>
            <dt>Limits verified</dt>
            <dd>{t.limitsVerified ? 'Yes' : 'No'}</dd>
          </div>
          <div>
            <dt>Generator healthy</dt>
            <dd>{t.generatorHealthy == null ? 'Unknown' : t.generatorHealthy ? 'Yes' : 'No'}</dd>
          </div>
          <div>
            <dt>OOMKilled</dt>
            <dd>{t.oomKilled == null ? 'Unknown' : String(t.oomKilled)}</dd>
          </div>
          <div>
            <dt>Target exit code</dt>
            <dd>{t.exitCode ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Target CPU (of quota)</dt>
            <dd>{percent(t.targetResources?.cpuUtilization)}</dd>
          </div>
          <div>
            <dt>CPU throttled periods</dt>
            <dd>
              {t.targetResources?.throttledPeriods == null || t.targetResources.periods == null
                ? 'Unavailable'
                : `${t.targetResources.throttledPeriods} of ${t.targetResources.periods}`}
            </dd>
          </div>
          <div>
            <dt>Generator CPU (of host)</dt>
            <dd>{percent(t.generatorResources?.cpuUtilization)}</dd>
          </div>
          <div>
            <dt>Resource samples (measured phase)</dt>
            <dd>
              {t.targetResources || t.generatorResources
                ? `${t.targetResources?.samples ?? 0} target · ${t.generatorResources?.samples ?? 0} generator`
                : 'Unavailable'}
            </dd>
          </div>
        </dl>
        <p>{t.evidence}</p>
        {t.error && (
          <p className="error-text">
            <strong>Trial error:</strong> {t.error}
          </p>
        )}
      </details>
    </div>
  );
}
