import { useState, useEffect, useRef, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  Sun,
  Moon,
  ArrowUpRight,
  Download,
  Upload,
  X,
  Copy as CopyIcon,
  Check,
  Command,
  ArrowRight,
} from 'lucide-react';
export const PRODUCT = 'ResourceFitLens';
export const SLUG: string = 'resourcefitlens';
// GitHub repository administration is separate from the product rename.
const REPOSITORY_SLUG = 'headroom';
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
export function Provider({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="mark">
      <path
        d="M5 27V17h5v10m3 0V11h5v16m3 0V5h5v22"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M3 27h26" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
export function Brand() {
  return (
    <a className="brand" href="#top">
      <Mark />
      {PRODUCT}
      <span className="preview">preview</span>
    </a>
  );
}
export function Theme() {
  const [theme, setTheme] = useState(() => localStorage.getItem(SLUG + '-theme') ?? 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(SLUG + '-theme', theme);
    const sync = () => setTheme(localStorage.getItem(SLUG + '-theme') ?? theme);
    window.addEventListener(SLUG + '-theme-change', sync);
    return () => window.removeEventListener(SLUG + '-theme-change', sync);
  }, [theme]);
  return (
    <button
      className="icon-button"
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      onClick={() => {
        const next = theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(SLUG + '-theme', next);
        setTheme(next);
        window.dispatchEvent(new Event(SLUG + '-theme-change'));
      }}
    >
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>;
}
export function useReport<T>(sample: T) {
  const [token] = useState(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const incoming = params.get('session');
    if (incoming) {
      sessionStorage.setItem(SLUG + '-session', incoming);
      history.replaceState(null, '', location.pathname + location.search);
    }
    return incoming ?? sessionStorage.getItem(SLUG + '-session') ?? '';
  });
  const [override, setOverride] = useState<T | null>(null);
  const query = useQuery({
    queryKey: [SLUG, 'report', token],
    enabled: !!token,
    queryFn: async () => {
      const r = await fetch('/api/report', { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error('Session unavailable. Reopen the link printed by the CLI.');
      return (await r.json()) as T;
    },
  });
  return {
    report: override ?? query.data ?? sample,
    token,
    setReport: setOverride,
    error: query.error?.message,
    loading: !!token && query.isPending,
  };
}
export function Copy({ value, label = 'Copy summary' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <button
        className="button subtle"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            setError('Clipboard unavailable. Use export instead.');
          }
        }}
      >
        {copied ? <Check size={15} /> : <CopyIcon size={15} />} {copied ? 'Copied' : label}
      </button>
      {error && <span role="status">{error}</span>}
    </>
  );
}
function save(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Export({ report }: { report: unknown }) {
  return (
    <Modal
      title="Export this comparison"
      trigger={
        <>
          <Download size={16} /> Export
        </>
      }
    >
      <p>
        Exports contain normalized evidence and computed findings. The inspector adds no session
        credential or source snapshot.
      </p>
      <p>
        Project names, paths, image identities, and captured diagnostic text may still be sensitive.
        Review before sharing.
      </p>
      <pre role="region" aria-label="Exported evidence" className="export-code" tabIndex={0}>
        {JSON.stringify(report, null, 2)}
      </pre>
      <button className="button primary" onClick={() => save(report, SLUG + '-comparison.json')}>
        <Download size={16} /> Download JSON
      </button>
    </Modal>
  );
}
export function Modal({
  title,
  trigger,
  children,
}: {
  title: string;
  trigger: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className="button">{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="modal">
          <div className="modal-header">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close dialog">
              <X size={20} />
            </Dialog.Close>
          </div>
          <Dialog.Description asChild>
            <div className="sr-only">Review details and available actions.</div>
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Import<T>({ token, onImport }: { token: string; onImport: (r: T) => void }) {
  const [files, setFiles] = useState<(File | undefined)[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cache = SLUG === 'cachewhy';
  const read = async (f: File | undefined) => {
    if (!f) throw new Error('Choose the required evidence files.');
    if (f.size > 8 * 1024 * 1024) throw new Error('Each evidence file must be at most 8 MiB.');
    return JSON.parse(await f.text()) as unknown;
  };
  return (
    <Modal
      title={cache ? 'Compare two builds' : 'Open an experiment'}
      trigger={
        <>
          <Upload size={16} /> {cache ? 'Compare builds' : 'Open evidence'}
        </>
      }
    >
      {!token ? (
        <>
          <p>
            Start a local session to analyze your own evidence with the Rust engine. This static
            preview runs no backend and reads no repository files.
          </p>
          <pre role="region" aria-label="Commands" tabIndex={0}>
            {cache
              ? 'cargo run -- compare before.json after.json --open'
              : 'cargo run -- compare experiment.json --open'}
          </pre>
          <p>The bundled example remains available below.</p>
        </>
      ) : (
        <>
          <p>
            {cache
              ? 'Choose actual Turbo run summaries, not dry-run plans. Commands and environment values are excluded from the normalized comparison.'
              : 'Choose a schema 1 experiment bundle. Imported evidence never starts containers or workloads.'}
          </p>
          {(cache ? ['Before build', 'After build'] : ['Experiment bundle']).map((label, i) => (
            <label className="file-label" key={label}>
              {label}
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) =>
                  setFiles((old) => {
                    const a = [...old];
                    a[i] = e.target.files?.[0];
                    return a;
                  })
                }
              />
            </label>
          ))}
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button
            className="button primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                const payload = cache
                  ? { before: await read(files[0]), after: await read(files[1]) }
                  : await read(files[0]);
                const res = await fetch('/api/compare', {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                });
                const result: unknown = await res.json();
                if (!res.ok) {
                  const message =
                    typeof result === 'object' &&
                    result !== null &&
                    'error' in result &&
                    typeof result.error === 'string'
                      ? result.error
                      : 'Evidence could not be analyzed';
                  throw new Error(message);
                }
                onImport(result as T);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Could not read evidence');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Analyzing…' : 'Analyze evidence'}
            <ArrowRight size={15} />
          </button>
        </>
      )}
    </Modal>
  );
}
export function AppHeader({ label, children }: { label: string; children: ReactNode }) {
  return (
    <header className="app-header">
      <Brand />
      <div className="header-center">
        <span className="status-dot" />
        {label}
      </div>
      <div className="header-actions">
        {children}
        <Theme />
      </div>
    </header>
  );
}
export function useSearch() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return ref;
}
export function Landing({ children }: { children: ReactNode }) {
  const cache = SLUG === 'cachewhy';
  return (
    <div className="site" id="top">
      <a className="skip" href="#explorer">
        Skip to explorer
      </a>
      <nav className="site-nav">
        <Brand />
        <div>
          <a href="#workflow">How it works</a>
          <a href="#setup">Get started</a>
          <a href={`https://github.com/straumandi/${REPOSITORY_SLUG}`} className="github-link">
            GitHub <ArrowUpRight size={14} />
          </a>
          <Theme />
        </div>
      </nav>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="status-dot" /> LOCAL FIRST · OPEN SOURCE IN THE MAKING
            </div>
            <h1>
              {cache ? (
                <>
                  Your build ran again.
                  <br />
                  <em>Find out why.</em>
                </>
              ) : (
                <>
                  Ship the change.
                  <br />
                  <em>Know its limits.</em>
                </>
              )}
            </h1>
            <p>
              {cache
                ? 'Two builds. One clear explanation. Follow changed inputs to the task that ran again, with the evidence beside it.'
                : 'Compare two releases under the same workload and explicit resource budgets. See the change, then inspect every trial behind it.'}
            </p>
            <div className="hero-actions">
              <a className="button primary" href="#explorer">
                Explore the {cache ? 'comparison' : 'matrix'} <ArrowRight size={16} />
              </a>
              <a className="button" href="#setup">
                <Command size={15} /> Run locally
              </a>
            </div>
            <div className="hero-note">
              Rust core <span>·</span> React inspector <span>·</span> No account
            </div>
          </div>
          <div
            className="hero-art"
            aria-label={
              cache
                ? 'Example: changed source input leads to changed build key'
                : 'Illustrative before and after budget comparison'
            }
          >
            <div className="art-label">
              {cache ? 'THE QUESTION → THE EVIDENCE' : 'RELEASE 1.8 → RELEASE 1.9'}
            </div>
            {cache ? (
              <>
                <div className="art-task">
                  <Badge tone="warn">CACHE MISS</Badge>
                  <code>@fixture/shared#build</code>
                </div>
                <div className="art-connector" />
                <div className="art-diff">
                  <small>RECORDED INPUT FINGERPRINT</small>
                  <code>src/index.js</code>
                  <div>
                    <span>8f2a…6d31</span>
                    <ArrowRight size={18} />
                    <strong>b19c…32fa</strong>
                  </div>
                </div>
                <div className="art-answer">
                  A declared file input changed.
                  <small>Inspect the actual Turbo fixture in the explorer.</small>
                </div>
              </>
            ) : (
              <>
                <div className="mini-grid">
                  <span>Memory / CPU</span>
                  <span>Baseline</span>
                  <span>Candidate</span>
                  {['128 MiB / 1', '256 MiB / 1', '512 MiB / 1'].map((s, i) => (
                    <div className="mini-row" key={s}>
                      <code>{s}</code>
                      <Badge tone="good">Pass</Badge>
                      <Badge tone={i === 0 ? 'bad' : 'good'}>{i === 0 ? 'OOM' : 'Pass'}</Badge>
                    </div>
                  ))}
                </div>
                <div className="art-answer">
                  The change shows up at 128 MiB.
                  <small>Illustrative sample. Not measured benchmark data.</small>
                </div>
              </>
            )}
          </div>
        </section>
        <section id="workflow" className="workflow">
          <div>
            <span className="eyebrow">A SHORTER INVESTIGATION</span>
            <h2>{cache ? 'Less log archaeology.' : 'Every cell has a reason.'}</h2>
          </div>
          {(cache
            ? [
                [
                  '01',
                  'Bring two real builds',
                  'Import actual Turbo run summaries. Compare evidence without rerunning project commands.',
                ],
                [
                  '02',
                  'Follow the difference',
                  'Changed file fingerprints, task metadata, and upstream links stay attached to each finding.',
                ],
                [
                  '03',
                  'Share what you learned',
                  'Export normalized JSON or a portable HTML evidence report. Review identifiers before sharing.',
                ],
              ]
            : [
                [
                  '01',
                  'Declare the experiment',
                  'Two images, one HTTP workload, explicit limits and a transparent repetition policy.',
                ],
                [
                  '02',
                  'Compare tested budgets',
                  'Passing, failing, OOM, and incomplete evidence remain distinct. Open a cell to inspect repetitions.',
                ],
                [
                  '03',
                  'Keep the uncertainty',
                  'Unknown metrics cannot pass. Workload and host context stay beside the result.',
                ],
              ]
          ).map(([n, title, body]) => (
            <article key={n}>
              <span>{n}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </section>
        <section id="explorer" className="explorer-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">TRY THE INSPECTOR</span>
              <h2>
                {cache ? 'From “miss” to a useful next step.' : 'From budget to individual trial.'}
              </h2>
            </div>
            <p>
              {cache
                ? 'Recorded real Turbo fixture. No repository access from this website.'
                : 'Illustrative fixture. No measurements or container execution from this website.'}
            </p>
          </div>
          {children}
        </section>
        <section id="setup" className="setup">
          <div>
            <span className="eyebrow">BUILD FROM SOURCE</span>
            <h2>
              A local tool.
              <br />
              Your evidence stays yours.
            </h2>
            <p>
              This is an early source preview, not a published package. Requires Rust stable, Node
              22.16+ and pnpm. The repository is private during incubation.
            </p>
            <a
              className="text-link"
              href={`https://github.com/straumandi/${REPOSITORY_SLUG}/blob/main/README.md`}
            >
              Repository and setup guide <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="terminal">
            <div>
              <span />
              <span />
              <span />
              <small>source checkout</small>
            </div>
            <pre>
              <code>
                <span>$ </span>pnpm install{'\n'}
                <span>$ </span>pnpm build:web{'\n'}
                <span>$ </span>cargo run -- demo
              </code>
            </pre>
            <p>
              {cache
                ? 'Turbo 2.x summary adapter · recorded fixture tested'
                : 'Comparison engine implemented · Docker runner experimental'}
            </p>
          </div>
        </section>
        <section className="faq">
          <h2>Clear about the boundaries.</h2>
          {(cache
            ? [
                [
                  'Does it support my Next.js or React project?',
                  'The initial adapter compares Turbo task-cache evidence. A React, Next.js, or Node project using Turbo can participate. Standalone Next.js internals, runtime caches, Nx, and Gradle are future adapters.',
                ],
                [
                  'Does every miss mean wasted work?',
                  'No. Changed inputs often require a rebuild. A matching key with a miss does not prove eviction or an unavailable remote cache. The report preserves that uncertainty.',
                ],
                [
                  'Does it upload my code?',
                  'There is no hosted backend or telemetry. The local analyzer omits commands, environment values, and source text from normalized reports. Review names, paths, and hashes before sharing.',
                ],
              ]
            : [
                [
                  'Are the sample numbers real benchmark results?',
                  'No. The explorer uses explicitly illustrative evidence to demonstrate the comparison policy and interface. It is never presented as a measured performance claim.',
                ],
                [
                  'Can I run my own comparison?',
                  'The CLI analyzes versioned experiment bundles. An opt-in Docker/k6 HTTP runner is implemented but has not been validated against a Docker engine in the development environment. Its results require independent validation.',
                ],
                [
                  'Does a passing cell mean a safe production limit?',
                  'No. Results apply only to the declared workload, host, and tested limits. Missing evidence remains inconclusive, and the policy is not a statistical-significance test.',
                ],
              ]
          ).map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
      </main>
      <footer>
        <Brand />
        <p>Evidence before guesses. Built to stay local.</p>
        <a href={`https://github.com/straumandi/${REPOSITORY_SLUG}`}>
          Source on GitHub <ArrowUpRight size={14} />
        </a>
      </footer>
    </div>
  );
}
