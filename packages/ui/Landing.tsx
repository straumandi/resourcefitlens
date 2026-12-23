import type { ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDown,
  Check,
  X,
  Cpu,
  MemoryStick,
  Terminal,
  LockKeyhole,
  FlaskConical,
  SlidersHorizontal,
  ScanLine,
  FileJson2,
} from 'lucide-react';
import { Brand, Theme, Copy } from './shared';
import { CreatorCredit } from './CreatorCredit';
import recordedSample from '../contracts/demo.json';
import { parseReport } from '../contracts';

const repository = 'https://github.com/straumandi/resourcefitlens';
const setup = 'pnpm install --frozen-lockfile\npnpm build:web\ncargo run -- demo';
const sample = parseReport(recordedSample, 'The bundled example');
const cpus = [...new Set(sample.cells.map((c) => c.budget.cpu))];
const memories = [...new Set(sample.cells.map((c) => c.budget.memoryMiB))];
function BudgetMap() {
  return (
    <figure
      className="budget-map"
      aria-label="Illustrative baseline and candidate outcomes under memory and CPU limits"
    >
      <div className="map-top">
        <span>
          <FlaskConical size={15} /> ILLUSTRATIVE EXPERIMENT
        </span>
        <span>NOT MEASURED</span>
      </div>
      <div className="map-body">
        <div className="map-heading">
          <div>
            <span className="map-kicker">SAME WORKLOAD. DIFFERENT CONSTRAINTS.</span>
            <h2>Find the boundary.</h2>
          </div>
          <span className="map-policy">p95 ≤ {sample.experiment.policy.p95MaxMs} ms</span>
        </div>
        <div className="map-releases">
          <div>
            <span className="release-indicator" /> Baseline <code>1.8.2</code>
          </div>
          <ArrowRight size={16} />
          <div>
            <span className="release-indicator candidate" /> Candidate <code>1.9.0</code>
          </div>
          <span>Checkout API · sample</span>
        </div>
        <div
          className="map-grid"
          role="img"
          aria-label={`Illustrative example: ${sample.cells.filter((c) => c.baseline.outcome === 'pass').length} baseline budgets pass; ${sample.cells.filter((c) => c.candidate.outcome === 'fail').length} candidate budgets fail and ${sample.cells.filter((c) => c.candidate.outcome === 'pass').length} pass. These are not measurements.`}
        >
          <div className="map-axis-label">
            <Cpu size={13} /> CPU / Memory
          </div>
          {memories.map((memory) => (
            <div className="map-axis" key={memory}>
              {memory} <span>MiB</span>
            </div>
          ))}
          {cpus.map((cpu) => (
            <div className="map-row" key={cpu}>
              <div className="map-axis cpu-axis">
                {cpu}
                <span>CPU</span>
              </div>
              {sample.cells
                .filter((c) => c.budget.cpu === cpu)
                .map((cell) => {
                  const pass = cell.candidate.outcome === 'pass';
                  const oom = cell.candidate.trials.some((t) => t.outcome === 'oom');
                  return (
                    <div
                      className={'map-cell ' + (pass ? 'map-pass' : 'map-fail')}
                      key={cell.budget.id}
                    >
                      <div className="map-outcomes">
                        <span>
                          <Check size={14} /> Pass
                        </span>
                        <ArrowRight size={12} />
                        <strong>
                          {pass ? <Check size={14} /> : <X size={14} />}
                          {pass ? 'Pass' : oom ? 'OOM' : 'Fail'}
                        </strong>
                      </div>
                      <small>
                        {pass
                          ? `${cell.candidate.medianTrialP95Ms} ms`
                          : oom
                            ? 'No p95 captured'
                            : `${cell.candidate.medianTrialP95Ms} ms`}
                        <span>{oom ? 'in the illustrative fixture' : 'median trial p95'}</span>
                      </small>
                    </div>
                  );
                })}
            </div>
          ))}
        </div>
        <div className="map-legend">
          <span>
            <i className="legend-fail" /> Baseline pass → candidate fail
          </span>
          <span>
            <i className="legend-pass" /> Both pass
          </span>
        </div>
      </div>
      <figcaption>
        <LockKeyhole size={14} /> Fixture-derived demonstration. Your experiments stay local.
      </figcaption>
    </figure>
  );
}

export function Landing({ children }: { children: ReactNode }) {
  return (
    <div className="site" id="top">
      <a className="skip" href="#explorer">
        Skip to explorer
      </a>
      <nav className="site-nav" aria-label="Main navigation">
        <Brand />
        <div>
          <a href="#workflow">How it works</a>
          <a href="#setup">Get started</a>
          <a className="github-link" href={repository}>
            GitHub <ArrowUpRight size={14} />
          </a>
          <Theme />
        </div>
      </nav>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow hero-eyebrow">
              <span className="status-dot" /> RELEASE COMPARISONS, WITH LIMITS.
            </div>
            <h1>
              Ship the change.
              <br />
              <em>Know its limits.</em>
            </h1>
            <p>
              Compare two releases under the same workload and explicit memory and CPU budgets.
              Follow every result to the trial behind it.
            </p>
            <div className="hero-actions">
              <a className="button primary" href="#explorer">
                Explore the matrix <ArrowRight size={17} />
              </a>
              <a className="button" href="#setup">
                <Terminal size={16} /> Run locally
              </a>
            </div>
            <div className="hero-note">
              <span>
                <LockKeyhole size={14} /> Local by design
              </span>
              <span>Rust core + React</span>
              <span>No account needed</span>
            </div>
          </div>
          <BudgetMap />
        </section>
        <div className="principle-strip">
          <span>ONE COMPARISON. EXPLICIT CONSTRAINTS.</span>
          <div>
            <MemoryStick size={16} /> Memory budgets
          </div>
          <div>
            <Cpu size={16} /> CPU limits
          </div>
          <div>
            <SlidersHorizontal size={16} /> Your policy
          </div>
          <div>
            <ScanLine size={16} /> Every repetition
          </div>
        </div>
        <section className="workflow" id="workflow">
          <div className="workflow-title">
            <span className="eyebrow">A VERDICT YOU CAN INSPECT</span>
            <h2>Every cell has a reason.</h2>
            <p>A useful comparison keeps the conditions and the evidence beside the result.</p>
          </div>
          <div className="workflow-steps">
            {[
              {
                n: '01',
                icon: SlidersHorizontal,
                title: 'Set the conditions',
                body: 'Two release identities, one workload, explicit resource budgets, and a transparent decision policy.',
              },
              {
                n: '02',
                icon: ScanLine,
                title: 'See where behavior changes',
                body: 'Compare paired outcomes. Keep newly introduced failures, shared failures, and incomplete evidence distinct.',
              },
              {
                n: '03',
                icon: FileJson2,
                title: 'Open the evidence',
                body: 'Inspect each repetition, validity reason, and container state. Export the finding with its supporting evidence.',
              },
            ].map(({ n, icon: Icon, title, body }) => (
              <article key={n}>
                <div className="step-top">
                  <Icon size={22} />
                  <span>{n}</span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="explorer-section" id="explorer">
          <div className="section-heading">
            <div>
              <span className="eyebrow">INSIDE THE EXPERIMENT CONSOLE</span>
              <h2>From a budget to every trial.</h2>
            </div>
            <p>
              Interactive illustrative fixture.
              <br />
              No containers or benchmarks run on this website.
            </p>
          </div>
          {children}
          <p className="explorer-note">
            <FlaskConical size={14} /> These sample values demonstrate policy and interface. They
            are not measurements.
          </p>
        </section>
        <section className="evidence-principles">
          <div>
            <span className="eyebrow">THE UNKNOWN STAYS UNKNOWN</span>
            <h2>
              Confidence comes
              <br />
              from the evidence.
            </h2>
          </div>
          <div>
            <article>
              <span>01 / VALIDITY</span>
              <h3>Missing metrics cannot pass.</h3>
              <p>
                Zero requests, unverified limits, and unhealthy or unknown generators remain
                visible.
              </p>
            </article>
            <article>
              <span>02 / INTERPRETATION</span>
              <h3>A tested budget has context.</h3>
              <p>
                Results apply to the declared workload, host, and limits. They are not production
                capacity recommendations.
              </p>
            </article>
          </div>
        </section>
        <section className="setup" id="setup">
          <div>
            <span className="eyebrow">YOUR MACHINE. YOUR EXPERIMENT.</span>
            <h2>
              Start small.
              <br />
              <em>Inspect everything.</em>
            </h2>
            <p>
              Explore the sample with a Rust engine and a local browser console. Docker is not
              required to analyze an evidence bundle.
            </p>
            <p className="setup-requirements">
              Archives for macOS (Apple Silicon) and Linux x64 need no Node, Rust or Docker for
              analysis. Building from source requires Rust 1.99.1, Node 22.16+ and pnpm 11.25.0.
            </p>
            <a className="text-link" href={`${repository}/releases/latest`}>
              Download the latest release <ArrowUpRight size={16} />
            </a>{' '}
            <a className="text-link" href={`${repository}/blob/main/README.md`}>
              Read the setup guide <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="terminal">
            <div className="terminal-header">
              <span>
                <Terminal size={15} /> source checkout
              </span>
              <Copy value={setup} label="Copy commands" />
            </div>
            <pre role="region" aria-label="Setup commands" tabIndex={0}>
              <code>
                <span className="terminal-comment"># Open the illustrative experiment</span>
                {'\n'}
                <span>$ </span>pnpm install --frozen-lockfile{'\n'}
                <span>$ </span>pnpm build:web{'\n'}
                <span>$ </span>cargo run -- demo
              </code>
            </pre>
            <p>
              <span className="status-dot" /> Comparison engine available · Docker/k6 runner
              experimental
            </p>
          </div>
        </section>
        <section className="faq">
          <div>
            <span className="eyebrow">BEFORE YOU RUN IT</span>
            <h2>
              Clear about
              <br />
              the boundaries.
            </h2>
          </div>
          <div>
            {[
              [
                'Are these real benchmark results?',
                'No. The explorer and budget map use explicitly illustrative evidence. They demonstrate the comparison policy and interface, not measured performance.',
              ],
              [
                'Can I run my own comparison?',
                'Yes. The opt-in Docker/k6 runner compares two local images of an HTTP service. With real Docker on macOS arm64 and Linux x64, it caught an out-of-memory regression and a CPU-limit regression. It is labelled experimental because its own measurement overhead is not quantified yet: trust OOM kills and clear threshold failures, not small latency differences.',
              ],
              [
                'Does a passing cell mean a safe production limit?',
                'No. Results apply only to the declared workload, host, and tested limits. Missing evidence remains inconclusive. The policy is not a statistical-significance test.',
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="closing">
          <span className="closing-mark">
            <MemoryStick size={27} />
          </span>
          <h2>
            Understand the change.
            <br />
            Before changing the limits.
          </h2>
          <a className="button primary" href="#explorer">
            Open the experiment <ArrowDown size={17} />
          </a>
          <span className="eyebrow">EXPLICIT LIMITS. INSPECTABLE EVIDENCE.</span>
        </section>
      </main>
      <footer>
        <Brand />
        <CreatorCredit />
        <a href={repository}>
          Source on GitHub <ArrowUpRight size={14} />
        </a>
      </footer>
    </div>
  );
}
