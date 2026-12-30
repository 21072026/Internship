'use client';

import { useLastPage } from '@/lib/useLastPage';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';
import { AffiliateTabs } from '../AffiliateTabs';
import { PartnerDebts } from './PartnerDebts';
import { PayoutDeduction } from '@/components/affiliate/PayoutDeduction';
import { payoutDeduction } from '@/lib/affiliateRefundRule';
import { CustomerName } from '@/components/affiliate/CustomerName';
import { AffiliateExportLink } from '@/components/affiliate/AffiliateExportLink';
import { AffiliateListToolbar, SortHeader, useAffiliateListQuery } from '@/components/affiliate/AffiliateListControls';
import { AffiliatePager } from '@/components/affiliate/AffiliatePager';
import { PAYOUT_LIST, hasListFilter, listQueryParams } from '@/lib/affiliateListQueryRule';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// Payouts (docs/affiliate-module.md, #3116): after the bank transfer, record it —
// the selected APPROVED commissions of one partner become PAID together, or
// nothing does (the writer decides, under the partner's lock).
//
// A partner without payout details can still be paid (#3351): the transfer
// happens outside the CRM and may already have gone another way, so the server
// records it — but the admin confirms that knowingly first.
//
// The history is paged, filtered (partner, paid days, reference) and sorted on
// the server; the filters live in the URL (#3539).

interface Partner {
  id: string;
  code: string;
  displayName: string;
  payoutIban: string | null;
  totals: { APPROVED: number };
}
interface Commission {
  id: string;
  amountMinor: number;
  dueAt: string;
  customerRef: string;
  customerLabel: string | null;
  payment: { externalPaymentRef: string };
}
interface Payout {
  id: string;
  partner: { displayName: string };
  amountMinor: number;
  deductedMinor: number;
  currency: string;
  paidAt: string;
  reference: string | null;
  commissions: number;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function AffiliatePayoutsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={5} />}>
      <AffiliatePayouts />
    </Suspense>
  );
}

function AffiliatePayouts() {
  const t = useT();
  const L = t.affiliatePayouts;
  const locale = useLocale();
  const toast = useToast();
  const [partners, setPartners] = useState<Partner[]>([]);
  const A = t.affiliateList;
  const { query, set } = useAffiliateListQuery(PAYOUT_LIST);
  const qs = listQueryParams(PAYOUT_LIST, query).toString();
  const [payouts, setPayouts] = useState<{ rows: Payout[]; total: number; page: number; perPage: number; canWrite: boolean } | null>(null);
  useLastPage(payouts?.rows, payouts?.total ?? 0, payouts?.perPage ?? 1, query.page, (last) => set({ page: last }));
  const [partnerId, setPartnerId] = useState('');
  const [approved, setApproved] = useState<Commission[] | null>(null);
  const [approvedAll, setApprovedAll] = useState<{ totalCount: number; totalAmountMinor: number; openDebtMinor: number } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState('');
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmNoDetails, setConfirmNoDetails] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const [p, q] = await Promise.all([sendRequest(`/api/admin/affiliate/payouts?${qs}`), sendRequest('/api/admin/affiliate/partners')]);
    if (!isLatest()) return;
    if (p.status === 403 || q.status === 403) {
      setForbidden(true);
      return;
    }
    if (!p.ok || !q.ok) {
      setFailed(true);
      return;
    }
    setPayouts(await p.json());
    setPartners((await q.json()).partners);
  }, [qs, beginRequest]);

  const loadApproved = useCallback(async (id: string) => {
    setApproved(null);
    if (!id) return;
    // Not paged: everything a payout can take (up to the writer's limit), with the
    // totals of all approved rows — the sum shown is always the rows listed.
    const res = await sendRequest(`/api/admin/affiliate/payouts/candidates?partnerId=${encodeURIComponent(id)}`);
    const body = res.ok ? await res.json() : { rows: [], totalCount: 0, totalAmountMinor: 0, openDebtMinor: 0 };
    const rows: Commission[] = body.rows;
    setApproved(rows);
    setApprovedAll({ totalCount: body.totalCount, totalAmountMinor: body.totalAmountMinor, openDebtMinor: body.openDebtMinor });
    setSelected(new Set(rows.map((r) => r.id)));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadApproved(partnerId);
  }, [partnerId, loadApproved]);

  const money = (minor: number, currency = 'EUR') => formatMinorAmount(minor, currency, locale);
  const partner = partners.find((p) => p.id === partnerId) ?? null;
  const sum = useMemo(() => (approved ?? []).filter((c) => selected.has(c.id)).reduce((s, c) => s + c.amountMinor, 0), [approved, selected]);
  // What the partner owes for refunded commissions comes off the transfer (#3475); the server applies the same rule.
  const openDebt = approvedAll?.openDebtMinor ?? 0;
  const deducted = payoutDeduction(sum, openDebt, null) ?? 0;

  async function save() {
    setConfirmNoDetails(false);
    setBusy(true);
    try {
      const res = await sendRequest('/api/admin/affiliate/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId, commissionIds: [...selected], paidOn, reference: reference || null, deductedMinor: deducted }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(interpolate(L.saved, { amount: money(body.amountMinor, body.currency), n: String(body.count) }));
        setReference('');
        await Promise.all([load(), loadApproved(partnerId)]);
      } else toast(body.code === 'payout_mismatch' ? L.mismatch : body.code === 'payout_before_accrual' ? L.beforeAccrual : adminFailure(res, body, t, { fallback: L.failed }), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => { setFailed(false); void load(); }} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.affiliateAdmin.title}</h1>
      <AffiliateTabs />
      {payouts && !payouts.canWrite && <p className="text-sm text-gray-600 dark:text-gray-400">{L.readOnly}</p>}

      {/* The history's title and the entry form's switch share one row (#4272). */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{L.history}</h2>
        {payouts?.canWrite && (
          <Button type="button" onClick={() => setFormOpen((o) => !o)} aria-expanded={formOpen} aria-controls="affiliate-payout-form" data-testid="affiliate-payout-open">
            {formOpen ? <X className="mr-1.5 h-4 w-4" aria-hidden /> : <Plus className="mr-1.5 h-4 w-4" aria-hidden />}
            {formOpen ? L.closeForm : L.record}
          </Button>
        )}
      </div>

      {payouts?.canWrite && formOpen && (
        <Card id="affiliate-payout-form">
          <CardHeader>
            <CardTitle className="flex items-center gap-1">{L.record} <HelpTip helpKey="affiliatePayouts" moreHref={affiliateGuideHref('payouts')} /></CardTitle>
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.recordHint}</p>
          </CardHeader>
          <div className="space-y-4">
            <Select
              label={L.partner}
              value={partnerId}
              onChange={(e) => setPartnerId(e.target.value)}
              options={[
                { value: '', label: L.choosePartner },
                ...partners.map((p) => ({ value: p.id, label: `${p.displayName} (${p.code}) · ${money(p.totals.APPROVED)}` })),
              ]}
              data-testid="affiliate-payout-partner"
            />
            {partner && (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {partner.payoutIban ? interpolate(L.payoutAccount, { iban: partner.payoutIban }) : L.payoutAccountNone} {L.payoutAccountHint}
              </p>
            )}
            {partnerId && approved === null && <SkeletonRows rows={2} />}
            {approved && approved.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-400">{L.noApproved}</p>}
            {approved && approved.length > 0 && (
              <>
                {approvedAll && approvedAll.totalCount > approved.length && (
                  <p className="text-sm text-amber-700 dark:text-amber-300" role="status" data-testid="affiliate-payout-truncated">
                    {interpolate(L.truncated, { shown: String(approved.length), total: String(approvedAll.totalCount), amount: money(approvedAll.totalAmountMinor) })}
                  </p>
                )}
                <ul className="space-y-1 text-sm" data-testid="affiliate-payout-commissions">
                  {approved.map((c) => (
                    <li key={c.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label={c.payment.externalPaymentRef}
                        checked={selected.has(c.id)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (next.has(c.id)) next.delete(c.id);
                          else next.add(c.id);
                          setSelected(next);
                        }}
                      />
                      <CustomerName label={c.customerLabel} reference={c.customerRef} />
                      <span className="font-mono text-gray-500">{c.payment.externalPaymentRef}</span>
                      <span>{formatDate(c.dueAt, locale, { timeZone: 'UTC' })}</span>
                      <span className="ml-auto">{money(c.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-sm font-medium" data-testid="affiliate-payout-sum">{interpolate(L.selected, { n: String(selected.size), amount: money(sum) })}</p>
                <PayoutDeduction sumMinor={sum} debtMinor={openDebt} money={money} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input type="date" label={L.paidOn} max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                  <Input label={L.reference} hint={L.referenceHint} value={reference} onChange={(e) => setReference(e.target.value)} />
                </div>
                <Button type="button" disabled={busy || selected.size === 0 || !paidOn} onClick={() => (partner?.payoutIban ? void save() : setConfirmNoDetails(true))} data-testid="affiliate-payout-save">
                  {L.save}
                </Button>
              </>
            )}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmNoDetails}
        title={L.noDetailsTitle}
        message={L.noDetailsMessage}
        confirmLabel={L.noDetailsConfirm}
        cancelLabel={L.noDetailsCancel}
        loading={busy}
        onConfirm={() => void save()}
        onCancel={() => setConfirmNoDetails(false)}
      />

      <Card padding="none">
        <div className="px-4 pt-4">
          <AffiliateListToolbar spec={PAYOUT_LIST} query={query} set={set} partners={partners} searchLabel={A.searchPayouts} dateLabel={A.datePaid} resultCount={payouts?.total ?? null} />
          {/* Exporting needs `audit.export`, which only the tier that may also write holds. */}
          {payouts?.canWrite && payouts.rows.length > 0 && (
            <div className="flex justify-end py-2">
              <AffiliateExportLink dataset="affiliate-payouts" qs={qs} />
            </div>
          )}
        </div>
        {!payouts ? (
          <div className="p-4"><SkeletonRows rows={3} /></div>
        ) : payouts.rows.length === 0 ? (
          <div className="p-4"><EmptyState testId="affiliate-payouts" title={hasListFilter(query) ? A.noMatch : L.empty} size="sm" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="affiliate-payout-table">
              <thead className="text-left text-gray-500">
                <tr>
                  <SortHeader label={L.colDate} sortKey="date" query={query} set={set} />
                  <th className="px-4 py-2">{L.colPartner}</th>
                  <SortHeader label={L.colAmount} sortKey="amount" query={query} set={set} numeric />
                  <th className="px-4 py-2 text-right">{L.colCount}</th>
                  <th className="px-4 py-2">{L.colRef}</th>
                </tr>
              </thead>
              <tbody>
                {payouts.rows.map((r) => (
                  <tr key={r.id} className="border-t border-gray-100 dark:border-gray-800" data-testid="affiliate-payout-row">
                    <td className="px-4 py-2 whitespace-nowrap">{formatDate(r.paidAt, locale, { timeZone: 'UTC' })}</td>
                    <td className="px-4 py-2">{r.partner.displayName}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {money(r.amountMinor, r.currency)}
                      {r.deductedMinor > 0 && (
                        <div className="text-xs text-gray-500" data-testid="affiliate-payout-deducted">{interpolate(L.deductedLine, { amount: money(r.deductedMinor, r.currency) })}</div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">{r.commissions}</td>
                    <td className="px-4 py-2 font-mono">{r.reference ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <AffiliatePager page={query.page} pages={Math.ceil(payouts.total / payouts.perPage)} labels={A} onPage={(next) => set({ page: next })} />
          </div>
        )}
      </Card>
      <PartnerDebts version={payouts} onChanged={() => void loadApproved(partnerId)} />
    </div>
  );
}
