'use client';

import { useLastPage } from '@/lib/useLastPage';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';
import { AffiliateTabs } from '../AffiliateTabs';
import { PayoutDeduction } from '@/components/affiliate/PayoutDeduction';
import { payoutDeduction } from '@/lib/affiliateRefundRule';
import { CustomerName } from '@/components/affiliate/CustomerName';
import { AffiliateExportLink } from '@/components/affiliate/AffiliateExportLink';
import { AffiliateListToolbar, SortHeader, useAffiliateListQuery } from '@/components/affiliate/AffiliateListControls';
import { AffiliatePager } from '@/components/affiliate/AffiliatePager';
import { COMMISSION_LIST, hasListFilter, listQueryParams } from '@/lib/affiliateListQueryRule';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';

// Commissions (docs/affiliate-module.md, #3116): by status, oldest due first;
// approve / reject / back to pending in bulk; and the drift list — frozen rows
// the current plan would calculate differently, shown, never changed.
// Partner, type and due-date filters and the column sort (#3539) live in the URL
// and are applied on the server; the totals per status follow the filters.

const STATUSES = COMMISSION_LIST.statuses;
type Status = (typeof STATUSES)[number];
type Transition = 'APPROVE' | 'REJECT' | 'UNAPPROVE';

interface Row {
  id: string;
  kind: 'TIER' | 'PERCENT' | 'IMPORTED';
  amountMinor: number;
  grossAmountMinor: number | null;
  currency: string;
  status: Status;
  dueAt: string;
  planVersion: number;
  partner: { code: string; displayName: string };
  customerRef: string;
  customerLabel: string | null;
  payment: { amountMinor: number; externalPaymentRef: string; invoiceRef: string | null; refundedMinor: number; servicePeriod: string };
  calculationNote?: string | null;
}
interface Data {
  rows: Row[];
  total: number;
  page: number;
  perPage: number;
  totals: Record<Status, { count: number; amountMinor: number }>;
  canWrite: boolean;
}
interface Drift {
  commissionId: string | null;
  paymentId: string;
  partnerId: string;
  status: Status | null;
  planVersion: number | null;
  expected: { kind: 'TIER' | 'PERCENT'; amountMinor: number } | null;
}

// The admin's own calendar day: a payout is never dated in the future.
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// `?status=` opens a filter directly (the overview's shortcuts, #3173).
export default function AffiliateCommissionsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} />}>
      <AffiliateCommissions />
    </Suspense>
  );
}

function AffiliateCommissions() {
  const t = useT();
  const L = t.affiliateCommissions;
  const P = t.affiliatePayouts;
  const locale = useLocale();
  const toast = useToast();
  const A = t.affiliateList;
  const { query, set } = useAffiliateListQuery(COMMISSION_LIST);
  // The screen always shows one status: PENDING unless the URL names another.
  const status: Status = STATUSES.find((s) => s === query.status) ?? 'PENDING';
  const page = query.page;
  const qs = listQueryParams(COMMISSION_LIST, { ...query, status }).toString();
  const partnerOptions = useOptions<{ id: string; code: string; displayName: string; payoutIban?: string | null; openDebtMinor?: number }>('/api/admin/affiliate/partners', 'partners');
  const partners = partnerOptions.items;
  const [data, setData] = useState<Data | null>(null);
  useLastPage(data?.rows, data?.total ?? 0, data?.perPage ?? 1, page, (last) => set({ page: last }));
  const [drift, setDrift] = useState<Drift[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Transition | null>(null);
  const [checkingDrift, setCheckingDrift] = useState(false);
  // "Pay" from the approved list (#4017): the same payout the Partner payouts
  // tab records — one partner's selected approved commissions, paid together.
  const [paying, setPaying] = useState<{ paidOn: string; reference: string } | null>(null);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const c = await sendRequest(`/api/admin/affiliate/commissions?${qs}`);
    if (!isLatest()) return;
    if (c.status === 403) {
      setForbidden(true);
      return;
    }
    if (!c.ok) {
      setFailed(true);
      return;
    }
    const body = await c.json();
    if (!isLatest()) return;
    setData(body);
    // A changed filter, sort or page is a different list: nothing stays selected.
    setSelected(new Set());
  }, [qs, beginRequest]);

  // The drift list re-evaluates the whole programme, so it runs when asked for,
  // not on every load (a migrated programme holds thousands of partners).
  async function checkDrift() {
    setCheckingDrift(true);
    try {
      const d = await sendRequest('/api/admin/affiliate/commissions/drift');
      if (d.ok) setDrift((await d.json()).drift);
      else toast(adminFailure(d, await d.json().catch(() => ({})), t, { fallback: L.failed }), 'error');
    } finally {
      setCheckingDrift(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);
  const money = (minor: number) => formatMinorAmount(minor, 'EUR', locale);

  async function act(transition: Transition) {
    setBusy(true);
    try {
      const res = await sendRequest('/api/admin/affiliate/commissions/transition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected], transition }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(interpolate(L.moved, { n: String(body.moved) }));
        if (body.skipped?.length > 0) toast(interpolate(L.skipped, { n: String(body.skipped.length) }), 'error');
        if (body.failedPartners > 0) toast(interpolate(L.failedPartners, { n: String(body.failedPartners) }), 'error');
        await load();
      } else toast(adminFailure(res, body, t, { fallback: L.failed }), 'error');
    } finally {
      setBusy(false);
      setConfirming(null);
      setDrift(null); // a move can change what drifts; checked again on request
    }
  }

  async function pay() {
    if (!paying || !payPartner) return;
    setBusy(true);
    try {
      const res = await sendRequest('/api/admin/affiliate/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: payPartner.id, commissionIds: [...selected], paidOn: paying.paidOn, reference: paying.reference.trim() || null, deductedMinor: payoutDeduction(selectedMinor, openDebt, null) ?? 0 }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(interpolate(P.saved, { amount: money(body.amountMinor), n: String(body.count) }));
        setPaying(null);
        // The partners again too: the payout has settled some of the open debt.
        partnerOptions.reload();
        await load();
      } else toast(body.code === 'payout_mismatch' ? P.mismatch : body.code === 'payout_before_accrual' ? P.beforeAccrual : P.failed, 'error');
    } finally {
      setBusy(false);
      setDrift(null);
    }
  }

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => { setFailed(false); void load(); }} />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const actions: Transition[] = status === 'PENDING' ? ['APPROVE', 'REJECT'] : status === 'APPROVED' ? ['UNAPPROVE'] : [];
  const actionLabel: Record<Transition, string> = { APPROVE: L.approve, REJECT: L.reject, UNAPPROVE: L.unapprove };
  // What the confirmation names: how many rows and how much, summed from the selected rows.
  const selectedMinor = data ? data.rows.filter((r) => selected.has(r.id)).reduce((n, r) => n + r.amountMinor, 0) : 0;
  // A payout is one partner's (the writer refuses a mix): the partner of the selection, or null.
  const selectedCodes = data ? [...new Set(data.rows.filter((r) => selected.has(r.id)).map((r) => r.partner.code))] : [];
  const payPartner = selectedCodes.length === 1 ? partners.find((p) => p.code === selectedCodes[0]) ?? null : null;
  // What that partner owes for refunded commissions (#3475): the payout deducts it.
  const openDebt = payPartner?.openDebtMinor ?? 0;
  const canPay = status === 'APPROVED' && selected.size > 0 && payPartner !== null;

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
        {t.affiliateAdmin.title}
        <HelpTip helpKey="affiliateCommissions" moreHref={affiliateGuideHref('commissions')} />
      </h1>
      <AffiliateTabs />
      {data && !data.canWrite && <p className="text-sm text-gray-600 dark:text-gray-400">{L.readOnly}</p>}

      <div className="flex flex-wrap gap-2" role="group">
        {STATUSES.map((s) => (
          <Button
            key={s}
            type="button"
            size="sm"
            variant={s === status ? 'primary' : 'outline'}
            aria-pressed={s === status}
            onClick={() => set({ status: s })}
            data-testid={`affiliate-commissions-${s}`}
          >
            {L[`status${s}`]}
            {/* The amount, then what it counts in brackets (#4009) — no bare number beside an amount. */}
            {data && (
              <span className="ml-2" data-testid={`affiliate-commissions-${s}-total`}>
                {`${money(data.totals[s].amountMinor)} (${data.totals[s].count === 1 ? L.countOne : interpolate(L.count, { n: new Intl.NumberFormat(locale).format(data.totals[s].count) })})`}
              </span>
            )}
          </Button>
        ))}
      </div>

      <OptionsError of={[partnerOptions]} />
      <AffiliateListToolbar
        spec={COMMISSION_LIST}
        query={query}
        set={set}
        partners={partners}
        dateLabel={A.dateDue}
        kindOptions={COMMISSION_LIST.kinds.map((k) => ({ value: k, label: L[`kind${k}`] }))}
        resultCount={data?.total ?? null}
      />
      {/* Exporting needs `audit.export`, which only the tier that may also write holds. */}
      {data?.canWrite && data.rows.length > 0 && (
        <div className="flex justify-end">
          <AffiliateExportLink dataset="affiliate-commissions" qs={qs} />
        </div>
      )}

      {!data ? (
        <SkeletonRows rows={5} />
      ) : data.rows.length === 0 ? (
        <EmptyState testId="affiliate-commissions" title={hasListFilter({ ...query, status: null }) ? A.noMatch : L.empty} />
      ) : (
        <Card padding="none">
          {data.canWrite && actions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-2 dark:border-gray-800">
              {status === 'APPROVED' && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !canPay}
                  onClick={() => setPaying({ paidOn: today(), reference: '' })}
                  data-testid="affiliate-commission-PAY"
                >
                  {L.pay}
                </Button>
              )}
              {actions.map((a) => (
                <Button
                  key={a}
                  type="button"
                  size="sm"
                  variant={a === 'REJECT' ? 'danger' : status === 'APPROVED' ? 'outline' : 'primary'}
                  disabled={busy || selected.size === 0}
                  onClick={() => setConfirming(a)}
                  data-testid={`affiliate-commission-${a}`}
                >
                  {actionLabel[a]}
                </Button>
              ))}
              {status === 'APPROVED' && selectedCodes.length > 1 && (
                <span className="text-xs text-gray-600 dark:text-gray-400" data-testid="affiliate-commission-pay-one-partner">
                  {L.payOnePartner}
                </span>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="affiliate-commission-table">
              <thead className="text-left text-gray-500">
                <tr>
                  {data.canWrite && actions.length > 0 && (
                    <th className="px-4 py-2">
                      <input
                        type="checkbox"
                        aria-label={L.selectAll}
                        checked={selected.size === data.rows.length}
                        onChange={(e) => setSelected(e.target.checked ? new Set(data.rows.map((r) => r.id)) : new Set())}
                      />
                    </th>
                  )}
                  <SortHeader label={L.colDue} sortKey="due" query={query} set={set} firstDir="asc" />
                  <SortHeader label={L.colPartner} sortKey="partner" query={query} set={set} firstDir="asc" />
                  <th className="px-4 py-2">{L.colCustomer}</th>
                  <th className="px-4 py-2 text-right">{L.colPayment}</th>
                  <SortHeader label={L.colCommission} sortKey="amount" query={query} set={set} numeric />
                  <th className="px-4 py-2">{L.colPlan}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-t border-gray-100 dark:border-gray-800" data-testid="affiliate-commission-row" data-commission-id={r.id}>
                    {data.canWrite && actions.length > 0 && (
                      <td className="px-4 py-2">
                        <input type="checkbox" aria-label={`${L.select}: ${r.payment.externalPaymentRef}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                      </td>
                    )}
                    <td className="px-4 py-2 whitespace-nowrap">{formatDate(r.dueAt, locale, { timeZone: 'UTC' })}</td>
                    <td className="px-4 py-2">{r.partner.displayName}</td>
                    <td className="px-4 py-2">
                      <CustomerName label={r.customerLabel} reference={r.customerRef} />
                      {/* The month the commission counts for (#4864). */}
                      <div className="text-xs text-gray-500" data-testid="affiliate-commission-service-month">{interpolate(L.serviceMonthShort, { month: r.payment.servicePeriod })}</div>
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {money(r.payment.amountMinor)}
                      {r.payment.invoiceRef && (
                        <div className="text-xs text-gray-500" data-testid="affiliate-commission-of-invoice">{interpolate(A.laterPaymentOf, { invoice: r.payment.invoiceRef })}</div>
                      )}
                      {r.payment.refundedMinor > 0 && (
                        <div className="text-xs text-gray-500" data-testid="affiliate-commission-refunded">{interpolate(A.refundedLine, { amount: money(r.payment.refundedMinor) })}</div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {money(r.amountMinor)} <Badge>{L[`kind${r.kind}`]}</Badge>
                      {r.grossAmountMinor !== null && r.grossAmountMinor !== r.amountMinor && (
                        <div className="text-xs text-gray-500" data-testid="affiliate-commission-before-refund">{interpolate(A.beforeRefund, { amount: money(r.grossAmountMinor) })}</div>
                      )}
                      {r.calculationNote && (
                        // The previous system's reasoning (#4740), admins only.
                        <div className="max-w-xs whitespace-normal text-xs text-gray-500" data-testid="affiliate-commission-note" title={A.calculationNoteTitle}>
                          {r.calculationNote}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2">{interpolate(L.planV, { n: String(r.planVersion) })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AffiliatePager page={page} pages={pages} labels={L} onPage={(next) => set({ page: next })} />
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1">{L.driftTitle} <HelpTip helpKey="affiliateDrift" moreHref={affiliateGuideHref('commissions')} /></CardTitle>
          <p className="text-sm text-gray-600 dark:text-gray-400">{L.driftHint}</p>
        </CardHeader>
        {!drift ? (
          <div>
            <Button type="button" size="sm" variant="outline" disabled={checkingDrift} onClick={() => void checkDrift()} data-testid="affiliate-drift-check">
              {L.driftCheck}
            </Button>
          </div>
        ) : drift.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400" data-testid="affiliate-drift-none">{L.driftNone}</p>
        ) : (
          <ul className="space-y-1 text-sm" data-testid="affiliate-drift-list">
            {drift.map((d) => (
              <li key={`${d.paymentId}-${d.commissionId ?? 'none'}`}>
                {d.status ? <Badge>{L[`status${d.status}`]}</Badge> : <Badge>{L.driftNothing}</Badge>}{' '}
                {d.planVersion !== null && interpolate(L.planV, { n: String(d.planVersion) })} →{' '}
                {interpolate(L.driftExpected, { value: d.expected ? `${money(d.expected.amountMinor)} (${L[`kind${d.expected.kind}`]})` : L.driftNothing })}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {paying && payPartner && (
        <ConfirmDialog
          open
          title={interpolate(L.payTitle, { partner: payPartner.displayName })}
          message={
            <div className="space-y-3">
              <p className="font-medium text-gray-900 dark:text-gray-100" data-testid="affiliate-pay-summary">
                {interpolate(L.paySummary, { n: String(selected.size), amount: money(selectedMinor) })}
              </p>
              <PayoutDeduction sumMinor={selectedMinor} debtMinor={openDebt} money={money} />
              {payPartner.payoutIban ? (
                <p data-testid="affiliate-pay-account">{interpolate(L.payAccount, { iban: payPartner.payoutIban })}</p>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800" data-testid="affiliate-pay-no-details">
                  {P.noDetailsMessage}
                </p>
              )}
              <Input type="date" label={P.paidOn} max={today()} value={paying.paidOn} onChange={(e) => setPaying({ ...paying, paidOn: e.target.value })} data-testid="affiliate-pay-date" />
              <Input label={P.reference} hint={P.referenceHint} value={paying.reference} onChange={(e) => setPaying({ ...paying, reference: e.target.value })} data-testid="affiliate-pay-reference" />
            </div>
          }
          confirmLabel={L.payConfirm}
          cancelLabel={L.cancel}
          loading={busy}
          confirmDisabled={!paying.paidOn}
          onConfirm={() => void pay()}
          onCancel={() => setPaying(null)}
        />
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? actionLabel[confirming] : undefined}
        message={
          confirming
            ? `${interpolate(L.confirmMove, { n: String(selected.size), amount: money(selectedMinor) })}${confirming === 'REJECT' ? ` ${L.confirmRejectFinal}` : ''}`
            : ''
        }
        confirmLabel={confirming ? actionLabel[confirming] : ''}
        cancelLabel={L.cancel}
        variant={confirming === 'REJECT' ? 'danger' : 'default'}
        loading={busy}
        onConfirm={() => confirming && void act(confirming)}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}
