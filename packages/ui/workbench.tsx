// The list-and-answer workspace. This file and workbench.css are identical in the three Lens
// repositories (rebuildlens, modulelens, resourcefitlens); change them in all three.
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { ChevronLeft, Search } from 'lucide-react';
import './workbench.css';

export type Tone = 'good' | 'warn' | 'bad' | 'neutral';

function H({ level, children }: { level: number; children: ReactNode }) {
  const Name = `h${Math.min(Math.max(level, 1), 6)}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  return <Name>{children}</Name>;
}

/** A result in one word. The word carries the meaning; the color only repeats it. */
export function Tag({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`wb-tag ${tone}`}>{children}</span>;
}

/** The first thing on the page: the whole result in a sentence. */
export function Opening({
  level,
  title,
  children,
  aside,
}: {
  level: number;
  title: ReactNode;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="wb-opening">
      <div>
        <H level={level}>{title}</H>
        {children && <p>{children}</p>}
      </div>
      {aside && <div className="wb-aside">{aside}</div>}
    </div>
  );
}

/** The answer for the selected entry: what it is about, the finding, and why. */
export function Answer({
  level,
  subject,
  action,
  title,
  children,
}: {
  level: number;
  subject: ReactNode;
  action?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="wb-answer">
      <div className="wb-subject">
        <div>{subject}</div>
        {action}
      </div>
      <H level={level}>{title}</H>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Section({
  level,
  title,
  children,
}: {
  level: number;
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="wb-section">
      <H level={level}>{title}</H>
      {children}
    </section>
  );
}

export function Next({ children }: { children: ReactNode }) {
  return (
    <p className="wb-next">
      <strong>Next:</strong> {children}
    </p>
  );
}

export interface Group<T> {
  id: string;
  title: ReactNode;
  items: readonly T[];
  /** Shown at the end of the group's title line instead of the number of entries. */
  end?: ReactNode;
}
export interface Filter<T> {
  id: string;
  label: string;
  test: (item: T) => boolean;
}

/**
 * A searchable, grouped list next to the answer for the selected entry. On narrow screens the
 * two take turns: choosing an entry opens its answer, and a button leads back to the list.
 */
export function Workbench<T>({
  label,
  searchLabel,
  placeholder,
  groups,
  filters = [],
  idOf,
  textOf,
  row,
  selected,
  onSelect,
  selectOnArrow = true,
  initialView = 'list',
  above,
  empty,
  detailLabel,
  back,
  level,
  children,
}: {
  label: string;
  searchLabel: string;
  placeholder: string;
  groups: readonly Group<T>[];
  /** Filters without a match are left out, so an empty choice is never offered. */
  filters?: readonly Filter<T>[];
  idOf: (item: T) => string;
  textOf: (item: T) => string;
  row: (item: T) => ReactNode;
  selected: string;
  onSelect: (id: string) => void;
  /** False when choosing an entry starts work; arrows then move focus and Enter chooses. */
  selectOnArrow?: boolean;
  initialView?: 'list' | 'detail';
  above?: ReactNode;
  /** Shown when there is nothing to list even without a search or filter. */
  empty?: ReactNode;
  detailLabel: string;
  back: string;
  level: number;
  children: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState(initialView);
  const uid = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const all = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const offered = useMemo(
    () =>
      filters
        .map((f) => ({ ...f, count: all.filter(f.test).length }))
        .filter((f) => f.count > 0 || f.id === filter),
    [filters, all, filter],
  );
  const shown = useMemo(() => {
    const test = filters.find((f) => f.id === filter)?.test ?? (() => true);
    const wanted = query.trim().toLowerCase();
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter((i) => test(i) && textOf(i).toLowerCase().includes(wanted)),
      }))
      .filter((g) => g.items.length);
  }, [groups, filters, filter, query, textOf]);
  const visible = shown.flatMap((g) => g.items);
  const tabStop = visible.some((i) => idOf(i) === selected)
    ? selected
    : visible[0] && idOf(visible[0]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setView('list');
        // The list can still be hidden on a narrow screen until React has rendered it.
        requestAnimationFrame(() => searchRef.current?.focus());
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // A new answer starts at its top, also when it was chosen from within a longer one.
  const previous = useRef(selected);
  useEffect(() => {
    if (previous.current === selected) return;
    previous.current = selected;
    if ((detailRef.current?.getBoundingClientRect().top ?? 0) < 0)
      detailRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [selected]);

  /** The back button only exists visually while list and answer take turns. */
  const takesTurns = () =>
    !!backRef.current && getComputedStyle(backRef.current).display !== 'none';
  const option = (id: string | undefined) =>
    [...(listRef.current?.querySelectorAll<HTMLElement>('[role=option]') ?? [])].find(
      (el) => el.dataset.id === id,
    );
  const choose = (id: string) => {
    onSelect(id);
    setView('detail');
    requestAnimationFrame(() => {
      if (!takesTurns()) return;
      detailRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
      detailRef.current?.focus({ preventScroll: true });
    });
  };
  const move = (e: ReactKeyboardEvent) => {
    const focused = e.target instanceof HTMLElement ? e.target.dataset.id : undefined;
    const i = visible.findIndex((item) => idOf(item) === focused);
    if (i < 0) return;
    const next =
      e.key === 'ArrowDown'
        ? Math.min(i + 1, visible.length - 1)
        : e.key === 'ArrowUp'
          ? Math.max(i - 1, 0)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? visible.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = idOf(visible[next]);
    option(id)?.focus();
    if (selectOnArrow && !takesTurns()) onSelect(id);
  };
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

  return (
    <div className="wb-frame">
      <div className="wb" data-view={view}>
        <aside className="wb-side" aria-label={label}>
          <div className="wb-sticky">
            <label className="wb-search">
              <Search size={15} aria-hidden="true" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                aria-label={searchLabel}
              />
              <kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
            </label>
            {offered.length > 0 && (
              <div className="wb-filters" role="group" aria-label={`Filter ${label.toLowerCase()}`}>
                <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                  All <span>{all.length}</span>
                </button>
                {offered.map((f) => (
                  <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                    {f.label} <span>{f.count}</span>
                  </button>
                ))}
              </div>
            )}
            {above}
            {visible.length > 0 && (
              <div
                ref={listRef}
                className={'wb-list' + (visible.length > 200 ? ' long' : '')}
                role="listbox"
                tabIndex={-1}
                aria-label={label}
                onKeyDown={move}
              >
                {shown.map((g, n) => (
                  <div key={g.id} role="group" aria-labelledby={`${uid}-${n}`}>
                    <div className="wb-group" id={`${uid}-${n}`}>
                      <span>{g.title}</span>
                      {g.end ?? <span aria-hidden="true">{g.items.length}</span>}
                    </div>
                    {g.items.map((item) => {
                      const id = idOf(item);
                      return (
                        <button
                          key={id}
                          type="button"
                          role="option"
                          data-id={id}
                          className="wb-row"
                          aria-selected={id === selected}
                          tabIndex={id === tabStop ? 0 : -1}
                          onClick={() => choose(id)}
                        >
                          {row(item)}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
            {!visible.length &&
              (all.length ? (
                <div className="wb-empty" role="status">
                  <H level={level}>Nothing matches</H>
                  <p>Try a different search or filter.</p>
                  <button
                    className="wb-button"
                    onClick={() => {
                      setQuery('');
                      setFilter('all');
                      searchRef.current?.focus();
                    }}
                  >
                    Clear search and filter
                  </button>
                </div>
              ) : (
                empty
              ))}
          </div>
        </aside>
        <section className="wb-detail" aria-label={detailLabel} ref={detailRef} tabIndex={-1}>
          <button
            ref={backRef}
            className="wb-button wb-back"
            onClick={() => {
              setView('list');
              requestAnimationFrame(() => {
                const el = option(tabStop);
                el?.scrollIntoView({ block: 'center', behavior: 'instant' });
                el?.focus({ preventScroll: true });
              });
            }}
          >
            <ChevronLeft size={16} aria-hidden="true" /> {back}
          </button>
          {children}
        </section>
      </div>
    </div>
  );
}
