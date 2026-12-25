// Building blocks of the project site: commands, answers and the footer.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { CreatorCredit } from '../../../packages/ui/CreatorCredit';
import './kit.css';

const github = 'https://github.com/straumandi';

export interface Snippet {
  label: string;
  code: string;
}

function CopyButton({ value, what }: { value: string; what: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'unavailable'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      className="button subtle button-ghost"
      aria-label={`Copy ${what}`}
      data-state={state}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState('copied');
        } catch {
          setState('unavailable');
        }
      }}
    >
      {state === 'copied' ? <Check size={15} /> : <Copy size={15} />}
      <span role="status">
        {{ idle: 'Copy', copied: 'Copied', unavailable: 'Select the text to copy it' }[state]}
      </span>
    </button>
  );
}

/** One block per line, so that a long line wraps with an indent. Shell comments step back. */
function Lines({ code }: { code: string }) {
  return code.split('\n').map((line, i) => {
    const at = line.search(/(^|\s)#\s/);
    return (
      <span className="s-line" key={i}>
        {at < 0 ? line : line.slice(0, at)}
        {at >= 0 && <span className="s-comment">{line.slice(at)}</span>}
      </span>
    );
  });
}

/** A block to copy. Several snippets become tabs; one snippet shows its label. */
export function Code({ name, snippets }: { name: string; snippets: readonly Snippet[] }) {
  const id = useId();
  const [index, setIndex] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = snippets[index] ?? snippets[0];
  const tabbed = snippets.length > 1;
  const move = (event: KeyboardEvent) => {
    const last = snippets.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setIndex(next);
    tabs.current[next]?.focus();
  };
  const code = (
    <pre role="region" aria-label={name}>
      <code>
        <Lines code={current.code} />
      </code>
    </pre>
  );
  return (
    <div className="s-code">
      <div className="s-code-bar">
        {tabbed ? (
          <div className="s-tabs" role="tablist" aria-label={name}>
            {snippets.map((s, i) => (
              <button
                key={s.label}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`${id}-tab-${i}`}
                aria-controls={`${id}-panel`}
                aria-selected={i === index}
                tabIndex={i === index ? 0 : -1}
                onClick={() => setIndex(i)}
                onKeyDown={move}
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : (
          <span>{current.label}</span>
        )}
        <CopyButton key={index} value={current.code} what={name.toLowerCase()} />
      </div>
      {tabbed ? (
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${index}`}>
          {code}
        </div>
      ) : (
        code
      )}
    </div>
  );
}

/** npm first, because the readers have Node; verified downloads are one tab away. */
export function InstallCode({ product, version }: { product: string; version: string }) {
  const archive = (target: string, check: string) =>
    [
      `name=${product}-${version}-${target}`,
      `from=${github}/${product}/releases/download/v${version}`,
      `curl -fLO "$from/$name.{tar.gz,cdx.json,SHA256SUMS}"`,
      `${check} "$name.SHA256SUMS" && tar -xzf "$name.tar.gz"`,
      `export PATH="$PWD/$name/bin:$PATH"  # for this terminal`,
      '',
      `${product} demo  # opens the example in your browser`,
    ].join('\n');
  return (
    <Code
      name="Install commands"
      snippets={[
        {
          label: 'npm',
          code: [
            `npx @straumandi/${product} demo  # opens the example in your browser`,
            '',
            '# Install it for all your projects. Or: pnpm add -g, bun add -g',
            `npm install --global @straumandi/${product}`,
            `${product} --help`,
          ].join('\n'),
        },
        { label: 'macOS', code: archive('aarch64-apple-darwin', 'shasum -a 256 -c') },
        { label: 'Linux', code: archive('x86_64-unknown-linux-gnu', 'sha256sum -c') },
        {
          label: 'From source',
          code: [
            '# needs Rust 1.99.1, Node 22.16+ and pnpm 11.25.0',
            `git clone ${github}/${product}.git && cd ${product}`,
            'pnpm install --frozen-lockfile',
            'pnpm build:web',
            'cargo run -- demo',
          ].join('\n'),
        },
      ]}
    />
  );
}

export function InstallNotes({ product, children }: { product: string; children?: ReactNode }) {
  return (
    <div className="s-notes">
      {children}
      <p>
        It runs on Macs with Apple Silicon and on Linux x64 with glibc 2.34 or newer, for example
        Ubuntu 22.04. There is no version for Windows or Intel Macs yet.
      </p>
      <p>
        If you download with a browser, macOS says “Not Opened”, because Apple hasn’t checked the
        program.{' '}
        <a className="s-link" href={`${github}/${product}#from-a-release-archive`}>
          How to open it anyway
        </a>
      </p>
      <p>
        <a className="s-link" href={`${github}/${product}/releases/latest`}>
          Download the latest release
        </a>
      </p>
    </div>
  );
}

/** Registering the MCP server, for the clients people use most. */
export function AgentSetup({ product, trust = false }: { product: string; trust?: boolean }) {
  const command = `npx -y @straumandi/${product} mcp${trust ? ' --trust' : ''}`;
  return (
    <Code
      name="Agent setup"
      snippets={[
        { label: 'Claude Code', code: `claude mcp add ${product} -- ${command}` },
        { label: 'Codex', code: `codex mcp add ${product} -- ${command}` },
        {
          label: 'Other clients',
          code: JSON.stringify(
            { mcpServers: { [product]: { command: 'npx', args: command.split(' ').slice(1) } } },
            null,
            2,
          ),
        },
      ]}
    />
  );
}

export function Answers({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="s-answers">
      {items.map(([question, answer]) => (
        <div key={question}>
          <dt>{question}</dt>
          <dd>{answer}</dd>
        </div>
      ))}
    </dl>
  );
}

const suite = [
  ['rebuildlens', 'RebuildLens', 'Why did Turborepo run this task again?'],
  ['modulelens', 'ModuleLens', 'Why does this import work in my editor and fail when I run it?'],
  ['resourcefitlens', 'ResourceFitLens', 'Does the new release still fit the old memory limit?'],
] as const;

export function SiteFooter({ product, brand }: { product: string; brand: ReactNode }) {
  const repository = `${github}/${product}`;
  return (
    <footer className="s-footer">
      <div className="s-wrap">
        <div className="s-footer-top">
          <div>
            <h2>The other two Lens tools</h2>
            <div className="s-siblings">
              {suite
                .filter(([slug]) => slug !== product)
                .map(([slug, name, question]) => (
                  <a key={slug} href={`https://straumandi.github.io/${slug}/`}>
                    <strong>{name}</strong>
                    {question}
                  </a>
                ))}
            </div>
          </div>
          <div>
            <h2>Project</h2>
            <div className="s-footer-links">
              <a href={`${repository}#readme`}>Documentation</a>
              <a href={`${repository}/releases`}>Releases</a>
              <a href={`${repository}/issues`}>Report a problem</a>
              <a href={`${repository}/blob/main/CONTRIBUTING.md`}>Contribute</a>
              <a href={`${repository}/blob/main/SECURITY.md`}>Security</a>
              <a href={`${repository}/blob/main/LICENSE`}>MIT license</a>
            </div>
          </div>
        </div>
        <div className="s-footer-end">
          {brand}
          <CreatorCredit />
        </div>
      </div>
    </footer>
  );
}
