'use client';

import { useLastPage } from '@/lib/useLastPage';
import { Plus, X } from 'lucide-react';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CustomerName } from '@/components/affiliate/CustomerName';
import { CUSTOMER_LABEL_MAX } from '@/lib/affiliateCustomerLabelRule';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import type { Dictionary } from '@/i18n/dictionaries';
import { formatMinorAmount, parseMinorUnits } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';
import { AffiliateTabs } from '../AffiliateTabs';
import { RefundDialog, type RefundablePayment } from './RefundDialog';
import { refundableMinor } from '@/lib/affiliateRefundRule';
import { AffiliateExportLink } from '@/components/affiliate/AffiliateExportLink';
import { AffiliateListToolbar, SortHeader, useAffiliateListQuery } from '@/components/affiliate/AffiliateListControls';
import { AffiliatePager } from '@/components/affiliate/AffiliatePager';
import { PAYMENT_LIST, hasListFilter, listQueryParams } from '@/lib/affiliateListQueryRule';
import { listPriceMinor, type PriceList } from '@/lib/affiliatePriceListRule';
import { defaultPaymentRef } from '@/lib/affiliatePaymentBaseRule';
import Link from 'next/link';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// Customer payments (docs/affiliate-module.md, #3116): record one by hand, see
// the commission the plan gave it. The writer decides everything; the amount is
// typed the way a person writes it ("19,99") and sent as minor units.
// The amount is the COMMISSION BASE (#3553): either the month's transaction
// count, priced by the programme's price list (#3844), or the base amount
// itself — the writer decides; this screen only shows what it will get. A
// reference left empty becomes `<customer number>-YYYY-MM` (#3844).
// A customer's partner-facing label (#3352) is edited from its row.
// Partner, search and date filters and the column sort (#3539) live in the URL
// and are applied on the server.

interface Row {
  id: string;
  receivedAt: string;
  servicePeriod: string | null;
  amountMinor: number;
  transactionCount: number | null;
  freeTransactionCount: number | null;
  unitPriceMinor: number | null;
  listAmountMinor: number | null;
  currency: string;
  externalPaymentRef: string;
  invoiceRef: string | null;
  customerId: string;
  customerRef: string;
  customerLabel: string | null;
  customerOwnLabel?: string | null;
  customerReverseCharge: boolean;
  partner: { id: string; code: string; displayName: string };
  commission: ({ kind: 'TIER' | 'PERCENT' | 'IMPORTED' } & NonNullable<RefundablePayment['commission']>) | null;
  refunds: RefundablePayment['refunds'];
}
interface Partner {
  id: string;
  code: string;
  displayName: string;
  status: string;
}

/** A whole number of transactions (≥ 1), or null. Digits only: "1.000" is not a count. */
function parseCount(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d{1,10}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && Number.isSafeInteger(n) ? n : null;
}

// The admin's own calendar day (the server allows up to +14 h ahead of UTC).
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function AffiliatePaymentsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} />}>
      <AffiliatePayments />
    </Suspense>
  );
}

function AffiliatePayments() {
  const t = useT();
  const L = t.affiliatePayments;
  const locale = useLocale();
  const toast = useToast();
  const [data, setData] = useState<{ rows: Row[]; total: number; page: number; perPage: number; canWrite: boolean; priceList: PriceList | null } | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const A = t.affiliateList;
  const { query, set } = useAffiliateListQuery(PAYMENT_LIST);
  const page = query.page;
  const qs = listQueryParams(PAYMENT_LIST, query).toString();
  useLastPage(data?.rows, data?.total ?? 0, data?.perPage ?? 1, page, (last) => set({ page: last }));
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [labelFor, setLabelFor] = useState<{ customerId: string; draft: string; reverseCharge: boolean } | null>(null);
  const [form, setForm] = useState({ partnerId: '', customerExternalRef: '', amount: '', transactionCount: '', receivedOn: today(), serviceMonth: '', externalPaymentRef: '' });
  const [refunding, setRefunding] = useState<Row | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [chosenMode, setMode] = useState<'count' | 'amount'>('count');
  // The payment about to be written (#4011): checked, summarised, confirmed —
  // a recorded payment cannot be taken back from this screen.
  const [pending, setPending] = useState<{ base: { amountMinor: number } | { transactionCount: number } } | null>(null);
  // What the last save wrote, until dismissed: a toast is gone before it is read.
  const [result, setResult] = useState<{ paymentId: string; customer: string; amount: string; ref: string; commissions: number; drift: number } | null>(null);
  // Counting needs a price list; without one only the amount can be entered.
  const mode = chosenMode === 'count' && data?.priceList ? 'count' : 'amount';

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const [p, q] = await Promise.all([sendRequest(`/api/admin/affiliate/payments?${qs}`), sendRequest('/api/admin/affiliate/partners')]);
    if (!isLatest()) return;
    if (p.status === 403 || q.status === 403) {
      setForbidden(true);
      return;
    }
    if (!p.ok || !q.ok) {
      setFailed(true);
      return;
    }
    setData(await p.json());
    setPartners((await q.json()).partners);
  }, [qs, beginRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const money = (minor: number, currency = 'EUR') => formatMinorAmount(minor, currency, locale);

  async function saveLabel() {
    if (!labelFor) return;
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/customers/${encodeURIComponent(labelFor.customerId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerLabel: labelFor.draft, reverseCharge: labelFor.reverseCharge }),
      });
      if (!res.ok) {
        toast(L.labelFailed, 'error');
        return;
      }
      toast(L.labelSaved);
      setLabelFor(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  // Step 1: check the form and open the summary; nothing is sent yet.
  function review() {
    let base: { amountMinor: number } | { transactionCount: number };
    if (mode === 'amount') {
      const amountMinor = parseMinorUnits(form.amount);
      if (amountMinor === null || Number.isNaN(amountMinor)) {
        toast(L.errors.invalid_input, 'error');
        return;
      }
      base = { amountMinor };
    } else {
      const transactionCount = parseCount(form.transactionCount);
      if (transactionCount === null) {
        toast(L.baseErrors.transaction_count, 'error');
        return;
      }
      base = { transactionCount };
    }
    setPending({ base });
  }

  // Step 2: the confirmed payment is written.
  async function save() {
    if (!pending) return;
    const { base } = pending;
    setBusy(true);
    try {
      const res = await sendRequest('/api/admin/affiliate/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partnerId: form.partnerId || null,
          customerExternalRef: form.customerExternalRef,
          ...base,
          receivedOn: form.receivedOn,
          serviceMonth: form.serviceMonth || null,
          externalPaymentRef: form.externalPaymentRef,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        const moved = (body.created ?? 0) + (body.updated ?? 0);
        setPending(null);
        setResult({
          paymentId: String(body.paymentId ?? ''),
          customer: form.customerExternalRef.trim(),
          amount: summaryAmount(base),
          ref: String(body.externalPaymentRef ?? form.externalPaymentRef.trim()),
          commissions: moved,
          drift: Number(body.drift ?? 0),
        });
        setForm({ ...form, customerExternalRef: '', amount: '', transactionCount: '', serviceMonth: '', externalPaymentRef: '' });
        // The new payment is the newest: back to the first page of the default order.
        // (A changed URL reloads by itself; an unchanged one is reloaded here.)
        if (page > 1 || query.sort !== PAYMENT_LIST.defaultSort || query.dir !== PAYMENT_LIST.defaultDir) set({ page: 1, sort: PAYMENT_LIST.defaultSort, dir: PAYMENT_LIST.defaultDir });
        else await load();
      } else {
        const code = body.code as keyof typeof L.errors | undefined;
        // A commission-base refusal names its issue (#3553); say which one.
        const issue = Array.isArray(body.issues) ? (body.issues as string[]).find((i): i is keyof typeof L.baseErrors => i in L.baseErrors) : undefined;
        setPending(null);
        toast(issue ? L.baseErrors[issue] : code && code in L.errors ? L.errors[code] : adminFailure(res, body, t, { fallback: L.failed }), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  // The amount the summary and the result name: the typed amount, or the count
  // with the list price it makes (the server prices it the same way).
  function summaryAmount(base: { amountMinor: number } | { transactionCount: number }): string {
    if ('amountMinor' in base) return money(base.amountMinor);
    const priced = data?.priceList ? listPriceMinor(data.priceList, base.transactionCount) : null;
    const count = interpolate(L.confirmTransactions, { n: new Intl.NumberFormat(locale).format(base.transactionCount) });
    return priced && priced.ok ? `${count} → ${money(priced.amountMinor)}` : count;
  }

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => { setFailed(false); void load(); }} />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;
  // What the server will receive, before saving: "1.000" is a thousand euro.
  const parsedAmount = parseMinorUnits(form.amount);
  const amountPreview = parsedAmount === null || Number.isNaN(parsedAmount) ? undefined : interpolate(L.amountPreview, { amount: money(parsedAmount) });
  // What the price list makes of the count, live (#3844). The reverse-charge price
  // is shown beside it when it differs: the writer applies the customer's own flag.
  const parsedCount = parseCount(form.transactionCount);
  const list = data?.priceList ?? null;
  const priced = list && parsedCount !== null ? listPriceMinor(list, parsedCount) : null;
  const pricedRc = list && parsedCount !== null ? listPriceMinor(list, parsedCount, { reverseCharge: true }) : null;
  const countPreview = !priced || !priced.ok
    ? undefined
    : priced.amountMinor === 0
      ? L.countFree
      : interpolate(L.countPreview, { count: new Intl.NumberFormat(locale).format(parsedCount!), amount: money(priced.amountMinor) }) +
        (pricedRc?.ok && pricedRc.amountMinor !== priced.amountMinor ? ' · ' + interpolate(L.countPreviewReverseCharge, { amount: money(pricedRc.amountMinor) }) : '');
  // The default reference names the month billed when one is chosen (#4864), as the server does.
  const refMonthSource = /^\d{4}-\d{2}$/.test(form.serviceMonth) ? `${form.serviceMonth}-01` : form.receivedOn;
  const refPlaceholder = form.customerExternalRef.trim() && /^\d{4}-\d{2}/.test(refMonthSource) ? defaultPaymentRef(form.customerExternalRef, refMonthSource) : undefined;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.affiliateAdmin.title}</h1>
      <AffiliateTabs />
      {data && !data.canWrite && <p className="text-sm text-gray-600 dark:text-gray-400">{L.readOnly}</p>}

      {/* The filters and the entry form's switch share one row (#4272); the form,
          used a few times a month, no longer stands between the screen and its list. */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <AffiliateListToolbar spec={PAYMENT_LIST} query={query} set={set} partners={partners} searchLabel={A.searchPayments} dateLabel={A.dateReceived} resultCount={data?.total ?? null} />
        </div>
        {data?.canWrite && (
          <Button type="button" onClick={() => setFormOpen((o) => !o)} aria-expanded={formOpen} aria-controls="affiliate-payment-form" data-testid="affiliate-payment-open">
            {formOpen ? <X className="mr-1.5 h-4 w-4" aria-hidden /> : <Plus className="mr-1.5 h-4 w-4" aria-hidden />}
            {formOpen ? L.closeForm : L.add}
          </Button>
        )}
      </div>

      {data?.canWrite && formOpen && (
        <Card id="affiliate-payment-form">
          <CardHeader>
            <CardTitle className="flex items-center gap-1">{L.add} <HelpTip helpKey="affiliatePayments" moreHref={affiliateGuideHref('payments')} /></CardTitle>
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.addHint}</p>
          </CardHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              label={L.partner}
              value={form.partnerId}
              onChange={(e) => setForm({ ...form, partnerId: e.target.value })}
              options={[
                { value: '', label: L.partnerKnown },
                ...partners.filter((p) => p.status !== 'SUSPENDED').map((p) => ({ value: p.id, label: `${p.displayName} (${p.code})` })),
              ]}
              data-testid="affiliate-payment-partner"
            />
            <Input label={L.customerRef} hint={L.customerRefHint} value={form.customerExternalRef} onChange={(e) => setForm({ ...form, customerExternalRef: e.target.value })} data-testid="affiliate-payment-customer" />
            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={L.baseMode}>
                <span className="text-sm text-gray-600 dark:text-gray-400">{L.baseMode}</span>
                {(['count', 'amount'] as const).map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={mode === m ? 'primary' : 'secondary'}
                    aria-pressed={mode === m}
                    disabled={m === 'count' && !data?.priceList}
                    onClick={() => setMode(m)}
                    data-testid={`affiliate-payment-mode-${m}`}
                  >
                    {m === 'count' ? L.modeCount : L.modeAmount}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {mode === 'count' ? (
                  <>
                    <Input label={L.transactionCount} inputMode="numeric" value={form.transactionCount} onChange={(e) => setForm({ ...form, transactionCount: e.target.value })} data-testid="affiliate-payment-count" />
                    <p className="self-end pb-2 text-sm font-medium text-gray-900 tabular-nums sm:col-span-2 dark:text-gray-100" aria-live="polite" data-testid="affiliate-payment-count-preview">
                      {countPreview}
                    </p>
                  </>
                ) : (
                  <Input label={L.amount} hint={amountPreview} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} data-testid="affiliate-payment-amount" />
                )}
              </div>
              <p className="text-xs text-gray-500" data-testid="affiliate-payment-base-hint">{L.baseHint}</p>
              {data && !data.priceList && (
                <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="affiliate-payment-no-price-list">
                  {L.noPriceList}{' '}
                  <Link href="/admin/affiliates/settings?tab=tracking" className="underline">{L.noPriceListLink}</Link>
                </p>
              )}
            </div>
            <Input label={L.receivedOn} type="date" max={today()} value={form.receivedOn} onChange={(e) => setForm({ ...form, receivedOn: e.target.value })} data-testid="affiliate-payment-date" />
            <Input label={L.serviceMonth} hint={L.serviceMonthHint} type="month" max={today().slice(0, 7)} value={form.serviceMonth} onChange={(e) => setForm({ ...form, serviceMonth: e.target.value })} data-testid="affiliate-payment-service-month" />
            <Input label={L.paymentRef} hint={L.paymentRefHint} placeholder={refPlaceholder} value={form.externalPaymentRef} onChange={(e) => setForm({ ...form, externalPaymentRef: e.target.value })} data-testid="affiliate-payment-ref" />
          </div>
          <div className="mt-3">
            <Button type="button" disabled={busy} onClick={review} data-testid="affiliate-payment-save">
              {L.save}
            </Button>
          </div>
        </Card>
      )}

      {pending && (
        <ConfirmDialog
          open
          title={L.confirmTitle}
          message={
            <div className="space-y-3">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1" data-testid="affiliate-payment-confirm-summary">
                <dt className="text-gray-500">{L.partner}</dt>
                <dd className="text-gray-900 dark:text-gray-100" data-testid="affiliate-payment-confirm-partner">
                  {(() => {
                    const p = partners.find((x) => x.id === form.partnerId);
                    return p ? `${p.displayName} (${p.code})` : L.confirmPartnerKnown;
                  })()}
                </dd>
                <dt className="text-gray-500">{L.customerRef}</dt>
                <dd className="break-words font-mono text-gray-900 dark:text-gray-100">{form.customerExternalRef.trim() || '–'}</dd>
                <dt className="text-gray-500">{L.confirmAmount}</dt>
                <dd className="font-medium tabular-nums text-gray-900 dark:text-gray-100" data-testid="affiliate-payment-confirm-amount">{summaryAmount(pending.base)}</dd>
                <dt className="text-gray-500">{L.receivedOn}</dt>
                <dd className="text-gray-900 dark:text-gray-100">{/^\d{4}-\d{2}-\d{2}$/.test(form.receivedOn) ? formatDate(`${form.receivedOn}T00:00:00Z`, locale, { timeZone: 'UTC' }) : form.receivedOn}</dd>
                {form.serviceMonth && (
                  <>
                    <dt className="text-gray-500">{L.serviceMonth}</dt>
                    <dd className="font-mono text-gray-900 dark:text-gray-100" data-testid="affiliate-payment-confirm-service-month">{form.serviceMonth}</dd>
                  </>
                )}
                <dt className="text-gray-500">{L.paymentRef}</dt>
                <dd className="break-words font-mono text-gray-900 dark:text-gray-100">{form.externalPaymentRef.trim() || refPlaceholder || '–'}</dd>
              </dl>
              <p className="text-xs">{L.confirmNote}</p>
            </div>
          }
          confirmLabel={L.save}
          cancelLabel={L.confirmCancel}
          loading={busy}
          onConfirm={() => void save()}
          onCancel={() => setPending(null)}
        />
      )}

      {result && (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
          data-testid="affiliate-payment-result"
        >
          <div className="space-y-0.5">
            <p className="font-medium">{interpolate(L.resultSaved, { customer: result.customer, amount: result.amount })}</p>
            <p>
              {result.commissions > 0 ? interpolate(L.resultCommissions, { n: String(result.commissions) }) : L.resultNoCommission}
              {result.ref && <> · {interpolate(L.resultRef, { ref: result.ref })}</>}
            </p>
            {result.drift > 0 && <p className="font-medium text-red-700">{interpolate(L.drift, { n: String(result.drift) })}</p>}
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={() => setResult(null)} data-testid="affiliate-payment-result-close">
            {L.resultClose}
          </Button>
        </div>
      )}

      {/* Exporting needs `audit.export`, which only the tier that may also write holds. */}
      {data?.canWrite && data.rows.length > 0 && (
        <div className="flex justify-end">
          <AffiliateExportLink dataset="affiliate-payments" qs={qs} />
        </div>
      )}

      {!data ? (
        <SkeletonRows rows={5} />
      ) : data.rows.length === 0 ? (
        <EmptyState testId="affiliate-payments" title={hasListFilter(query) ? A.noMatch : L.empty} />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="affiliate-payment-table">
              <thead className="text-left text-gray-500">
                <tr>
                  <SortHeader label={L.colDate} sortKey="date" query={query} set={set} />
                  <th className="px-4 py-2">{L.colCustomer}</th>
                  <th className="px-4 py-2">{L.colPartner}</th>
                  <SortHeader label={L.colAmount} sortKey="amount" query={query} set={set} numeric />
                  <th className="px-4 py-2">{L.colRef}</th>
                  <th className="px-4 py-2">{L.colCommission}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr
                    key={r.id}
                    className={`border-t border-gray-100 dark:border-gray-800 ${r.id === result?.paymentId ? 'bg-green-50' : ''}`}
                    data-testid="affiliate-payment-row"
                    data-new={r.id === result?.paymentId ? 'true' : undefined}
                  >
                    <td className="px-4 py-2 whitespace-nowrap">
                      {formatDate(r.receivedAt, locale, { timeZone: 'UTC' })}
                      {r.servicePeriod && (
                        <div className="text-xs text-gray-500" title={L.serviceMonth} data-testid="affiliate-payment-service-month-cell">
                          {interpolate(L.serviceMonthShort, { month: r.servicePeriod })}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-start gap-2">
                        <CustomerName label={r.customerLabel} reference={r.customerRef} />
                        {r.customerReverseCharge && (
                          <Badge data-testid="affiliate-customer-reverse-charge-badge">{L.reverseChargeBadge}</Badge>
                        )}
                        {data.canWrite && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setLabelFor({ customerId: r.customerId, draft: r.customerOwnLabel ?? '', reverseCharge: r.customerReverseCharge })}
                            data-testid="affiliate-customer-label-edit"
                          >
                            {L.labelEdit}
                          </Button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2">{r.partner.displayName}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {money(r.amountMinor, r.currency)}
                      {r.transactionCount !== null && (
                        <div className="text-xs text-gray-500" data-testid="affiliate-payment-breakdown">
                          {r.unitPriceMinor !== null
                            ? interpolate(L.breakdownLine, { count: new Intl.NumberFormat(locale).format(r.transactionCount), price: money(r.unitPriceMinor, r.currency) })
                            : r.listAmountMinor !== null && r.listAmountMinor !== r.amountMinor
                              ? // A paid invoice with the month's list price beside it (#3846).
                                interpolate(L.listPriceLine, { count: new Intl.NumberFormat(locale).format(r.transactionCount), amount: money(r.listAmountMinor, r.currency) })
                              : interpolate(L.listPricedLine, { count: new Intl.NumberFormat(locale).format(r.transactionCount) })}
                          {/* A partial month (#4738): the count above includes the free transactions. */}
                          {r.freeTransactionCount ? ` · ${interpolate(L.freeTransactionsLine, { count: new Intl.NumberFormat(locale).format(r.freeTransactionCount) })}` : null}
                        </div>
                      )}
                      {r.refunds.map((f, i) => (
                        <div key={i} className="text-xs text-gray-500" data-testid="affiliate-payment-refund" title={f.reason ?? undefined}>
                          {interpolate(f.effect === 'KEPT' ? L.refundLineKept : L.refundLine, { amount: money(f.amountMinor, r.currency), date: formatDate(f.refundedAt, locale, { timeZone: 'UTC' }) })}
                        </div>
                      ))}
                      {data.canWrite && refundableMinor(r.amountMinor, r.refunds) > 0 && (
                        <div>
                          <Button type="button" size="sm" variant="ghost" onClick={() => setRefunding(r)} aria-label={`${L.refundOpen}: ${r.externalPaymentRef}`} data-testid="affiliate-refund-open">
                            {L.refundOpen}
                          </Button>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <span className="font-mono">{r.externalPaymentRef}</span>
                      {r.invoiceRef && (
                        <div className="text-xs text-gray-500" data-testid="affiliate-payment-of-invoice">{interpolate(t.affiliateList.laterPaymentOf, { invoice: r.invoiceRef })}</div>
                      )}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {r.commission ? (
                        <>
                          {money(r.commission.amountMinor, r.currency)} <Badge>{L[`kind${r.commission.kind}`]}</Badge>
                          <RefundNote row={r} money={(minor) => money(minor, r.currency)} L={L} />
                        </>
                      ) : (
                        <span className="text-gray-500">{L.noCommission}</span>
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
      {refunding && (
        <RefundDialog
          payment={refunding}
          today={today()}
          onClose={() => setRefunding(null)}
          onSaved={() => {
            setRefunding(null);
            void load();
          }}
        />
      )}
      <ConfirmDialog
        open={labelFor !== null}
        title={L.labelTitle}
        message={
          <div className="space-y-3">
            <Input
              label={L.labelField}
              hint={L.labelHint}
              maxLength={CUSTOMER_LABEL_MAX}
              value={labelFor?.draft ?? ''}
              onChange={(e) => setLabelFor((cur) => (cur ? { ...cur, draft: e.target.value } : cur))}
              data-testid="affiliate-customer-label-input"
            />
            <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={labelFor?.reverseCharge ?? false}
                onChange={(e) => setLabelFor((cur) => (cur ? { ...cur, reverseCharge: e.target.checked } : cur))}
                data-testid="affiliate-customer-reverse-charge"
              />
              <span>
                {L.reverseChargeField}
                <span className="block text-xs text-gray-500">{L.reverseChargeHint}</span>
              </span>
            </label>
          </div>
        }
        confirmLabel={L.labelSave}
        cancelLabel={L.labelCancel}
        loading={busy}
        onConfirm={() => void saveLabel()}
        onCancel={() => setLabelFor(null)}
      />
    </div>
  );
}

/** Under a commission: what refunds did to it (#3475). Nothing when none did. */
function RefundNote({ row, money, L }: { row: Row; money: (minor: number) => string; L: Dictionary['affiliatePayments'] }) {
  const owed = row.refunds.filter((f) => f.effect === 'CLAWBACK').reduce((sum, f) => sum + f.commissionMinor, 0);
  const c = row.commission;
  const cancelled = c?.status === 'REJECTED' && row.refunds.some((f) => f.effect === 'REDUCED');
  const text = cancelled
    ? L.commissionCancelled
    : c && c.grossAmountMinor !== null && c.grossAmountMinor !== c.amountMinor
      ? interpolate(L.commissionBefore, { amount: money(c.grossAmountMinor) })
      : null;
  if (!text && owed === 0) return null;
  return (
    <div className="text-xs text-gray-500" data-testid="affiliate-commission-refund-note">
      {text}
      {text && owed > 0 && ' · '}
      {owed > 0 && interpolate(L.commissionOwed, { amount: money(owed) })}
    </div>
  );
}
