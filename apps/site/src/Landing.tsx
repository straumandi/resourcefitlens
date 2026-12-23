import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { version } from '../../../package.json';
import { Brand, Theme } from '../../../packages/ui/shared';
import recordedSample from '../../../packages/contracts/demo.json';
import { parseReport } from '../../../packages/contracts';
import { AgentSetup, Answers, Code, InstallCode, InstallNotes, SiteFooter } from './kit';

const repository = 'https://github.com/straumandi/resourcefitlens';
const sample = parseReport(recordedSample, 'The bundled example');
type Release = 'baseline' | 'candidate';
const cpus = [...new Set(sample.cells.map((c) => c.budget.cpu))];
const memories = [...new Set(sample.cells.map((c) => c.budget.memoryMiB))];
const p95Limit = sample.experiment.policy.p95MaxMs;

/** "checkout-api:1.9.0 (illustrative)" → "1.9.0" */
const tag = (image: string) => /:(\S+)/.exec(image)?.[1] ?? image;

function Limit({ cpu, memory, release }: { cpu: number; memory: number; release: Release }) {
  const cell = sample.cells.find((c) => c.budget.cpu === cpu && c.budget.memoryMiB === memory)!;
  const { outcome, medianTrialP95Ms, trials } = cell[release];
  const outOfMemory = trials.some((t) => t.oomKilled);
  return (
    <li className={'limit is-' + outcome}>
      <span className="sr-only">
        {memory} MiB, {cpu} CPU:{' '}
      </span>
      <strong>{outcome === 'pass' ? 'fits' : outOfMemory ? 'out of memory' : 'too slow'}</strong>
      {!outOfMemory && medianTrialP95Ms !== null && <span>{medianTrialP95Ms} ms</span>}
    </li>
  );
}

function Limits({ release }: { release: Release }) {
  return (
    <div className="limits">
      <h2>
        {release === 'baseline' ? 'Running now' : 'New release'}{' '}
        <code>{tag(sample.experiment[release])}</code>
      </h2>
      <div className="limits-grid">
        <div className="limits-memory" aria-hidden="true">
          {memories.map((memory) => (
            <span key={memory}>{memory} MiB</span>
          ))}
        </div>
        {cpus.map((cpu) => (
          <div className="limits-row" key={cpu} style={{ '--cpu': cpu } as React.CSSProperties}>
            <span aria-hidden="true">{cpu} CPU</span>
            <ul>
              {memories.map((memory) => (
                <Limit key={memory} cpu={cpu} memory={memory} release={release} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Comparison() {
  return (
    <figure className="fit">
      <div className="fit-pair">
        <Limits release="baseline" />
        <Limits release="candidate" />
      </div>
      <figcaption>
        Example data, not a measurement. Each box is one combination of limits; a bigger box means
        more memory or CPU. A release fits when it stays alive and answers 95% of requests within{' '}
        {p95Limit} ms.
      </figcaption>
    </figure>
  );
}

const asked = sample.cells.find((c) => c.candidate.trials.some((t) => t.oomKilled))!;
const answer = JSON.stringify(
  {
    budget: `${asked.budget.memoryMiB} MiB / ${asked.budget.cpu} CPU`,
    outcome: asked.outcome,
    title: asked.title,
    candidate: {
      outcome: asked.candidate.outcome,
      oomKills: asked.candidate.trials.filter((t) => t.oomKilled).length,
      reason: asked.candidate.reason,
    },
  },
  null,
  2,
);

export function Landing({ children }: { children: ReactNode }) {
  return (
    <div className="site" id="top">
      <a className="skip" href="#explorer">
        Skip to explorer
      </a>
      <nav className="s-wrap s-nav" aria-label="Main navigation">
        <Brand />
        <a className="s-optional" href="#explorer">
          Try it
        </a>
        <a href="#install">Install</a>
        <a className="s-optional" href="#agents">
          AI agents
        </a>
        <a href={repository}>GitHub</a>
        <Theme />
      </nav>
      <main>
        <section className="s-wrap s-hero">
          <div className="s-hero-text">
            <h1>
              Ship the change. <span>Know its limits.</span>
            </h1>
            <div>
              <p className="s-lead">
                ResourceFitLens runs your current and your new container image under the same load
                and the same memory and CPU limits. You see at which limit the new one starts to
                fail.
              </p>
              <div className="s-actions">
                <a className="button primary" href="#install">
                  Install ResourceFitLens
                </a>
                <a className="button" href="#explorer">
                  Try it in the browser <ArrowRight size={17} />
                </a>
              </div>
              <p className="s-terms">
                Free and open source. Runs on your computer, without an account.
              </p>
            </div>
          </div>
          <Comparison />
        </section>

        <section id="explorer" className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Look into the failures</h2>
              <p>
                This is the real inspector with the example from above. Pick a limit to see every
                test run behind it. This website can’t start containers.
              </p>
            </div>
            <div className="s-bleed">{children}</div>
          </div>
        </section>

        <section className="s-section">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>What it caught with real containers</h2>
              <p>
                Three pairs of small test services, run with Docker on macOS and Linux. Here the
                results are measured.
              </p>
            </div>
            <table className="caught">
              <thead>
                <tr>
                  <th scope="col">Change in the new image</th>
                  <th scope="col">Smaller limit</th>
                  <th scope="col">Larger limit</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">A Python service keeps 2 MiB of every request in memory</th>
                  <td>
                    <strong className="is-bad">Killed in every run</strong> 128 MiB
                  </td>
                  <td>
                    <strong>Still fits</strong> 512 MiB
                  </td>
                </tr>
                <tr>
                  <th scope="row">A Node service uses 25 ms of CPU time per request</th>
                  <td>
                    <strong className="is-bad">Too slow</strong> 0.25 CPU
                  </td>
                  <td>
                    <strong>Still fits</strong> 1 CPU
                  </td>
                </tr>
                <tr>
                  <th scope="row">Nothing, the image is the same</th>
                  <td>Not run</td>
                  <td>
                    <strong>No difference</strong>
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="caught-note">
              Running containers is still experimental. Trust memory kills and clear failures, not
              small differences in response time.{' '}
              <a className="s-link" href={`${repository}/blob/main/docs/RELEASE_VALIDATION.md`}>
                All recorded runs
              </a>
            </p>
          </div>
        </section>

        <section id="install" className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Test your own images</h2>
            </div>
            <div className="s-split">
              <h3>1. Install it</h3>
              <InstallCode product="resourcefitlens" version={version} />
              <InstallNotes product="resourcefitlens">
                <p>
                  Reading results needs nothing else. Running a comparison needs Docker and two
                  local images of an HTTP service.
                </p>
              </InstallNotes>
            </div>
            <div className="s-split">
              <h3>2. Describe the comparison, then run it</h3>
              <Code
                name="Comparison commands"
                snippets={[
                  {
                    label: 'With your plan file',
                    code: [
                      'resourcefitlens plan my.plan.json  # checks it, starts nothing',
                      '',
                      'resourcefitlens run my.plan.json --output experiment.json --trust',
                      'resourcefitlens compare experiment.json --open',
                    ].join('\n'),
                  },
                ]}
              />
              <div className="s-notes">
                <p>
                  The plan names both images, the limits to test and the load. The download has an
                  example in <code>share/resourcefitlens/examples</code>.
                </p>
                <p>
                  <code>--trust</code> says that you have read the plan and want to start its
                  containers.{' '}
                  <a className="s-link" href={`${repository}/blob/main/docs/RUNNER.md`}>
                    Runner guide
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="agents" className="s-section">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Let your coding agent read the results</h2>
              <p>
                ResourceFitLens is also an MCP server. Your agent can draft and check a plan, and
                look up where and why the new release failed.
              </p>
            </div>
            <div className="s-split s-ask">
              <div className="s-exchange">
                <blockquote>“Can the new release keep its 128 MiB limit?”</blockquote>
                <Code
                  name="Example answer"
                  snippets={[{ label: 'What the agent gets back (excerpt)', code: answer }]}
                />
              </div>
              <div className="s-notes">
                <AgentSetup product="resourcefitlens" />
                <p>
                  Run this in your repository. Through MCP the agent can’t start containers or read
                  files outside the project; starting a run stays a command that you approve.{' '}
                  <a className="s-link" href={`${repository}/blob/main/docs/MCP.md`}>
                    MCP guide
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Good to know before you start</h2>
            </div>
            <Answers
              items={[
                [
                  'Which services can I test?',
                  'Anything that answers HTTP and runs from a local Docker image. The load comes from k6, which runs in its own container. You can use the built-in request or your own k6 script.',
                ],
                [
                  'Does “fits” mean the limit is safe in production?',
                  'No. It means the release passed under this load, on this machine, at this limit. Production traffic is different. Use the result to find limits that clearly don’t work.',
                ],
                [
                  'How sure is a result?',
                  'Every combination is tested several times, and you see each run. If runs are missing, or the limit could not be verified, the result is “inconclusive” and not a pass.',
                ],
                [
                  'What leaves my computer?',
                  'ResourceFitLens sends nothing. Saved results contain image names, a description of the machine and error messages, so read them before you share them. A coding agent sends the answers it reads to its model provider.',
                ],
              ]}
            />
          </div>
        </section>
      </main>
      <SiteFooter product="resourcefitlens" brand={<Brand />} />
    </div>
  );
}
