import Link from 'next/link';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { getServerDictionary } from '@/i18n/server';
import { CONTRACT_PATH, requirePortalPartner } from '@/lib/affiliatePortal';
import { partnerFunnel, partnerPlanTerms, partnerRepaymentRequest, partnerSummary, partnerWindowsEndingSoon } from '@/lib/affiliatePartnerView';
import { AFFILIATE_CURRENCIES } from '@/lib/affiliateProgramSettings';
import { formatMinorAmount } from '@/lib/money';
import { interpolate } from '@/lib/interpolate';
import { formatDate } from '@/lib/relativeTime';
import { CommissionTerms } from './CommissionTerms';
import { ChannelLink } from './ChannelLink';
import { CopyLink } from './CopyLink';
import { FunnelCard } from './FunnelCard';
import { CampaignsCard, EarningsPerClickCard, TrendCard } from './PerformanceCard';
import { RepaymentRequest } from './RepaymentRequest';
import { ThresholdCard } from './ThresholdCard';
import { partnerLeadsByStage } from '@/lib/affiliateLeadSource';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliatePartnerGuideHref } from '@/lib/affiliatePartnerGuide';
import { I18nScope } from '@/i18n/scope';

// The partner portal's home (docs/affiliate-module.md, #3117): the referral link
// (the click-counting /r/<code> link with the direct one beside it, #3541),
// the totals per commission status and the partnership's state. A partner who
// has not accepted the current contract is sent to it first. The funnel and the
// progress towards the plan's percent phase (#3543) sit under the totals,
// followed by the earnings per click, the campaign tags and the 12-month trend (#3545). A
// warning names how many customers' commission ends within the programme's
// notice lead time (#3557), with a link to the list that shows the dates.
async function AffiliateHomePage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { locale, t } = await getServerDictionary();
  const L = t.affiliatePortal;
  const portal = await requirePortalPartner();
  if (!portal) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.title}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-400" data-testid="affiliate-no-partner">{L.noPartner}</p>
      </div>
    );
  }

  const [repayment, summary, plan, funnel, endingSoon, leads, stages] = await Promise.all([
    partnerRepaymentRequest(portal.partner),
    partnerSummary(portal.partner),
    partnerPlanTerms(portal.partner),
    partnerFunnel(portal.partner, (await searchParams).period),
    partnerWindowsEndingSoon(portal.partner),
    // The leads this partner brought, by stage (#3647): counts only — no name,
    // contact or account reaches the partner (affiliateLeadSource.ts).
    partnerLeadsByStage(portal.partner),
    resolvePipelineStages(portal.partner.orgId, locale),
  ]);
  const leadStages = stages
    .filter((s) => (leads.byStage.get(s.key) ?? 0) > 0)
    .map((s) => ({ key: s.key, label: stageLabel(stages, s.key, locale), count: leads.byStage.get(s.key) ?? 0 }));
  const money = (minor: number) => formatMinorAmount(minor, AFFILIATE_CURRENCIES[0], locale);
  const tiles: [string, string, string][] = [
    ['customers', L.customersCount, String(summary.customers)],
    ['PENDING', L.statusPENDING, money(summary.totals.PENDING.amountMinor)],
    ['APPROVED', L.statusAPPROVED, money(summary.totals.APPROVED.amountMinor)],
    ['PAID', L.statusPAID, money(summary.totals.PAID.amountMinor)],
  ];

  return (
    <div className="space-y-6" data-testid="affiliate-portal">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.title}</h1>

      {summary.status === 'SUSPENDED' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">{L.suspended}</p>
      )}
      {summary.status === 'TERMINATED' && summary.noticeEffectiveAt && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          {interpolate(L.terminated, { date: formatDate(summary.noticeEffectiveAt, locale, { timeZone: 'UTC' }) })}
        </p>
      )}

      {summary.needsPayoutDetails && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status" data-testid="affiliate-needs-payout-details">
          {L.needsPayoutDetails}{' '}
          <Link href="/affiliate/payout-details" className="font-medium underline">
            {L.needsPayoutDetailsLink}
          </Link>
        </p>
      )}

      {repayment && <RepaymentRequest request={repayment} labels={L} locale={locale} />}

      {!repayment && summary.openDebtMinor > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status" data-testid="affiliate-open-debt">
          {interpolate(L.debtNotice, { amount: money(summary.openDebtMinor) })}{' '}
          <Link href="/affiliate/payouts" className="font-medium underline">
            {L.debtLink}
          </Link>
        </p>
      )}

      {endingSoon.count > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status" data-testid="affiliate-window-ending-soon">
          {interpolate(L.windowEndingSoon, { n: String(endingSoon.count), days: String(endingSoon.leadDays) })}{' '}
          <Link href="/affiliate/customers" className="font-medium underline">
            {L.windowEndingSoonLink}
          </Link>
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1">{L.linkTitle} <HelpTip helpKey="partnerLink" moreHref={affiliatePartnerGuideHref('link')} /></CardTitle>
        </CardHeader>
        {summary.trackedLink && summary.link ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <CopyLink value={summary.trackedLink} />
              <p className="text-sm text-gray-600 dark:text-gray-400">{L.linkTrackedHint}</p>
            </div>
            <ChannelLink trackedLink={summary.trackedLink} />
            <div className="space-y-2" data-testid="affiliate-referral-direct">
              <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">{L.linkDirectTitle}</h3>
              <CopyLink value={summary.link} testId="affiliate-referral-link-direct" />
              <p className="text-sm text-gray-600 dark:text-gray-400">{L.linkDirectHint}</p>
            </div>
          </div>
        ) : summary.link ? (
          <div className="space-y-2">
            <CopyLink value={summary.link} />
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.linkHint}</p>
          </div>
        ) : (
          <p className="text-sm text-gray-700 dark:text-gray-300" data-testid="affiliate-referral-code">{interpolate(L.codeOnly, { code: summary.code })}</p>
        )}
      </Card>

      <section aria-labelledby="affiliate-overview" className="space-y-3">
        <h2 className="flex items-center gap-1 text-lg font-semibold text-gray-900 dark:text-gray-100"><span id="affiliate-overview">{L.overview}</span> <HelpTip helpKey="partnerFigures" moreHref={affiliatePartnerGuideHref('figures')} /></h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map(([key, label, value]) => (
            <Card key={key} data-testid={`affiliate-total-${key}`}>
              <p className="text-sm text-gray-500">{label}</p>
              <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-gray-100">{value}</p>
              {key === 'APPROVED' && summary.nextDueAt && (
                <p className="mt-1 text-xs text-gray-500" data-testid="affiliate-next-due">
                  {interpolate(L.nextDue, { date: formatDate(summary.nextDueAt, locale, { timeZone: 'UTC' }) })}
                </p>
              )}
            </Card>
          ))}
        </div>
      </section>

      <Card data-testid="affiliate-leads">
        <CardHeader>
          <CardTitle>{L.leadsTitle}</CardTitle>
        </CardHeader>
        {leads.leads > 0 && (
          <p className="text-sm text-gray-700 dark:text-gray-300" data-testid="affiliate-leads-count">
            {interpolate(L.leadsCount, { n: String(leads.leads) })}
          </p>
        )}
        {leadStages.length > 0 ? (
          <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-gray-800" data-testid="affiliate-leads-stages" aria-label={L.leadsByStage}>
            {leadStages.map((st) => (
              <li key={st.key} className="flex items-center justify-between py-1.5" data-testid={`affiliate-leads-stage-${st.key}`}>
                <span className="text-gray-700 dark:text-gray-300">{st.label}</span>
                <span className="font-semibold text-gray-900 dark:text-gray-100">{st.count}</span>
              </li>
            ))}
          </ul>
        ) : leads.leads === 0 ? (
          <p className="text-sm text-gray-500" data-testid="affiliate-leads-empty">{L.leadsEmpty}</p>
        ) : null}
        <p className="mt-3 text-xs text-gray-500">{L.leadsPrivacy}</p>
      </Card>

      {funnel.threshold && <ThresholdCard threshold={funnel.threshold} locale={locale} L={L} />}

      <FunnelCard funnel={funnel.funnel} period={funnel.period} L={L} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {funnel.currency && (
          <EarningsPerClickCard epcMinor={funnel.earningsPerClickMinor} earnedMinor={funnel.earnedMinor} currency={funnel.currency} clicks={funnel.funnel.clicks} locale={locale} L={L} />
        )}
        <CampaignsCard
          campaigns={funnel.campaigns}
          totalClicks={funnel.funnel.clicks}
          exampleLink={summary.trackedLink ? `${summary.trackedLink}?c=newsletter` : null}
          L={L}
        />
      </div>

      <TrendCard trend={funnel.trend} locale={locale} L={L} />

      <CommissionTerms terms={plan.terms} planVersion={plan.planVersion} effectiveAt={plan.effectiveAt} periods={plan.periods} locale={locale} L={L} />

      {portal.contract.currentVersion > 0 && (
        <Link href={CONTRACT_PATH} className="text-sm font-medium text-blue-600 hover:underline">
          {L.viewContract}
        </Link>
      )}
    </div>
  );
}

// The home screen's own dictionary namespaces (#4445): the affiliate layout ships
// only its chrome, and this page has no directory of its own to put a layout in.
export default function ScopedAffiliateHomePage(props: { searchParams: Promise<{ period?: string }> }) {
  return (
    <I18nScope scope="affiliate/index">
      <AffiliateHomePage {...props} />
    </I18nScope>
  );
}
