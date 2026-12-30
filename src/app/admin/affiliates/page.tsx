'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';
import type { AffiliateOverview } from '@/lib/affiliateOverview';
import type { Funnel } from '@/lib/affiliateFunnelRule';
import { AffiliateTabs } from './AffiliateTabs';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// The partner programme's home (docs/affiliate-module.md, #3173): what the
// programme holds now, read through GET /api/admin/affiliate/overview — the same
// totals the Commissions and Payouts tabs show — with shortcuts to the work
// waiting, and the setup steps while any of them is still open.
const COMMISSION_STATUSES = ['PENDING', 'APPROVED', 'PAID', 'REJECTED'] as const;
const PARTNER_STATUSES = ['ACTIVE', 'SUSPENDED', 'TERMINATED'] as const;
// The org total of the partner funnel (#3544), over the whole programme — the
// Funnel tab's total row for "all time".
const FUNNEL_STEPS = ['clicks', 'uniqueClicks', 'registrations', 'paying', 'active', 'passive'] as const;

// The last day that counts as overdue (UTC, like the overview's own sum); `to` is inclusive.
const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

export default function AdminAffiliatesPage() {
  const t = useT();
  const L = t.affiliateAdmin;
  const C = t.affiliateCommissions;
  const F = t.affiliateFunnel;
  const locale = useLocale();
  const [data, setData] = useState<(AffiliateOverview & { funnel: Funnel }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await sendRequest('/api/admin/affiliate/overview');
    if (res.status === 403) setForbidden(true);
    else if (!res.ok) setFailed(true);
    else setData(await res.json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{L.noAccess}</p>;
  // A count always says what it counts (#4009): "107 commissions", "5 payouts" —
  // never a bare number beside an amount, whose own dots are thousands.
  const counted = (n: number, one: string, many: string) => (n === 1 ? one : interpolate(many, { n: new Intl.NumberFormat(locale).format(n) }));
  const money = (minor: number, currency = data?.currency ?? 'EUR') => formatMinorAmount(minor, currency, locale);
  const steps = data
    ? [
        { key: 'plan', done: data.setup.plan, label: L.stepPlan, href: '/admin/affiliates/settings' },
        { key: 'contract', done: data.setup.contract, label: L.stepContract, href: '/admin/affiliates/settings?tab=contract' },
        { key: 'partner', done: data.setup.partners, label: L.stepPartner, href: '/admin/affiliates/partners' },
      ]
    : [];
  const partnerTotal = data ? PARTNER_STATUSES.reduce((n, s) => n + data.partners[s], 0) : 0;

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
        {L.title}
        <HelpTip helpKey="affiliateOverview" moreHref={affiliateGuideHref('flow')} />
      </h1>
      <AffiliateTabs />
      {failed ? (
        <LoadErrorCard onRetry={() => void load()} />
      ) : !data ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          {steps.some((s) => !s.done) && (
            <Card data-testid="affiliate-overview-setup">
              <CardHeader>
                <CardTitle>{L.setupTitle}</CardTitle>
                <p className="text-sm text-gray-600 dark:text-gray-400">{L.setupBody}</p>
              </CardHeader>
              <ol className="space-y-2">
                {steps.map((s, i) => (
                  <li key={s.key} className="flex items-center gap-2 text-sm" data-testid={`affiliate-setup-${s.key}`} data-done={s.done ? 'true' : 'false'}>
                    {s.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" aria-hidden />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                    )}
                    <span className="text-gray-900 dark:text-gray-100">{`${i + 1}. ${s.label}`}</span>
                    {s.done ? (
                      <span className="text-gray-500">{L.stepDone}</span>
                    ) : (
                      <Link href={s.href} className="text-blue-600 hover:underline dark:text-blue-400">
                        {L.stepOpen}
                      </Link>
                    )}
                  </li>
                ))}
              </ol>
            </Card>
          )}

          {(data.setup.partners || data.commissions.PENDING.count + data.commissions.APPROVED.count + data.commissions.PAID.count > 0) && (
            <>
              <div className="flex flex-wrap gap-3">
                {data.commissions.PENDING.count > 0 && (
                  <Link
                    href="/admin/affiliates/commissions?status=PENDING"
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                    data-testid="affiliate-overview-to-approve"
                  >
                    {interpolate(L.toApprove, { count: counted(data.commissions.PENDING.count, L.commissionCountOne, L.commissionCount), amount: money(data.commissions.PENDING.amountMinor) })}
                  </Link>
                )}
                {data.commissions.APPROVED.count > 0 && (
                  <Link
                    href="/admin/affiliates/payouts"
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                    data-testid="affiliate-overview-to-pay"
                  >
                    {interpolate(L.toPay, { count: counted(data.commissions.APPROVED.count, L.commissionCountOne, L.commissionCount), amount: money(data.commissions.APPROVED.amountMinor) })}
                  </Link>
                )}
              </div>

              {(data.overdue.count > 0 || data.withoutBankDetails.count > 0 || data.openDebt.amountMinor > 0) && (
                <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-800" data-testid="affiliate-overview-attention">
                  {data.overdue.count > 0 && (
                    <li>
                      <Link href={`/admin/affiliates/commissions?status=APPROVED&to=${yesterday()}`} className="underline" data-testid="affiliate-overview-overdue">
                        {interpolate(L.overdue, { count: counted(data.overdue.count, L.commissionCountOne, L.commissionCount), amount: money(data.overdue.amountMinor) })}
                      </Link>
                    </li>
                  )}
                  {data.withoutBankDetails.count > 0 && (
                    <li>
                      <Link href="/admin/affiliates/partners?payout=none" className="underline" data-testid="affiliate-overview-no-details">
                        {interpolate(L.noBankDetails, { count: counted(data.withoutBankDetails.count, L.commissionCountOne, L.commissionCount), amount: money(data.withoutBankDetails.amountMinor) })}
                      </Link>
                    </li>
                  )}
                  {data.openDebt.amountMinor > 0 && (
                    <li>
                      <Link href="/admin/affiliates/payouts#debts" className="underline" data-testid="affiliate-overview-open-debt">
                        {interpolate(L.openDebt, { amount: money(data.openDebt.amountMinor), n: String(data.openDebt.partners) })}
                      </Link>
                    </li>
                  )}
                  {data.overdueRepayments.count > 0 && (
                    <li>
                      <Link href="/admin/affiliates/payouts#debts" className="underline" data-testid="affiliate-overview-overdue-repayments">
                        {interpolate(L.overdueRepayments, { n: String(data.overdueRepayments.count), amount: money(data.overdueRepayments.amountMinor) })}
                      </Link>
                    </li>
                  )}
                </ul>
              )}

              <Card data-testid="affiliate-overview-funnel">
                <CardHeader>
                  <CardTitle>{F.overviewTitle}</CardTitle>
                  <p className="text-sm text-gray-600 dark:text-gray-400">{F.overviewHint}</p>
                </CardHeader>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {FUNNEL_STEPS.map((k) => (
                    <div key={k}>
                      <dt className="text-xs text-gray-600 dark:text-gray-400">{F.columns[k]}</dt>
                      <dd className="text-xl font-semibold tabular-nums text-gray-900 dark:text-gray-100" data-testid={`affiliate-overview-funnel-${k}`}>
                        {data.funnel[k]}
                      </dd>
                    </div>
                  ))}
                </dl>
                <Link href="/admin/affiliates/funnel?period=all" className="mt-3 inline-block text-sm text-blue-600 hover:underline dark:text-blue-400">
                  {F.openFunnel}
                </Link>
              </Card>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Card data-testid="affiliate-overview-partners">
                  <CardHeader>
                    <CardTitle>{L.partnersTitle}</CardTitle>
                  </CardHeader>
                  <p className="text-3xl font-semibold text-gray-900 dark:text-gray-100">{partnerTotal}</p>
                  <dl className="mt-2 space-y-1 text-sm">
                    {PARTNER_STATUSES.map((s) => (
                      <div key={s} className="flex justify-between gap-2">
                        <dt className="text-gray-600 dark:text-gray-400">{L[`partners${s}`]}</dt>
                        <dd className="tabular-nums text-gray-900 dark:text-gray-100" data-testid={`affiliate-overview-partners-${s}`}>{data.partners[s]}</dd>
                      </div>
                    ))}
                    <div className="flex justify-between gap-2 border-t border-gray-100 pt-1 dark:border-gray-800">
                      <dt className="text-gray-600 dark:text-gray-400">{L.customers}</dt>
                      <dd className="tabular-nums text-gray-900 dark:text-gray-100" data-testid="affiliate-overview-customers">{data.customers}</dd>
                    </div>
                  </dl>
                </Card>

                <Card data-testid="affiliate-overview-commissions">
                  <CardHeader>
                    <CardTitle>{L.commissionsTitle}</CardTitle>
                  </CardHeader>
                  <dl className="space-y-1 text-sm">
                    {COMMISSION_STATUSES.map((s) => (
                      <div key={s} className="flex justify-between gap-2">
                        <dt className="text-gray-600 dark:text-gray-400">
                          <Link href={`/admin/affiliates/commissions?status=${s}`} className="hover:underline">
                            {C[`status${s}`]}
                          </Link>
                        </dt>
                        <dd className="text-right tabular-nums text-gray-900 dark:text-gray-100" data-testid={`affiliate-overview-commissions-${s}`}>
                          <span data-testid={`affiliate-overview-commissions-${s}-amount`}>{money(data.commissions[s].amountMinor)}</span>
                          <span className="ml-2 text-xs text-gray-500 dark:text-gray-400" data-testid={`affiliate-overview-commissions-${s}-count`}>
                            {counted(data.commissions[s].count, C.countOne, C.count)}
                          </span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card>

                <Card data-testid="affiliate-overview-payouts">
                  <CardHeader>
                    <CardTitle>{L.payoutsTitle}</CardTitle>
                  </CardHeader>
                  <p className="text-sm text-gray-900 dark:text-gray-100" data-testid="affiliate-overview-payouts-total">
                    {interpolate(L.payoutsTotal, { count: counted(data.payouts.count, L.payoutCountOne, L.payoutCount), amount: money(data.payouts.amountMinor) })}
                  </p>
                  {data.latestPayout ? (
                    <p className="mt-2 text-sm text-gray-600 dark:text-gray-400" data-testid="affiliate-overview-latest-payout">
                      {interpolate(L.latestPayout, {
                        amount: money(data.latestPayout.amountMinor, data.latestPayout.currency),
                        partner: data.latestPayout.partner.displayName,
                        date: formatDate(data.latestPayout.paidAt, locale, { timeZone: 'UTC' }),
                      })}
                    </p>
                  ) : (
                    <p className="mt-2 text-sm text-gray-500">{L.noPayouts}</p>
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
