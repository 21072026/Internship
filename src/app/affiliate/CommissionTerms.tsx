import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { bpsToPercentText, type PlanTermsView } from '@/lib/affiliatePlanTerms';
import { formatMinorAmount } from '@/lib/money';
import { interpolate } from '@/lib/interpolate';
import { formatDate } from '@/lib/relativeTime';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliatePartnerGuideHref } from '@/lib/affiliatePartnerGuide';

// The partner's read-only "Your commission terms" box (#3349): the organisation's
// current plan, as data. Nothing here writes; the partner and its org come from the
// session (partnerPlanTerms()), and the page that mounts this has passed the contract gate.
/** One of the partner's own dated terms (#4075), with the plan's values filled in. */
export interface TermsPeriodView {
  from: string;
  kind: 'STANDARD' | 'SPECIAL';
  counter: 'CONTINUE' | 'RESTART' | 'RESUME';
  percentBps: number;
  switchAtCustomer: number | null;
  windowMonths: number | null;
  current: boolean;
}

export function CommissionTerms({
  terms,
  planVersion,
  effectiveAt,
  periods = [],
  locale,
  L,
}: {
  terms: PlanTermsView | null;
  planVersion: number;
  effectiveAt: string | null;
  periods?: TermsPeriodView[];
  locale: Locale;
  L: Dictionary['affiliatePortal'];
}) {
  const sep = locale === 'en' ? '.' : ',';
  const periodText = (p: TermsPeriodView) => {
    const window = p.windowMonths === null ? L.termsPeriodNoWindow : interpolate(L.termsPeriodWindow, { n: String(p.windowMonths) });
    const body =
      p.percentBps > 0 && p.switchAtCustomer !== null
        ? interpolate(L.termsPeriodPercent, { percent: bpsToPercentText(p.percentBps, sep), n: String(p.switchAtCustomer), window })
        : L.termsPeriodNoPercent;
    return `${L[`termsPeriod${p.kind}`]}: ${body} ${L[`termsPeriod${p.counter}`]}`;
  };
  const money = (minor: number) => formatMinorAmount(minor, terms?.currency ?? 'EUR', locale);
  return (
    <Card data-testid="affiliate-terms">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">{L.termsTitle} <HelpTip helpKey="partnerTerms" moreHref={affiliatePartnerGuideHref('commission')} /></CardTitle>
      </CardHeader>
      {!terms ? (
        <p className="text-sm text-gray-600 dark:text-gray-400" data-testid="affiliate-terms-none">{L.termsNone}</p>
      ) : (
        <div className="space-y-4 text-sm text-gray-700 dark:text-gray-300">
          <section aria-labelledby="affiliate-terms-bands" className="space-y-1">
            <h3 id="affiliate-terms-bands" className="font-medium text-gray-900 dark:text-gray-100">{L.termsBandsTitle}</h3>
            <dl className="divide-y divide-gray-100 dark:divide-gray-800" data-testid="affiliate-terms-bands">
              {terms.bands.map((b) => (
                <div key={b.upToMinor} className="flex justify-between gap-4 py-1">
                  <dt>{interpolate(L.termsBandRange, { from: money(b.fromMinor), to: money(b.upToMinor) })}</dt>
                  <dd className="whitespace-nowrap font-medium">{money(b.commissionMinor)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 py-1">
                <dt>{terms.top.aboveMinor === null ? L.termsBandAll : interpolate(L.termsBandAbove, { amount: money(terms.top.aboveMinor) })}</dt>
                <dd className="whitespace-nowrap font-medium">{money(terms.top.commissionMinor)}</dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="affiliate-terms-percent" className="space-y-1" data-testid="affiliate-terms-percent">
            <h3 id="affiliate-terms-percent" className="font-medium text-gray-900 dark:text-gray-100">{L.termsPercentTitle}</h3>
            {terms.percent ? (
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  {interpolate(terms.percent.monthAligned ? L.termsPercentRateMonth : L.termsPercentRate, {
                    percent: bpsToPercentText(terms.percent.bps, locale === 'en' ? '.' : ','),
                    n: String(terms.percent.startsAtCustomer),
                  })}
                </li>
                <li>{interpolate(L[`termsBoundary${terms.percent.boundaryCustomer}`], { n: String(terms.percent.startsAtCustomer) })}</li>
                <li>
                  {terms.percent.windowMonths === null
                    ? L.termsWindowNone
                    : interpolate(terms.percent.monthAligned ? L.termsWindowMonth : L.termsWindow, { n: String(terms.percent.windowMonths) })}
                </li>
              </ul>
            ) : (
              <p>{L.termsNoPercent}</p>
            )}
          </section>

          {periods.length > 0 && (
            <section aria-labelledby="affiliate-terms-periods" className="space-y-1" data-testid="affiliate-terms-periods">
              <h3 className="flex items-center gap-1 font-medium text-gray-900 dark:text-gray-100"><span id="affiliate-terms-periods">{L.termsPeriodsTitle}</span> <HelpTip helpKey="partnerTermsPeriods" moreHref={affiliatePartnerGuideHref('terms')} /></h3>
              <p className="text-gray-600 dark:text-gray-400">{L.termsPeriodsHint}</p>
              <ul className="space-y-1">
                {periods.map((p) => (
                  <li key={p.from} className="flex flex-wrap gap-x-2" data-testid="affiliate-terms-period">
                    <span className="whitespace-nowrap font-medium">{interpolate(L.termsPeriodFrom, { date: formatDate(`${p.from}T12:00:00Z`, locale, { timeZone: 'UTC' }) })}</span>
                    <span>{periodText(p)}</span>
                    {p.current && <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{L.termsPeriodCurrent}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <ul className="list-disc space-y-1 pl-5">
            <li>{interpolate(L.termsDue, { n: String(terms.payoutDays) })}</li>
            <li>{L[`termsAfterNotice${terms.afterNotice}`]}</li>
          </ul>

          <p className="text-gray-500" data-testid="affiliate-terms-version">
            {effectiveAt
              ? interpolate(L.termsVersion, { n: String(planVersion), date: formatDate(effectiveAt, locale, { timeZone: 'UTC' }) })
              : interpolate(L.termsVersion, { n: String(planVersion), date: '–' })}{' '}
            {L.termsFrozen}
          </p>
        </div>
      )}
    </Card>
  );
}
