import logo from '../../assets/logo.svg';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Sun, Moon, Download, Upload, X, Copy as CopyIcon, Check, ArrowRight } from 'lucide-react';
import { setTheme, useTheme } from './theme';
export const PRODUCT = 'ResourceFitLens';
export const SLUG: string = 'resourcefitlens';
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
export function Provider({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
export function Mark() {
  return <img src={logo} alt="" width={36} height={36} className="mark" />;
}
export function Brand() {
  return (
    <a className="brand" href="#top">
      <Mark />
      <span>
        ResourceFit<span className="brand-lens">Lens</span>
      </span>
      <span className="preview">preview</span>
    </a>
  );
}
export function Theme() {
  const theme = useTheme();
  return (
    <button
      className="icon-button"
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}
/** Correct singular/plural for visible counts, e.g. "1 evidence difference". */
export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}
/** Heading whose level shifts down when the inspector is embedded in a page with its own h1. */
export function Heading({
  level,
  children,
  className,
}: {
  level: number;
  children: ReactNode;
  className?: string;
}) {
  const Tag = `h${Math.min(Math.max(level, 1), 6)}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  return <Tag className={className}>{children}</Tag>;
}
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>;
}
// Larger than any valid response; the engine bounds budgets, trials and evidence text.
const RESPONSE_LIMIT = 16 * 1024 * 1024;
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length > RESPONSE_LIMIT) throw new Error('The local service response is too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The local service returned a response that is not JSON. Restart the session.');
  }
}
/** Shows the recorded sample until a live session report has been validated by `parse`. */
export function useReport<T>(sample: T, parse: (data: unknown) => T) {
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
      return parse(await readJson(r));
    },
    // A payload outside the contract will not change on retry.
    retry: (failures, error) => error.name !== 'ContractError' && failures < 3,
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
export function Import<T>({
  token,
  onImport,
  checkInput,
  parseResult,
  errorMessage,
}: {
  token: string;
  onImport: (r: T) => void;
  /** Rejects a malformed bundle before it is sent; the engine validates it again. */
  checkInput: (data: unknown) => unknown;
  parseResult: (data: unknown) => T;
  errorMessage: (data: unknown) => string | null;
}) {
  const [files, setFiles] = useState<(File | undefined)[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cache = SLUG === 'cachewhy';
  const read = async (f: File | undefined) => {
    if (!f) throw new Error('Choose the required evidence files.');
    if (f.size > 8 * 1024 * 1024) throw new Error('Each evidence file must be at most 8 MiB.');
    let data: unknown;
    try {
      data = JSON.parse(await f.text());
    } catch {
      throw new Error(`${f.name} is not valid JSON.`);
    }
    checkInput(data);
    return data;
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
                const result = await readJson(res);
                if (!res.ok)
                  throw new Error(errorMessage(result) ?? 'Evidence could not be analyzed');
                onImport(parseResult(result));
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
