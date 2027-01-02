'use client';

import { PeriodSelect } from '@/components/ui/PeriodSelect';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { SavedViews } from '@/components/SavedViews';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { useListState } from '@/lib/useListState';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { NoMatches } from '@/components/ui/NoMatches';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Receipt } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { useRangePick, withRows } from '@/lib/rangePick';
import { useT, useLocale } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { EMPLOYMENT_ATTRIBUTIONS } from '@/lib/placementKind';
import { formatMinorAmount } from '@/lib/money';
import { INVOICE_STATES, effectiveAttribution, nextInvoiceStates, type InvoiceState, type ManualInvoiceState } from '@/lib/placementRule';
import type { PlacementRow } from '@/lib/placementQuery';
import { useMay } from '@/lib/adminTierClient';
import { useSave } from '@/lib/useSave';
import { useAskText, useConfirm } from '@/components/ui/ConfirmProvider';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { sendRequest } from '@/lib/sendRequest';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';

const STATE_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'info'> = {
  NOT_INVOICEABLE: 'default',
  INVOICEABLE: 'warning',
  INVOICED: 'success',
  WAIVED: 'info',
};

const FILTER_KEYS = ['from', 'to', 'companyId', 'invoiceState', 'attribution'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

// /admin/placements (#1765) — the placement ledger. Rows are stamped by the
// pipeline itself (src/lib/placementLedger.ts); this screen only filters,
// exports and moves the invoice state. The server decides whether a move is
// allowed (`canChangeInvoiceState()`); the buttons only offer the same list.
export default function PlacementsPage() {
  const t = useT();
  const askText = useAskText();
  const mayCorrect = useMay('relation.write');
  const mayBill = useMay('org.settings.write');
  const toast = useToast();
  const confirm = useConfirm();
  const sendSave = useSave();
  const locale = useLocale();
  const p = t.placements;

  // In the address (docs/lists.md).
  const { values: filters, set: setFilters } = useListState({ from: '', to: '', companyId: '', invoiceState: '', attribution: '', includeReversed: '', sort: '' });
  const includeReversed = filters.includeReversed === '1';
  const [rows, setRows] = useState<PlacementRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // `all=1`: this is a <select> of every company, not a paged list (#2437).
  const companyOptions = useOptions<{ id: string; name: string }>('/api/companies?all=1&view=names', 'companies');
  const companies = companyOptions.items;

  const query = (() => {
    const sp = new URLSearchParams();
    for (const key of FILTER_KEYS) if (filters[key]) sp.set(key, filters[key]);
    if (includeReversed) sp.set('includeReversed', '1');
    return sp.toString();
  })();

  const { rows: ordered, sort } = useTableSort(rows, {
    placedAt: (r) => r.placedAt, mentee: (r) => r.mentee.fullName, company: (r) => r.company?.name, requisition: (r) => r.requisition?.title,
    mentor: (r) => r.mentor?.fullName, source: (r) => r.source?.name, state: (r) => p.invoiceStates[r.invoiceState as InvoiceState] ?? r.invoiceState,
  }, [filters.sort, (next) => setFilters({ sort: next })]);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/admin/placements?${query}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((d) => {
        if (cancelled) return;
        setRows(d.placements ?? []);
        setHasMore(!!d.hasMore);
        setFailed(false);
      })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query]);

  useEffect(() => load(), [load]);

  async function changeState(row: PlacementRow, to: ManualInvoiceState) {
    let invoiceRef: string | null = null;
    if (to === 'INVOICED') {
      invoiceRef = await askText({ label: p.refPrompt, confirmLabel: p.actions[to] });
      if (!invoiceRef) return;
    }
    setBusyId(row.id);
    setMessage(null);
    try {
      const res = await sendRequest(`/api/admin/placements/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceState: to, invoiceRef }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const code = body?.code as keyof typeof p.errors | undefined;
        setMessage((code && p.errors[code]) || p.errors.generic);
      }
      load();
    } finally {
      setBusyId(null);
    }
  }

  // Only what is still to bill can be ticked, and only what is on screen counts.
  const billable = mayBill ? ordered.filter((r) => nextInvoiceStates(r.invoiceState, !!r.reversedAt).includes('INVOICED')) : [];
  const [ticked, setTicked] = useState<string[]>([]);
  const pick = useRangePick(billable.map((r) => r.id), (ids, on) => setTicked((prev) => withRows(prev, ids, on)));
  const chosen = billable.filter((r) => ticked.includes(r.id)).map((r) => r.id);

  async function changeChosen(to: 'INVOICED' | 'WAIVED') {
    let invoiceRef: string | null = null;
    if (to === 'INVOICED') {
      invoiceRef = await askText({ label: p.refPrompt, confirmLabel: p.bulk.invoice.replace('{n}', String(chosen.length)) });
      if (!invoiceRef) return;
    } else if (!(await confirm({ message: p.bulk.waiveConfirm.replace('{n}', String(chosen.length)), confirmLabel: p.actions.WAIVED }))) {
      return;
    }
    setBusyId('bulk');
    try {
      const res = await sendSave('/api/admin/placements/bulk-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: chosen, invoiceState: to, invoiceRef }),
      });
      if (!res.ok) return;
      const { changed, skipped } = await res.json();
      toast(`${p.bulk.done.replace('{n}', String(changed))}${skipped ? ` ${p.bulk.skipped.replace('{n}', String(skipped))}` : ''}`);
      setTicked([]);
      load();
    } finally {
      setBusyId(null);
    }
  }

  // Written on the pair, which is where the answer lives; its ledger row follows.
  async function stateAttribution(row: PlacementRow, employmentAttribution: string) {
    setBusyId(row.id);
    try {
      await sendSave(`/api/mentorship/${row.relationId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employmentAttribution }),
      });
      load();
    } finally {
      setBusyId(null);
    }
  }

  const set = (key: FilterKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilters({ [key]: e.target.value });

  const inputClass = 'rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{p.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600 dark:text-gray-300">{p.subtitle}</p>
        </div>
        <ExportCsvLink dataset="placements" qs={query} />
      </div>

      <OptionsError of={[companyOptions]} />
      <div className="flex flex-wrap items-end gap-3" data-testid="placements-filters">
        <PhoneFilters label={t.common.filters} active={FILTER_KEYS.filter((key) => filters[key]).length + (includeReversed ? 1 : 0)}>
        <PeriodSelect from={filters.from} to={filters.to} onChange={setFilters} clearable className={inputClass} />
        <label className="flex flex-col gap-1 text-xs font-medium">
          {p.filters.from}
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={set('from')} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          {p.filters.to}
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={set('to')} className={inputClass} />
        </label>
        <div className="flex max-w-full flex-col gap-1 text-xs font-medium sm:max-w-xs">
          <span aria-hidden="true">{p.filters.company}</span>
          <SearchSelect
            label={p.filters.company}
            hideLabel
            small
            testId="placements-filter-company"
            value={filters.companyId}
            onChange={(companyId) => setFilters({ companyId })}
            options={[{ value: '', label: p.filters.allCompanies }, ...companies.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium">
          {p.filters.invoiceState}
          <select value={filters.invoiceState} onChange={set('invoiceState')} className={inputClass} data-testid="placements-filter-state">
            <option value="">{p.filters.allStates}</option>
            {INVOICE_STATES.map((s) => <option key={s} value={s}>{p.invoiceStates[s]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          {p.filters.attribution}
          <select value={filters.attribution} onChange={set('attribution')} className={inputClass} data-testid="placements-filter-attribution">
            <option value="">{p.filters.allAttributions}</option>
            <option value="UNSTATED">{p.filters.unstated}</option>
            {EMPLOYMENT_ATTRIBUTIONS.map((a) => <option key={a} value={a}>{p.attributions[a]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={includeReversed} onChange={(e) => setFilters({ includeReversed: e.target.checked ? '1' : '' })} data-testid="placements-include-reversed" />
          {p.filters.includeReversed}
        </label>
        </PhoneFilters>
      </div>
      <SavedViews
        storageKey="placements-views"
        surface="placements"
        current={{ ...Object.fromEntries(FILTER_KEYS.map((key) => [key, filters[key]])), includeReversed: includeReversed ? '1' : '' }}
        onApply={(f) => setFilters({ ...Object.fromEntries(FILTER_KEYS.map((key) => [key, f[key] || ''])), includeReversed: f.includeReversed === '1' ? '1' : '' })}
      />

      {message && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{message}</p>}

      {loading ? (
        <SkeletonRows />
      ) : failed ? (
        <LoadErrorCard onRetry={load} />
      ) : rows.length === 0 ? (
        FILTER_KEYS.some((key) => filters[key]) ? (
          <NoMatches onClear={() => setFilters({ from: '', to: '', companyId: '', invoiceState: '', attribution: '' })} />
        ) : (
          <EmptyState testId="placements-empty" title={p.empty} icon={Receipt} />
        )
      ) : (
        <>
        {billable.length > 1 && (
          <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="placements-bulk">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={chosen.length === billable.length}
                onChange={(e) => setTicked(e.target.checked ? billable.map((r) => r.id) : [])}
                data-testid="placements-select-all"
              />
              {p.bulk.selectAll.replace('{n}', String(billable.length))}
            </label>
            {chosen.length > 0 && (
              <>
                <Button size="sm" disabled={busyId !== null} onClick={() => void changeChosen('INVOICED')} data-testid="placements-bulk-invoice">{p.bulk.invoice.replace('{n}', String(chosen.length))}</Button>
                <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => void changeChosen('WAIVED')} data-testid="placements-bulk-waive">{p.bulk.waive.replace('{n}', String(chosen.length))}</Button>
              </>
            )}
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-700">
          <table role="table" className="stack-table sticky-actions min-w-full text-sm" data-testid="placements-table">
            <thead role="rowgroup" className="text-left text-xs text-gray-500 dark:text-gray-400">
              <tr role="row">
                <SortTh sort={sort} by="placedAt" role="columnheader" scope="col" className="px-3 py-2">{p.columns.placedAt}</SortTh>
                <SortTh sort={sort} by="mentee" role="columnheader" scope="col" className="px-3 py-2">{p.columns.mentee}</SortTh>
                <SortTh sort={sort} by="company" role="columnheader" scope="col" className="px-3 py-2">{p.columns.company}</SortTh>
                <SortTh sort={sort} by="requisition" role="columnheader" scope="col" className="px-3 py-2">{p.columns.requisition}</SortTh>
                <SortTh sort={sort} by="mentor" role="columnheader" scope="col" className="px-3 py-2">{p.columns.mentor}</SortTh>
                <SortTh sort={sort} by="source" role="columnheader" scope="col" className="px-3 py-2">{p.columns.source}</SortTh>
                <th role="columnheader" scope="col" className="px-3 py-2">{p.columns.attribution}</th>
                <th role="columnheader" scope="col" className="px-3 py-2">{p.columns.fee}</th>
                <SortTh sort={sort} by="state" role="columnheader" scope="col" className="px-3 py-2">{p.columns.invoiceState}</SortTh>
                <th role="columnheader" scope="col" className="px-3 py-2">{p.columns.actions}</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-gray-100 dark:divide-gray-800">
              {ordered.map((row) => (
                <tr role="row" key={row.id} data-testid={`placement-row-${row.relationId}`}>
                  <td role="cell" className="whitespace-nowrap px-3 py-2">
                    {billable.length > 1 && billable.includes(row) ? (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={p.bulk.select.replace('{name}', row.mentee.fullName ?? '')}
                          checked={ticked.includes(row.id)}
                          onChange={pick(row.id)}
                          data-testid="placement-select"
                        />
                        {formatDate(row.placedAt, locale)}
                      </label>
                    ) : formatDate(row.placedAt, locale)}
                  </td>
                  <td role="cell" data-label={p.columns.mentee} className="px-3 py-2">
                    <Link href={`/admin/candidates/${row.mentee.id}`} className="text-blue-600 hover:underline dark:text-blue-400">
                      {row.mentee.fullName ?? '—'}
                    </Link>
                  </td>
                  <td role="cell" data-label={p.columns.company} data-empty={!row.company?.name || undefined} className="px-3 py-2">{row.company ? <Link href={`/admin/companies/${row.company.id}`} className="text-blue-600 hover:underline dark:text-blue-400">{row.company.name}</Link> : '—'}</td>
                  <td role="cell" data-label={p.columns.requisition} data-empty={!row.requisition?.title || undefined} className="px-3 py-2">{row.requisition ? <Link href={`/admin/requisitions/${row.requisition.id}`} className="text-blue-600 hover:underline dark:text-blue-400">{row.requisition.title}</Link> : '—'}</td>
                  <td role="cell" data-label={p.columns.mentor} data-empty={!row.mentor?.fullName || undefined} className="px-3 py-2">{row.mentor?.fullName ? <PersonHoverCard personId={row.mentor.id} name={row.mentor.fullName} role="MENTOR" /> : '—'}</td>
                  <td role="cell" data-label={p.columns.source} data-empty={!row.source?.name || undefined} className="px-3 py-2">{row.source?.name ?? '—'}</td>
                  <td role="cell" data-label={p.columns.attribution} className="px-3 py-2">
                    {p.attributions[effectiveAttribution(row.attribution)]}
                    {/* Assumed, not said: asked here. */}
                    {!row.attributionStated && (mayCorrect ? (
                      <select
                        value=""
                        disabled={busyId === row.id}
                        onChange={(e) => void stateAttribution(row, e.target.value)}
                        aria-label={`${t.employmentAttribution.label}: ${row.mentee.fullName ?? ''}`}
                        className={`${inputClass} mt-1 block md:w-[7.75rem] md:!px-1.5 md:!text-xs`}
                        data-testid="placement-state-attribution"
                      >
                        <option value="">{t.employmentAttribution.notStated}</option>
                        {EMPLOYMENT_ATTRIBUTIONS.map((a) => <option key={a} value={a}>{p.attributions[a]}</option>)}
                      </select>
                    ) : (
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{t.employmentAttribution.notStated}</span>
                    ))}
                  </td>
                  <td role="cell" data-label={p.columns.fee} className="whitespace-nowrap px-3 py-2">{row.feeMinor != null && row.feeCurrency ? formatMinorAmount(row.feeMinor, row.feeCurrency, locale) : '—'}</td>
                  <td role="cell" data-label={p.columns.invoiceState} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant={STATE_VARIANT[row.invoiceState] ?? 'default'} data-testid="placement-invoice-state">
                        {p.invoiceStates[row.invoiceState as InvoiceState] ?? row.invoiceState}
                      </Badge>
                      {row.reversedAt && <Badge variant="danger" data-testid="placement-reversed">{p.reversed}</Badge>}
                    </div>
                    {(row.invoiceRef || row.invoicedAt) && (
                      <div className="mt-1 text-xs text-gray-500 dark:text-gray-400" data-testid="placement-invoiced">{[row.invoiceRef, row.invoicedAt && formatDate(row.invoicedAt, locale)].filter(Boolean).join(' · ')}</div>
                    )}
                  </td>
                  <td role="cell" data-label={p.columns.actions} data-empty={!mayBill || nextInvoiceStates(row.invoiceState, !!row.reversedAt).length === 0 || undefined} className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {(mayBill ? nextInvoiceStates(row.invoiceState, !!row.reversedAt) : []).map((to) => (
                        <button
                          key={to}
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => changeState(row, to)}
                          className="rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-800"
                          data-testid={`placement-action-${to}`}
                        >
                          {p.actions[to]}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      {!loading && !failed && <ListCapNote hasMore={hasMore} limit={rows.length} />}
    </div>
  );
}
