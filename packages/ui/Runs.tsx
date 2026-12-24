// Browser run workflow (#13): review a CLI-loaded plan, consent, start, follow, cancel and
// inspect. Plans, images and output paths come only from the CLI (docs/RUN_API.md); the browser
// names a plan by ID and echoes the digest it reviewed.
import { useEffect, useRef, useState } from 'react';
import { Play, Square, CircleAlert, ShieldCheck, RotateCw, Eye } from 'lucide-react';
import { readJson } from '../contracts/response.mjs';
import {
  apiErrorMessage,
  parsePlanPreview,
  parseReport,
  parseRunList,
  parseRunStatus,
  parseSessionInfo,
  type PlanPreview,
  type Report,
  type RunPhase,
  type RunStatus,
  type SessionInfo,
} from '../contracts';
import { Heading, plural } from './shared';
import { Tag, type Tone } from './workbench';

const STAGES: RunPhase[] = [
  'preparing',
  'readiness',
  'warmup',
  'measuring',
  'collecting',
  'cleanup',
];
const PHASE_LABEL: Record<RunPhase, string> = {
  preparing: 'Preparing',
  readiness: 'Readiness',
  warmup: 'Warmup',
  measuring: 'Measuring',
  collecting: 'Collecting',
  cleanup: 'Cleanup',
  complete: 'Complete',
  failed: 'Failed',
  cancelled: 'Cancelled',
  cleanupFailed: 'Cleanup failed',
};
const terminal = (p: RunPhase) => !STAGES.includes(p);
const POLL_MS = 1000;

async function call<T>(
  token: string,
  route: string,
  parse: (data: unknown) => T,
  init: RequestInit = {},
): Promise<T> {
  const r = await fetch('/api' + route, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const body = await readJson(r);
  if (!r.ok) throw new Error(apiErrorMessage(body) ?? `The local service answered ${r.status}.`);
  return parse(body);
}

export function RunPanel({
  token,
  onEvidence,
  headingLevel,
}: {
  token: string;
  onEvidence: (report: Report, label: string) => void;
  headingLevel: number;
}) {
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [planId, setPlanId] = useState('');
  const [plan, setPlan] = useState<PlanPreview | null>(null);
  const [consent, setConsent] = useState(false);
  const [run, setRun] = useState<RunStatus | null>(null);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState<'ok' | 'lost'>('ok');
  const [busy, setBusy] = useState(false);
  const announced = useRef('');
  const [announcement, setAnnouncement] = useState('');

  // Session capability and plans; a reload recovers the newest run of this session.
  useEffect(() => {
    if (!token) return;
    let live = true;
    void (async () => {
      try {
        const session = await call(token, '/session', parseSessionInfo);
        if (!live) return;
        setInfo(session);
        setPlanId(session.plans[0]?.id ?? '');
        const { runs } = await call(token, '/runs', parseRunList);
        if (live && runs.length) setRun(runs[runs.length - 1]);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !planId) return;
    let live = true;
    setConsent(false);
    setPlan(null);
    setError('');
    call(token, `/plans/${encodeURIComponent(planId)}`, parsePlanPreview)
      .then((p) => live && setPlan(p))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [token, planId]);

  // Poll while the run is active. A failed poll is a lost connection, not a failed run.
  const runId = run?.id;
  const active = run && !terminal(run.phase);
  useEffect(() => {
    if (!token || !runId || !active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const schedule = () => {
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    const poll = async () => {
      try {
        const next = await call(token, `/runs/${runId}`, parseRunStatus, {
          signal: controller.signal,
        });
        if (live) {
          setRun((current) =>
            current?.id === next.id && current.revision > next.revision ? current : next,
          );
          setConnection('ok');
        }
      } catch {
        if (live) setConnection('lost');
      } finally {
        if (live) schedule();
      }
    };
    schedule();
    return () => {
      live = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, runId, active]);

  // Announce phase changes once each, without re-reading the whole panel.
  useEffect(() => {
    if (!run) return;
    const key = `${run.id}:${run.phase}`;
    if (announced.current === key) return;
    announced.current = key;
    setAnnouncement(`Run ${PHASE_LABEL[run.phase].toLowerCase()}.`);
  }, [run]);

  if (!token) return null;
  // Without a session description there is no panel to show, but the failure stays visible.
  if (!info)
    return error ? (
      <p role="alert" className="notice error-text">
        {error}
      </p>
    ) : null;
  if (!info.plans.length) return null;
  const experiments = info.capability === 'experiments';

  const start = async () => {
    if (!plan || plan.summary.id !== planId || !consent) return;
    setBusy(true);
    setError('');
    try {
      setRun(
        await call(token, '/runs', parseRunStatus, {
          method: 'POST',
          body: JSON.stringify({
            planId: plan.summary.id,
            planDigest: plan.summary.digest,
            consent,
          }),
        }),
      );
      setConsent(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!run) return;
    setError('');
    try {
      setRun(await call(token, `/runs/${run.id}/cancel`, parseRunStatus, { method: 'POST' }));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const inspect = async () => {
    if (!run) return;
    setError('');
    try {
      const report = await call(token, `/runs/${run.id}/evidence`, parseReport);
      onEvidence(
        report,
        terminal(run.phase)
          ? 'Measured run · this session'
          : 'Measured run · snapshot during the run',
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const h = (n: number) => headingLevel + n;
  const review = plan && plan.summary.id === planId && (!run || terminal(run.phase)) && (
    <PlanReview
      plan={plan}
      level={h(1)}
      experiments={experiments}
      consent={consent}
      setConsent={setConsent}
      busy={busy}
      start={start}
    />
  );
  return (
    <section className="run-panel" aria-labelledby="run-panel-title">
      <div className="run-panel-head">
        <Heading level={h(0)} className="run-title">
          <span id="run-panel-title">Run an experiment</span>
        </Heading>
        <Tag tone={experiments ? 'good' : 'warn'}>
          {experiments ? 'Runs enabled' : 'Preview only'}
        </Tag>
      </div>
      <p className="run-reason">{info.capabilityReason}</p>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {error && (
        <p role="alert" className="notice error-text">
          {error}
        </p>
      )}
      {info.plans.length > 1 && (
        <label className="run-field">
          Plan
          <select
            value={planId}
            onChange={(e) => {
              setConsent(false);
              setPlan(null);
              setPlanId(e.target.value);
            }}
          >
            {info.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({plural(p.totalTrials, 'trial', 'trials')})
              </option>
            ))}
          </select>
        </label>
      )}
      {run && (
        <RunProgress
          run={run}
          level={h(1)}
          connection={connection}
          cancel={cancel}
          inspect={inspect}
        />
      )}
      {review &&
        (run ? (
          <details className="run-again">
            <summary>
              {experiments ? 'Review the plan and run it again' : 'Review the plan'}
            </summary>
            {review}
          </details>
        ) : (
          review
        ))}
    </section>
  );
}

function PlanReview({
  plan,
  level,
  experiments,
  consent,
  setConsent,
  busy,
  start,
}: {
  plan: PlanPreview;
  level: number;
  experiments: boolean;
  consent: boolean;
  setConsent: (v: boolean) => void;
  busy: boolean;
  start: () => void;
}) {
  const s = plan.summary;
  return (
    <div className="run-review">
      <Heading level={level}>Review {s.name}</Heading>
      <dl className="run-facts">
        <dt>Baseline image</dt>
        <dd>
          <code>{plan.baseline}</code>
        </dd>
        <dt>Candidate image</dt>
        <dd>
          <code>{plan.candidate}</code>
        </dd>
        <dt>Workload</dt>
        <dd>
          {plan.workload.name}
          {plan.workload.sha256 && (
            <>
              {' '}
              · SHA-256 <code>{plan.workload.sha256.slice(0, 16)}…</code>
            </>
          )}{' '}
          · {plan.requestsPerSecond}/s · {plan.durationSeconds}s measured
          {plan.warmupSeconds > 0 && ` · ${plan.warmupSeconds}s warmup`}
        </dd>
        <dt>Budgets</dt>
        <dd>{plan.budgets.map((b) => `${b.memoryMiB} MiB / ${b.cpu} CPU`).join(' · ')}</dd>
        <dt>Trials</dt>
        <dd>
          {plural(s.totalTrials, 'trial', 'trials')} ({plan.repetitions} per version and budget) ·
          about {plan.measuredSeconds + plan.warmupTotalSeconds}s of load plus Docker setup
        </dd>
        <dt>Policy</dt>
        <dd>
          At least {plural(plan.policy.minValidTrials, 'valid trial', 'valid trials')} and at most{' '}
          {plural(plan.policy.allowedFailures, 'failure', 'failures')}. In each, 95% of the answers
          take {plan.policy.p95MaxMs} ms or less and at most{' '}
          {Number((plan.policy.errorRateMax * 100).toFixed(4))}% of the requests fail.
        </dd>
        <dt>Plan digest</dt>
        <dd>
          <code>{s.digest.slice(0, 12)}…</code> (compare with the terminal)
        </dd>
      </dl>
      <ul className="run-risks">
        {plan.risks.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p className="run-note">
        The engine and immutable image IDs are pinned by preflight when the run starts. Every
        evidence decision is recomputed from the trials; this is not a production sizing
        recommendation.
      </p>
      {experiments && (
        <div className="run-consent">
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />{' '}
            I reviewed this plan and allow its local images to run on Docker.
          </label>
          <button className="button primary" disabled={!consent || busy} onClick={start}>
            <Play size={16} /> Start run
          </button>
        </div>
      )}
    </div>
  );
}

function RunProgress({
  run,
  level,
  connection,
  cancel,
  inspect,
}: {
  run: RunStatus;
  level: number;
  connection: 'ok' | 'lost';
  cancel: () => void;
  inspect: () => void;
}) {
  const done = terminal(run.phase);
  const current = STAGES.indexOf(run.phase);
  const tone: Tone =
    run.phase === 'complete'
      ? 'good'
      : run.phase === 'cancelled'
        ? 'neutral'
        : done
          ? 'bad'
          : 'neutral';
  return (
    <div className="run-progress" aria-label="Run progress" role="group">
      <div className="run-progress-head">
        <Heading level={level}>{done ? 'Last run' : 'Run in progress'}</Heading>
        <Tag tone={tone}>{PHASE_LABEL[run.phase]}</Tag>
      </div>
      {connection === 'lost' && (
        <p role="alert" className="notice error-text">
          <RotateCw size={15} aria-hidden="true" /> Connection to the local service lost. Retrying;
          the run continues on your machine.
        </p>
      )}
      {!done && (
        <ol className="run-stages" aria-label="Trial stages">
          {STAGES.map((s, i) => (
            <li
              key={s}
              aria-current={s === run.phase ? 'step' : undefined}
              className={i < current ? 'past' : s === run.phase ? 'now' : ''}
            >
              {PHASE_LABEL[s]}
            </li>
          ))}
        </ol>
      )}
      <p className="run-count">
        {run.completedTrials} of {plural(run.totalTrials, 'trial', 'trials')} recorded
        {run.current &&
          !done &&
          ` · now ${run.current.budgetId} · ${run.current.variant} · repetition ${run.current.repetition}`}
        {run.cancelRequested && !done && ' · cancelling, then cleaning up'}
      </p>
      {run.context && (
        <p className="run-context">
          Docker context <code>{run.context.dockerContext}</code> · Engine{' '}
          {run.context.engineVersion} · {run.context.architecture} · candidate{' '}
          <code>{run.context.candidateImage.slice(0, 19)}…</code>
        </p>
      )}
      {run.phase === 'cleanupFailed' && (
        <div className="incomplete-notice" role="alert">
          <CircleAlert size={17} aria-hidden="true" />
          <span>
            <strong>Owned resources may remain.</strong> {run.error}
            {run.residual.length > 0 && (
              <ul>
                {run.residual.map((r) => (
                  <li key={r}>
                    <code>{r}</code>
                  </li>
                ))}
              </ul>
            )}
          </span>
        </div>
      )}
      {done && run.phase !== 'cleanupFailed' && run.error && (
        <p className="notice">
          <CircleAlert size={15} aria-hidden="true" /> {run.error}
        </p>
      )}
      {run.output && (
        <p className="run-note">
          <ShieldCheck size={15} aria-hidden="true" /> Evidence saved as <code>{run.output}</code>{' '}
          in the session's output folder.
        </p>
      )}
      <div className="run-actions">
        {!done && (
          <button className="button" onClick={cancel} disabled={run.cancelRequested}>
            <Square size={15} /> {run.cancelRequested ? 'Cancelling…' : 'Cancel run'}
          </button>
        )}
        {run.completedTrials > 0 && (
          <button className="button primary" onClick={inspect}>
            <Eye size={15} /> {done ? 'Inspect evidence' : 'Inspect evidence so far'}
          </button>
        )}
      </div>
      <details className="run-events">
        <summary>Progress log ({run.events.length})</summary>
        <ol>
          {run.events.map((e) => (
            <li key={e.sequence}>
              <span>{PHASE_LABEL[e.phase]}</span> {e.message}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
