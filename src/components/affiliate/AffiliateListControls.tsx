'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, CalendarDays, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { defaultListQuery, hasListFilter, listQueryParams, parseListQuery, LIST_SEARCH_MAX, type ListQuery, type ListQueryField, type ListSpec, type SortDir } from '@/lib/affiliateListQueryRule';

// The filter bar and the sortable column header of the admin's affiliate lists
// (docs/affiliate-module.md § Admin screens, #3539). The URL is the state: the
// screen reads its query with the routes' own parser and writes every change
// back to the URL, so a link (and the overview's shortcuts) open the same view.
// Filtering and sorting happen on the server; nothing here narrows a page of rows.

const FIELD_PARAM: Record<ListQueryField, string> = {
  partnerId: 'partnerId',
  q: 'q',
  from: 'from',
  to: 'to',
  range: 'to',
  status: 'status',
  kind: 'kind',
  account: 'account',
  payout: 'payout',
  sort: 'sort',
  dir: 'dir',
};

/**
 * The list's query from the URL. A value the server would refuse (a hand-edited
 * link, an end day before the start) is dropped — only that one — so the rest of
 * the view survives and the request never answers 400.
 */
export function useAffiliateListQuery(spec: ListSpec) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const query = useMemo(() => {
    const params = new URLSearchParams(search);
    for (let i = 0; i < 10; i += 1) {
      const parsed = parseListQuery(spec, params);
      if (parsed.ok) return parsed.query;
      params.delete(FIELD_PARAM[parsed.field]);
    }
    return defaultListQuery(spec);
  }, [spec, search]);

  /** Any change but the page's own goes back to page 1. */
  const set = useCallback(
    (patch: Partial<ListQuery>) => {
      const qs = listQueryParams(spec, { ...query, page: 1, ...patch }).toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [spec, query, router, pathname],
  );
  return { query, set };
}

export interface ListOption {
  value: string;
  label: string;
}

/**
 * The filters a list offers, from its spec: partner, search, date range, status,
 * kind — and, for a list that is not a table (partners), a sort select. Each
 * field writes to the URL at once; the search waits until typing pauses.
 */
export function AffiliateListToolbar({
  spec,
  query,
  set,
  partners,
  searchLabel,
  dateLabel,
  statusOptions,
  kindOptions,
  sortOptions,
  allStatusesLabel,
  resultCount,
}: {
  spec: ListSpec;
  query: ListQuery;
  set: (patch: Partial<ListQuery>) => void;
  partners?: { id: string; code: string; displayName: string }[];
  searchLabel?: string;
  /** What the date range is over (due, received, paid). */
  dateLabel?: string;
  statusOptions?: ListOption[];
  kindOptions?: ListOption[];
  sortOptions?: ListOption[];
  /** The "any status" choice; omitted when the screen always shows one status. */
  allStatusesLabel?: string;
  /** How many rows the filtered list holds (all pages); null while it loads. */
  resultCount: number | null;
}) {
  const t = useT();
  const L = t.affiliateList;
  const [term, setTerm] = useState(query.q ?? '');
  // The list is rewritten in place, focus stays here: say how many rows match (WCAG 4.1.3).
  useFilterAnnouncement(hasListFilter(query) && resultCount !== null ? resultCountMessage(t.a11y, resultCount) : null);

  // The URL moved on its own (back button, "clear"): the box follows it.
  useEffect(() => setTerm(query.q ?? ''), [query.q]);
  useEffect(() => {
    const next = term.trim() === '' ? null : term.trim();
    if (next === query.q) return;
    const timer = setTimeout(() => set({ q: next }), 300);
    return () => clearTimeout(timer);
  }, [term, query.q, set]);

  const partnerOptions = partners ? [{ value: '', label: L.allPartners }, ...partners.map((p) => ({ value: p.id, label: `${p.displayName} (${p.code})` }))] : [];
  return (
    // One compact row (#4272): the labels stay for assistive technology (sr-only),
    // every option says what it means on its own ("All partners"), and the date
    // range is one joined control — the bar used to take two or three lines.
    <div className="flex flex-wrap items-center gap-2" role="search" aria-label={L.filters} data-testid="affiliate-list-toolbar">
      {spec.search && (
        <div className="relative w-full sm:w-64">
          <label htmlFor="affiliate-filter-q" className="sr-only">{searchLabel ?? L.search}</label>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
          <input
            id="affiliate-filter-q"
            type="search"
            placeholder={searchLabel ?? L.search}
            maxLength={LIST_SEARCH_MAX}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className={`${CONTROL} w-full pl-8`}
            data-testid="affiliate-filter-q"
          />
        </div>
      )}
      {spec.partner && partners && (
        <FilterSelect id="affiliate-filter-partner" label={L.partner} value={query.partnerId ?? ''} options={partnerOptions} onChange={(v) => set({ partnerId: v || null })} className="sm:max-w-56" />
      )}
      {statusOptions && allStatusesLabel && (
        <FilterSelect id="affiliate-filter-status" label={L.status} value={query.status ?? ''} options={[{ value: '', label: allStatusesLabel }, ...statusOptions]} onChange={(v) => set({ status: v || null })} />
      )}
      {kindOptions && (
        <FilterSelect id="affiliate-filter-kind" label={L.kind} value={query.kind ?? ''} options={[{ value: '', label: L.allKinds }, ...kindOptions]} onChange={(v) => set({ kind: v || null })} />
      )}
      {spec.dateRange && (
        <div
          role="group"
          aria-label={dateLabel ?? L.from}
          className="flex h-9 w-full items-center gap-1 rounded-lg border border-gray-300 bg-white pl-2.5 pr-1 text-sm sm:w-auto dark:border-gray-700 dark:bg-gray-800"
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          {dateLabel && <span className="shrink-0 text-gray-500 dark:text-gray-400" aria-hidden>{dateLabel}</span>}
          <label htmlFor="affiliate-filter-from" className="sr-only">{dateLabel ? `${dateLabel} · ${L.from}` : L.from}</label>
          <input
            id="affiliate-filter-from"
            type="date"
            value={query.from ?? ''}
            max={query.to ?? undefined}
            onChange={(e) => set({ from: e.target.value || null })}
            className={DATE}
            data-testid="affiliate-filter-from"
          />
          <span className="text-gray-400" aria-hidden>–</span>
          <label htmlFor="affiliate-filter-to" className="sr-only">{dateLabel ? `${dateLabel} · ${L.to}` : L.to}</label>
          <input
            id="affiliate-filter-to"
            type="date"
            value={query.to ?? ''}
            min={query.from ?? undefined}
            onChange={(e) => set({ to: e.target.value || null })}
            className={DATE}
            data-testid="affiliate-filter-to"
          />
        </div>
      )}
      {sortOptions && (
        <>
          <FilterSelect id="affiliate-sort" label={L.sortBy} value={query.sort} options={sortOptions} onChange={(v) => set({ sort: v })} />
          <FilterSelect
            id="affiliate-sort-dir"
            label={L.direction}
            value={query.dir}
            options={[
              { value: 'asc', label: L.asc },
              { value: 'desc', label: L.desc },
            ]}
            onChange={(v) => set({ dir: v as SortDir })}
          />
        </>
      )}
      {hasListFilter(query) && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => set({ partnerId: null, q: null, from: null, to: null, status: null, kind: null, account: null, payout: null })}
          data-testid="affiliate-filter-clear"
        >
          <X className="mr-1 h-4 w-4" aria-hidden />
          {L.clear}
        </Button>
      )}
    </div>
  );
}

const CONTROL =
  'h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100';
// The two days sit inside the joined range control, so they carry no border of their own.
const DATE =
  'h-7 min-w-0 rounded-md border-0 bg-transparent px-1 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:text-gray-100 dark:[color-scheme:dark]';

/** A filter select whose label is for assistive technology only; its options say what they mean. */
function FilterSelect({ id, label, value, options, onChange, className = '' }: {
  id: string;
  label: string;
  value: string;
  options: ListOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`w-full sm:w-auto ${className}`}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`${CONTROL} w-full pr-8`} data-testid={id}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

/**
 * A column header that sorts the list on the server. The first click on a new
 * column uses `firstDir` (newest / largest first for dates and amounts); a click
 * on the active column flips the direction.
 */
export function SortHeader({
  label,
  sortKey,
  query,
  set,
  firstDir = 'desc',
  numeric = false,
  children,
}: {
  label: string;
  sortKey: string;
  query: ListQuery;
  set: (patch: Partial<ListQuery>) => void;
  firstDir?: SortDir;
  numeric?: boolean;
  /** Shown after the label inside the same header cell — e.g. the column's filter (#4020). */
  children?: ReactNode;
}) {
  const active = query.sort === sortKey;
  return (
    <th className={`px-4 py-2 ${numeric ? 'text-right' : ''} ${children ? 'whitespace-nowrap' : ''}`} aria-sort={active ? (query.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => set({ sort: sortKey, dir: active ? (query.dir === 'asc' ? 'desc' : 'asc') : firstDir })}
        className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-gray-100"
        data-testid={`affiliate-sort-${sortKey}`}
      >
        {label}
        {active && (query.dir === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
      </button>
      {children}
    </th>
  );
}
