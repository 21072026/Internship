'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { useT } from '@/i18n/client';
import { loadJson } from '@/lib/loadJson';
import { RECENT_SHOWN, readRecent, recordOfPath, refKey, rememberPath } from '@/lib/recentRecords';

// `href` comes from the server: only it knows which page this caller may open.
interface UserHit { id: string; fullName: string; email: string; role: string; company?: string | null; href: string }
interface CompanyHit { id: string; name: string; href: string; /** Who matched there, when the company's own name did not. */ contact?: string | null }
interface RecordHit extends CompanyHit { kind: 'requisition' | 'cohort' | 'project' | 'campaign' }
/** A record this browser opened before, named by the server as it is now. */
interface RecentHit { ref: string; name: string; role?: string; kind?: 'company' | RecordHit['kind']; detail?: string | null; href: string }
interface Found { users?: UserHit[]; companies?: CompanyHit[]; records?: RecordHit[] }

interface Option {
  /** Stable key — also the DOM id (aria-activedescendant) and the testid suffix. */
  key: string;
  href: string;
}

/**
 * `surface="sales"`: the sales shell — the rep's leads and accounts, opened on
 * /sales. `mobile`: the full-width box under the phone's top bar
 * (ResponsiveShell mounts it only while it is open), focused as it appears and
 * with DOM ids of its own, because the desktop box stays in the document.
 */
export function GlobalSearch({ surface, mobile = false }: { surface?: 'sales'; mobile?: boolean }) {
  const idPrefix = mobile ? 'mobile-search' : 'global-search';
  const LISTBOX_ID = `${idPrefix}-listbox`;
  const optionDomId = useCallback((key: string) => `${idPrefix}-option-${key}`, [idPrefix]);
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<UserHit[]>([]);
  const [companies, setCompanies] = useState<CompanyHit[]>([]);
  const [records, setRecords] = useState<RecordHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // True once a query has actually come back, so the "no results" row only
  // appears after the debounce settles — not while the user is still typing.
  const [searched, setSearched] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const enterPending = useRef(false);
  const pathname = usePathname();
  const [recent, setRecent] = useState<RecentHit[]>([]);
  const empty = q.trim().length === 0;

  // The desktop box is in the document on every page of the shell, so it keeps the list.
  useEffect(() => { if (!mobile && pathname) rememberPath(pathname); }, [mobile, pathname]);

  // Read as the box is entered, not with the page: most pages never ask.
  const loadRecent = useCallback(async () => {
    const here = recordOfPath(pathname ?? '');
    const refs = readRecent().map(refKey).filter((key) => !here || key !== refKey(here));
    if (refs.length === 0) { setRecent([]); return; }
    const got = await loadJson<{ recent?: RecentHit[] }>(`/api/search/recent?refs=${encodeURIComponent(refs.join(','))}${surface === 'sales' ? '&surface=sales' : ''}`);
    setRecent(got.state === 'ok' ? (got.data.recent ?? []).slice(0, RECENT_SHOWN) : []);
  }, [pathname, surface]);

  const go = useCallback((href: string) => {
    setOpen(false);
    setQ('');
    setActiveIndex(-1);
    router.push(href);
  }, [router]);

  useEffect(() => {
    enterPending.current = false;
    if (q.trim().length < 2) {
      setUsers([]); setCompanies([]); setRecords([]); setSearched(false); setFailed(false); setLoading(false); setActiveIndex(-1);
      return;
    }
    setLoading(true);
    let current = true;
    const id = setTimeout(async () => {
      const got = await loadJson<Found>(`/api/search?q=${encodeURIComponent(q)}${surface === 'sales' ? '&surface=sales' : ''}`);
      // An older query's answer must not land under a newer one.
      if (!current) return;
      setFailed(got.state === 'failed');
      setUsers(got.state === 'ok' ? got.data.users ?? [] : []);
      setCompanies(got.state === 'ok' ? got.data.companies ?? [] : []);
      setRecords(got.state === 'ok' ? got.data.records ?? [] : []);
      setOpen(true);
      setLoading(false);
      setSearched(true);
      setActiveIndex(-1);
      const first = got.state === 'ok' ? got.data.users?.[0] ?? got.data.companies?.[0] ?? got.data.records?.[0] : undefined;
      if (enterPending.current && first) go(first.href);
      enterPending.current = false;
    }, 250);
    return () => { current = false; clearTimeout(id); };
  }, [q, surface, go]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // One flat list drives both the rendering and the keyboard cursor, so the
  // active index can never drift out of step with what is on screen.
  const options = useMemo<Option[]>(() => empty ? recent.map((r) => ({ key: `recent-${r.ref.replace(':', '-')}`, href: r.href })) : [
    ...users.map((u) => ({ key: `user-${u.id}`, href: u.href })),
    ...companies.map((c) => ({ key: `company-${c.id}`, href: c.href })),
    ...records.map((r) => ({ key: `${r.kind}-${r.id}`, href: r.href })),
  ], [empty, recent, users, companies, records]);

  const panelOpen = open && (empty ? options.length > 0 : q.trim().length >= 2 && (options.length > 0 || searched || loading));

  // Keep the highlighted option visible inside the max-h-96 scroll area.
  useEffect(() => {
    const key = activeIndex >= 0 ? options[activeIndex]?.key : undefined;
    if (!key || !listRef.current) return;
    document.getElementById(optionDomId(key))?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, options, optionDomId]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      // Close without navigating; focus stays on (or returns to) the input.
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
      inputRef.current?.focus();
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'Enter') {
      if (empty) {
        // Nothing typed: Enter opens only what the arrow keys picked.
        const picked = panelOpen ? options[activeIndex] : undefined;
        if (picked) { e.preventDefault(); go(picked.href); }
        return;
      }
      if (q.trim().length < 2) return;
      e.preventDefault();
      // Nothing highlighted: Enter opens the best match, the first row. Pressed
      // before the answer is in, it opens that row as soon as it arrives.
      if (loading) enterPending.current = true;
      else if (panelOpen) {
        const target = options[Math.max(activeIndex, 0)];
        if (target) go(target.href);
      }
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    if (options.length === 0) return;
    e.preventDefault();
    if (!open) setOpen(true);
    setActiveIndex((i) => {
      if (e.key === 'Home') return 0;
      if (e.key === 'End') return options.length - 1;
      if (e.key === 'ArrowDown') return i >= options.length - 1 ? 0 : i + 1;
      return i <= 0 ? options.length - 1 : i - 1;
    });
  };

  const activeKey = activeIndex >= 0 ? options[activeIndex]?.key : undefined;

  const optionClass = (index: number) =>
    // `bg-white` / `bg-gray-50` / `text-gray-*` carry no `dark:` variants on
    // purpose: globals.css's flat `html.dark .bg-white` (specificity 0,2,1)
    // outranks Tailwind's `.dark .dark\:bg-*` (0,2,0), so a variant here would
    // be dead code. The flat rules already render the panel #111827 with
    // #f3f4f6 / #9ca3af text and a #1f2937 active row — all AA on that ground.
    `block w-full text-left px-4 py-2.5 text-sm hover:bg-gray-50 ${
      index === activeIndex ? 'bg-gray-50 ring-2 ring-inset ring-blue-500' : ''
    }`;

  return (
    <div className={mobile ? 'relative w-full' : 'relative w-72'} ref={ref}>
      <div className={`flex items-center gap-2 px-3 ${mobile ? 'min-h-11' : ''} py-1.5 rounded-lg border border-gray-200 bg-white focus-within:ring-2 focus-within:ring-blue-500`}>
        <Search className="h-4 w-4 text-gray-500" aria-hidden="true" />
        <input
          ref={inputRef}
          data-testid={`${idPrefix}-input`}
          role="combobox"
          aria-expanded={panelOpen}
          aria-controls={panelOpen && options.length > 0 ? LISTBOX_ID : undefined}
          aria-activedescendant={activeKey ? optionDomId(activeKey) : undefined}
          aria-autocomplete="list"
          aria-label={t.search.placeholder}
          autoComplete="off"
          autoFocus={mobile}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => {
            if (empty) void loadRecent();
            if (empty || q.trim().length >= 2) setOpen(true);
          }}
          // Focused already (after Escape, or a page opened from here): a click asks again.
          onClick={() => { if (empty && !open) { void loadRecent(); setOpen(true); } }}
          onKeyDown={onKeyDown}
          placeholder={t.search.placeholder}
          className={`min-w-0 flex-1 text-ellipsis outline-none focus-visible:outline-none bg-transparent ${mobile ? 'text-base' : 'text-sm'}`}
        />
      </div>
      {panelOpen && (
        <div
          ref={listRef}
          data-testid={`${idPrefix}-panel`}
          className={`absolute right-0 mt-2 ${mobile ? 'w-full' : 'w-72'} max-h-96 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg z-50`}
        >
          {empty && <p className="px-4 pt-3 pb-1 text-xs font-medium text-gray-500" id={`${idPrefix}-recent-title`}>{t.search.recent}</p>}
          {options.length > 0 ? (
            <div
              id={LISTBOX_ID}
              role="listbox"
              aria-label={empty ? t.search.recent : t.search.placeholder}
              data-testid={`${idPrefix}-listbox`}
            >
              {empty && recent.map((r, i) => (
                <div
                  key={r.ref}
                  id={optionDomId(options[i].key)}
                  data-testid={`${idPrefix}-option-${options[i].key}`}
                  role="option"
                  aria-selected={activeIndex === i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(r.href)}
                  className={optionClass(i)}
                >
                  <span className="font-medium text-gray-900">{r.name}</span>
                  {(r.kind || surface !== 'sales') && (
                    <span className="text-xs text-gray-500 ml-2">
                      {r.kind === 'company' ? t.search.company : r.kind ? t.search.kinds[r.kind] : t.search.roles[r.role as keyof typeof t.search.roles] ?? r.role}
                    </span>
                  )}
                  {r.detail && <span className="block text-xs text-gray-500 truncate">{r.detail}</span>}
                </div>
              ))}
              {users.map((u, i) => (
                <div
                  key={u.id}
                  id={optionDomId(`user-${u.id}`)}
                  data-testid={`${idPrefix}-option-user-${u.id}`}
                  role="option"
                  aria-selected={activeIndex === i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(u.href)}
                  className={optionClass(i)}
                >
                  <span className="font-medium text-gray-900">{u.fullName}</span>
                  {surface !== 'sales' && <span className="text-xs text-gray-500 ml-2">{t.search.roles[u.role as keyof typeof t.search.roles] ?? u.role}</span>}
                  {(u.company || u.email) && <span className="block text-xs text-gray-500 truncate">{u.company || u.email}</span>}
                </div>
              ))}
              {companies.map((c, ci) => (
                <div
                  key={c.id}
                  id={optionDomId(`company-${c.id}`)}
                  data-testid={`${idPrefix}-option-company-${c.id}`}
                  role="option"
                  aria-selected={activeIndex === users.length + ci}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(c.href)}
                  className={optionClass(users.length + ci)}
                >
                  <span className="font-medium text-gray-900">{c.name}</span>
                  <span className="text-xs text-gray-500 ml-2">{t.search.company}</span>
                  {c.contact && <span className="block text-xs text-gray-500 truncate">{c.contact}</span>}
                </div>
              ))}
              {records.map((r, ri) => (
                <div
                  key={r.id}
                  id={optionDomId(`${r.kind}-${r.id}`)}
                  data-testid={`${idPrefix}-option-${r.kind}-${r.id}`}
                  role="option"
                  aria-selected={activeIndex === users.length + companies.length + ri}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => go(r.href)}
                  className={optionClass(users.length + companies.length + ri)}
                >
                  <span className="font-medium text-gray-900">{r.name}</span>
                  <span className="text-xs text-gray-500 ml-2">{t.search.kinds[r.kind]}</span>
                </div>
              ))}
            </div>
          ) : (
            <p data-testid={`${idPrefix}-empty`} className="px-4 py-3 text-sm text-gray-500">
              {loading ? t.search.searching : failed ? t.common.error : t.search.noResults}
            </p>
          )}
        </div>
      )}
      {/* Status for assistive tech: the result count, announced once the
          debounced request has settled. */}
      <p role="status" aria-live="polite" className="sr-only" data-testid={`${idPrefix}-status`}>
        {searched && !loading && q.trim().length >= 2
          ? (options.length === 0 ? (failed ? t.common.error : t.search.noResults) : t.search.resultCount.replace('{count}', String(options.length)))
          : ''}
      </p>
    </div>
  );
}
