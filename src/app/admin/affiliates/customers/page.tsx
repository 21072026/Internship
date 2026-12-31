'use client';

import { useLastPage } from '@/lib/useLastPage';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { CustomerName } from '@/components/affiliate/CustomerName';
import { AffiliateListToolbar, useAffiliateListQuery } from '@/components/affiliate/AffiliateListControls';
import { AffiliatePager } from '@/components/affiliate/AffiliatePager';
import { CUSTOMER_LIST, hasListFilter, listQueryParams } from '@/lib/affiliateListQueryRule';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount, parseMinorUnits } from '@/lib/money';
import { Input } from '@/components/ui/Input';
import { interpolate } from '@/lib/interpolate';
import { formatDate } from '@/lib/relativeTime';
import { AffiliateTabs } from '../AffiliateTabs';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';

// The programme's referred customers, one row each (docs/affiliate-module.md
// § Customers, #3538). Payments are recorded, and the partner-facing label edited,
// on the customer payments screen. A customer with no money on it is deleted; one
// with payments is archived — off this list, its books kept (#4013). The partner
// filter and the search live in the URL and are applied on the server, like the
// other affiliate lists (#3539).

type Window = { kind: 'none' } | { kind: 'unlimited' } | { kind: 'ends'; endsAt: string; ended: boolean };
interface Row {
  id: string;
  ref: string;
  label: string | null;
  campaign: string | null;
  country: string | null;
  partner: { id: string; code: string; displayName: string };
  firstPaymentAt: string | null;
  lastPaymentAt: string | null;
  payments: number;
  window: Window;
  earnedMinor: number;
  deletable: boolean;
  archivedAt: string | null;
  /** A directly-paid customer whose one-off commission is set by hand (#4863); null otherwise. */
  manualTier: { baseMinor: number | null; setAt: string | null; readyAt: string } | null;
}
interface Data {
  rows: Row[];
  total: number;
  page: number;
  perPage: number;
  showWindow: boolean;
  currency: string;
  /** Customers with a payment whose hand-set tier base is still missing (#4863). */
  manualTierWaiting: number;
}

export default function AffiliateCustomersPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} />}>
      <AffiliateCustomers />
    </Suspense>
  );
}

function AffiliateCustomers() {
  const t = useT();
  const L = t.affiliateCustomers;
  const locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const { query, set } = useAffiliateListQuery(CUSTOMER_LIST);
  const page = query.page;
  const qs = listQueryParams(CUSTOMER_LIST, query).toString();
  useLastPage(data?.rows, data?.total ?? 0, data?.perPage ?? 1, page, (last) => set({ page: last }));
  const partnerOptions = useOptions<{ id: string; code: string; displayName: string }>('/api/admin/affiliate/partners', 'partners');
  const partners = partnerOptions.items;
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [archived, setArchived] = useState(false);
  const [pending, setPending] = useState<{ row: Row; action: 'delete' | 'archive' | 'restore' } | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  // The hand-set tier base of a directly-paid customer (#4863): the row being edited and what is typed.
  const [tierFor, setTierFor] = useState<Row | null>(null);
  const [tierMode, setTierMode] = useState<'amount' | 'count'>('amount');
  const [tierValue, setTierValue] = useState('');

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const res = await fetch(`/api/admin/affiliate/customers?${qs}${archived ? '&archived=1' : ''}`).catch(() => null);
    if (!isLatest()) return;
    if (!res) return setFailed(true);
    if (res.status === 403) return setForbidden(true);
    // A link naming a partner that is gone (or not ours): drop that filter, keep the screen.
    if (res.status === 404 && query.partnerId) return set({ partnerId: null });
    if (!res.ok) return setFailed(true);
    const body = await res.json();
    if (!isLatest()) return;
    setData(body);
  }, [qs, archived, beginRequest, query.partnerId, set]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveTier() {
    if (!tierFor) return;
    const raw = tierValue.trim();
    const amountMinor = tierMode === 'amount' ? parseMinorUnits(raw) : null;
    const count = tierMode === 'count' && /^\d{1,9}$/.test(raw) ? Number(raw) : null;
    if (tierMode === 'amount' ? !amountMinor || Number.isNaN(amountMinor) || amountMinor < 1 : !count) {
      toast(L.manualTierInvalid, 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/customers/${tierFor.id}/manual-tier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tierMode === 'amount' ? { amountMinor } : { transactionCount: count }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(interpolate(L.manualTierSaved, { amount: formatMinorAmount(body.baseMinor, data?.currency ?? 'EUR', locale) }));
        setTierFor(null);
        await load();
      } else {
        const code = body.code as string | undefined;
        toast(code && code in L.manualTierErrors ? L.manualTierErrors[code as keyof typeof L.manualTierErrors] : adminFailure(res, body, t, { fallback: L.manualTierFailed }), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!pending) return;
    const { row, action } = pending;
    setBusy(true);
    try {
      const res =
        action === 'delete'
          ? await sendRequest(`/api/admin/affiliate/customers/${row.id}`, { method: 'DELETE' })
          : await sendRequest(`/api/admin/affiliate/customers/${row.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ archived: action === 'archive' }),
            });
      const body = await res.json().catch(() => ({}));
      if (res.ok) toast(action === 'delete' ? L.deleted : action === 'archive' ? L.archivedDone : L.restored);
      else toast(body.code === 'has_payments' ? L.hasPayments : adminFailure(res, body, t, { fallback: L.actionFailed }), 'error');
      setPending(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => { setFailed(false); void load(); }} />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  // Payment days are calendar days (UTC midnight), like the payments screen.
  const day = (iso: string | null) => (iso ? formatDate(iso, locale, { timeZone: 'UTC' }) : <span className="text-gray-500 dark:text-gray-400">{L.noPayment}</span>);

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
        {t.affiliateAdmin.title}
        <HelpTip helpKey="affiliateCustomers" moreHref={affiliateGuideHref('customers')} />
      </h1>
      <AffiliateTabs />
      <p className="text-sm text-gray-600 dark:text-gray-400">{L.intro}</p>
      <OptionsError of={[partnerOptions]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <AffiliateListToolbar
          spec={CUSTOMER_LIST}
          query={query}
          set={set}
          partners={partners}
          searchLabel={t.affiliateList.searchCustomers}
          resultCount={data?.total ?? null}
        />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="affiliate-customers-archived-toggle"
          aria-pressed={archived}
          onClick={() => {
            setArchived(!archived);
            set({ page: 1 });
            setData(null);
          }}
        >
          {archived ? L.showActive : L.showArchived}
        </Button>
      </div>

      {data && data.manualTierWaiting > 0 && !archived && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:!text-amber-200" data-testid="affiliate-manual-tier-waiting">
          {interpolate(L.manualTierWaiting, { n: String(data.manualTierWaiting) })}
        </p>
      )}

      {!data ? (
        <SkeletonRows rows={5} />
      ) : data.rows.length === 0 ? (
        <EmptyState testId="affiliate-customers" title={hasListFilter(query) ? t.affiliateList.noMatch : archived ? L.emptyArchived : L.empty} />
      ) : (
        <Card padding="none">
          {/* relative: the actions column's sr-only label is absolutely placed and would widen the page on a phone. */}
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm" data-testid="affiliate-customer-table">
              <thead className="text-left text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-4 py-2">{L.colCustomer}</th>
                  <th className="px-4 py-2">{L.colPartner}</th>
                  <th className="px-4 py-2">{L.colFirst}</th>
                  <th className="px-4 py-2">{L.colLast}</th>
                  <th className="px-4 py-2 text-right">{L.colPayments}</th>
                  {data.showWindow && <th className="px-4 py-2">{L.colWindow}</th>}
                  <th className="px-4 py-2 text-right">{L.colEarned}</th>
                  <th className="relative px-4 py-2 text-right"><span className="sr-only">{L.colActions}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-t border-gray-100 dark:border-gray-800" data-testid="affiliate-customer-row" data-customer-id={r.id}>
                    <td className="px-4 py-2">
                      <CustomerName label={r.label} reference={r.ref} />
                      {r.country && (
                        <span className="mt-0.5 inline-block rounded border border-gray-200 px-1 text-[10px] font-medium uppercase text-gray-500 dark:border-gray-700 dark:text-gray-400" title={L.countryTitle} data-testid="affiliate-customer-country">
                          {r.country}
                        </span>
                      )}
                      {r.campaign && (
                        <span className="block text-xs text-gray-500 dark:text-gray-400" data-testid="affiliate-customer-campaign">
                          {interpolate(L.campaign, { tag: r.campaign })}
                        </span>
                      )}
                      {r.manualTier && (
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs" data-testid="affiliate-customer-manual-tier" data-state={r.manualTier.baseMinor === null ? 'waiting' : 'set'}>
                          {r.manualTier.baseMinor === null ? (
                            <Badge variant="warning">{L.manualTierBadge}</Badge>
                          ) : (
                            <span className="text-gray-600 dark:text-gray-300">{interpolate(L.manualTierSet, { amount: formatMinorAmount(r.manualTier.baseMinor, data.currency, locale) })}</span>
                          )}
                          {!r.archivedAt && (
                            <button
                              type="button"
                              className="text-blue-600 underline hover:text-blue-800 dark:text-blue-400"
                              data-testid="affiliate-customer-manual-tier-open"
                              onClick={() => {
                                setTierFor(r);
                                setTierMode('amount');
                                setTierValue('');
                              }}
                            >
                              {r.manualTier.baseMinor === null ? L.manualTierEnter : L.manualTierChange}
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2">{r.partner.displayName}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{day(r.firstPaymentAt)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{day(r.lastPaymentAt)}</td>
                    <td className="px-4 py-2 text-right">{r.payments}</td>
                    {data.showWindow && (
                      <td className="px-4 py-2 whitespace-nowrap" data-testid="affiliate-customer-window" data-window={r.window.kind}>
                        {r.window.kind === 'none' ? (
                          <span className="text-gray-400" aria-label={L.windowNone}>{L.windowNone}</span>
                        ) : r.window.kind === 'unlimited' ? (
                          L.windowUnlimited
                        ) : (
                          <span className="inline-flex items-center gap-2">
                            {/* UTC, like the engine's window end and the notice mail. */}
                            {formatDate(r.window.endsAt, locale, { timeZone: 'UTC' })}
                            {r.window.ended && <Badge variant="default">{L.windowEnded}</Badge>}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-2 text-right whitespace-nowrap">{formatMinorAmount(r.earnedMinor, data.currency, locale)}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {r.archivedAt ? (
                        <Button type="button" size="sm" variant="ghost" data-testid="affiliate-customer-restore" onClick={() => setPending({ row: r, action: 'restore' })}>
                          <ArchiveRestore className="h-4 w-4 mr-1" aria-hidden />
                          {L.restore}
                        </Button>
                      ) : r.deletable ? (
                        <Button type="button" size="sm" variant="ghost" className="text-red-600" data-testid="affiliate-customer-delete" onClick={() => setPending({ row: r, action: 'delete' })}>
                          <Trash2 className="h-4 w-4 mr-1" aria-hidden />
                          {L.delete}
                        </Button>
                      ) : (
                        <Button type="button" size="sm" variant="ghost" data-testid="affiliate-customer-archive" onClick={() => setPending({ row: r, action: 'archive' })}>
                          <Archive className="h-4 w-4 mr-1" aria-hidden />
                          {L.archive}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AffiliatePager page={page} pages={pages} labels={L} onPage={(next) => set({ page: next })} />
        </Card>
      )}
      <ConfirmDialog
        open={pending !== null}
        title={pending ? (pending.action === 'delete' ? L.deleteTitle : pending.action === 'archive' ? L.archiveTitle : L.restoreTitle) : undefined}
        message={
          pending ? (
            <div className="space-y-2">
              <p className="font-medium" data-private>{pending.row.label ?? pending.row.ref}</p>
              <p>{pending.action === 'delete' ? L.deleteBody : pending.action === 'archive' ? L.archiveBody : L.restoreBody}</p>
            </div>
          ) : (
            ''
          )
        }
        confirmLabel={pending?.action === 'delete' ? L.deleteConfirm : pending?.action === 'archive' ? L.archiveConfirm : L.restoreConfirm}
        cancelLabel={t.common.cancel}
        variant={pending?.action === 'delete' ? 'danger' : 'default'}
        loading={busy}
        onConfirm={() => void apply()}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={tierFor !== null}
        title={L.manualTierTitle}
        message={
          tierFor?.manualTier ? (
            <div className="space-y-3" data-testid="affiliate-manual-tier-dialog">
              <p className="font-medium" data-private>{tierFor.label ?? tierFor.ref}</p>
              <p>{L.manualTierHint}</p>
              <div className="flex gap-2" role="group" aria-label={L.manualTierModeLabel}>
                {(['amount', 'count'] as const).map((m) => (
                  <Button key={m} type="button" size="sm" variant={tierMode === m ? 'primary' : 'secondary'} aria-pressed={tierMode === m} onClick={() => setTierMode(m)}>
                    {m === 'amount' ? L.manualTierModeAmount : L.manualTierModeCount}
                  </Button>
                ))}
              </div>
              <Input
                label={tierMode === 'amount' ? L.manualTierAmount : L.manualTierCount}
                inputMode={tierMode === 'amount' ? 'decimal' : 'numeric'}
                value={tierValue}
                onChange={(e) => setTierValue(e.target.value)}
                data-testid="affiliate-manual-tier-input"
              />
              {new Date(tierFor.manualTier.readyAt).getTime() > Date.now() && (
                <p className="text-amber-700 dark:text-amber-400" data-testid="affiliate-manual-tier-early">
                  {interpolate(L.manualTierEarly, { date: formatDate(tierFor.manualTier.readyAt, locale, { timeZone: 'UTC' }) })}
                </p>
              )}
            </div>
          ) : (
            ''
          )
        }
        confirmLabel={L.manualTierSave}
        cancelLabel={t.common.cancel}
        loading={busy}
        onConfirm={() => void saveTier()}
        onCancel={() => setTierFor(null)}
      />
    </div>
  );
}
