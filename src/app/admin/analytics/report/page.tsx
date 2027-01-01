'use client';

import { May } from '@/lib/adminTierClient';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { PremiumAnalyticsLocked } from '@/components/admin/PremiumAnalyticsLocked';
import { ProgramScorecard } from '@/components/admin/ProgramScorecard';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { useT, useLocale } from '@/i18n/client';
import { useAdvancedAnalytics } from '@/lib/analyticsEntitlementsClient';
import { formatDate, formatDay, formatMonth } from '@/lib/relativeTime';
import { verticalHasCapability } from '@/lib/verticals';
import { useVertical } from '@/lib/verticalClient';
import type { TrialConversionData } from '@/components/admin/TrialConversionCard';
import type { SurveyOverviewRow } from '@/lib/surveyOverview';
import { DealValueTable } from '@/components/admin/DealValueTable';
import type { DealValueMonth } from '@/lib/dealValue';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { sendRequest } from '@/lib/sendRequest';
import { interpolate } from '@/lib/interpolate';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { usePanelData } from '@/lib/usePanelData';

type DealValuePayload =
  | { enabled: false }
  | { enabled: true; ok: true; currency: string; months: DealValueMonth[] }
  | { enabled: true; ok: false; error: string; currencies?: string[] };

interface Analytics {
  funnel: Record<string, number>;
  totalRelations: number;
  conversionToHired: number;
  mentorWorkload: { id: string; fullName: string; active: number; hired: number }[];
  trends?: { months: string[]; newRelations: number[]; interactions: number[] };
  range?: { from: string; to: string };
}
interface CohortRow { id: string; name: string; term?: string | null; total: number; inProgress: number; hired: number; conversionToHired: number; avgDaysToHired: number | null; interactionsPerRelation: number }
interface SourceRow { id: string; name: string; mentees: number; inPipeline: number; hired: number; conversionToHired: number }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8 break-inside-avoid">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-3">{title}</h2>
      {children}
    </section>
  );
}

const th = 'text-left text-xs text-gray-500 py-1.5 pr-4 border-b border-gray-200';
const td = 'py-1.5 pr-4 text-sm border-b border-gray-100';
// A table that stacks on a phone: the line is under the record, not under each value.
const stacked = 'stack-table w-full max-sm:[&_td]:border-0 max-sm:[&_tr]:border-b max-sm:[&_tr]:border-gray-100';

// The surveys (#1910), floored like the results screen: no rate and no NPS
// under a survey's floor. Renders nothing when the programme has no surveys.
function SurveysBlock() {
  const t = useT();
  const nf = useNumberFormat();
  const s = t.surveyResults;
  const { data, failed, reload } = usePanelData<{ surveys: SurveyOverviewRow[]; total: number }>('/api/admin/analytics/surveys');
  // A block that is missing from a printed report reads as "no surveys".
  if (failed) return <Section title={s.reportTitle}><LoadErrorLine onRetry={reload} testId="report-surveys-error" /></Section>;
  const rows = data?.surveys ?? [];
  if (rows.length === 0) return null;
  const label = (prefix: string, v: string) => (s as Record<string, string>)[`${prefix}_${v}`] ?? v;
  return (
    <Section title={s.reportTitle}>
      <table className={stacked} data-testid="report-surveys"><thead><tr>
        <th className={th}>{s.colSurvey}</th><th className={th}>{s.colStatus}</th><th className={th}>{s.colInvited}</th>
        <th className={th}>{s.colResponses}</th><th className={th}>{s.colRate}</th><th className={th}>{s.colNps}</th>
      </tr></thead><tbody>
        {rows.map((r) => (
          <tr key={r.id} data-testid={`report-survey-${r.id}`}>
            <td className={td}>{r.title}</td>
            <td className={td} data-label={s.colStatus}>{label('status', r.status)}</td>
            <td className={td} data-label={s.colInvited}>{r.invited}</td>
            <td className={td} data-label={s.colResponses}>{r.responses}</td>
            <td className={td} data-label={s.colRate}>{r.rate === null ? s.belowFloor : nf.rate(r.rate)}</td>
            <td className={td} data-label={s.colNps}>{r.nps === null ? (r.npsN > 0 ? s.belowFloor : '—') : `${r.nps} (n=${r.npsN})`}</td>
          </tr>
        ))}
      </tbody></table>
      {data && data.total > rows.length && (
        <p className="mt-2 text-xs text-gray-600" data-testid="report-surveys-capped">{interpolate(t.common.listNewestOf, { shown: String(rows.length), total: String(data.total) })}</p>
      )}
      <p className="mt-2 text-xs text-gray-500">{s.reportNote}</p>
    </Section>
  );
}

// Premium full analytics report (Faz 2, #540) — a print-friendly page covering
// funnel, trends, mentor workload, cohort comparison and source conversion.
// PDF is produced via the browser's print pipeline (#357 pattern — no
// server-side binary). Locked until the org is entitled to ADVANCED_ANALYTICS (#1740).
//
// The entitlement is READ, not probed (#1442): the page asks
// `/api/admin/analytics/entitlements` first and only then fetches the gated
// reports, so an unentitled admin opening this URL gets the locked panel
// without a single 4xx in the network log. The endpoints keep their own
// server-side gate either way.
export default function AnalyticsReportPage() {
  const t = useT();
  const nf = useNumberFormat();
  const locale = useLocale();
  const label = useStageLabel();
  const stages = useResolvedStages();
  const c = t.analytics;
  const premium = useAdvancedAnalytics();
  const mentoring = verticalHasCapability(useVertical(), 'mentorship');
  const [data, setData] = useState<Analytics | null>(null);
  const [cohorts, setCohorts] = useState<CohortRow[] | null>(null);
  const [sources, setSources] = useState<SourceRow[] | null>(null);
  const [trial, setTrial] = useState<TrialConversionData | null>(null);
  // The estimated value of won deals (#2424) — MARKETING only (`enabled: false` elsewhere).
  const [dealValue, setDealValue] = useState<DealValuePayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (premium !== true) return;
    setLoading(true);
    Promise.all([
      sendRequest('/api/admin/analytics').then((r) => (r.ok ? r.json() : null)),
      // The programme comparison is the mentoring product's; anywhere else its route answers 403.
      mentoring ? sendRequest('/api/admin/analytics/programs').then(async (r) => (r.ok ? (await r.json()).programs : null)) : null,
      sendRequest('/api/admin/analytics/sources').then(async (r) => (r.ok ? (await r.json()).sources : null)),
      // Trial → paid (#2556): null for a tenant with no trial stage.
      sendRequest('/api/admin/analytics/funnel').then(async (r) => (r.ok ? (await r.json()).trialConversion ?? null : null)),
      sendRequest('/api/admin/analytics/deal-value').then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([a, co, so, tr, dv]) => {
        setDealValue(dv);
        setData(a);
        setCohorts(co ?? []);
        setSources(so ?? []);
        setTrial(tr);
      })
      .finally(() => setLoading(false));
  }, [premium, mentoring]);

  if (premium === null) return <p className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</p>;

  if (premium === false) {
    return (
      <div className="max-w-xl" data-testid="report-locked">
        <Link href="/admin/analytics" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline mb-4">
          <ArrowLeft className="h-4 w-4" /> {c.title}
        </Link>
        <PremiumAnalyticsLocked title={c.fullReportTitle} />
      </div>
    );
  }

  if (loading) return <p className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</p>;

  if (!data) return <p className="text-center py-12 text-gray-400">{t.common.notFound}</p>;

  return (
    <div className="max-w-4xl" data-testid="full-report">
      <div className="flex items-center justify-between mb-6 no-print">
        <Link href="/admin/analytics" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline">
          <ArrowLeft className="h-4 w-4" /> {c.title}
        </Link>
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4 mr-1" /> {c.print}
        </Button>
      </div>

      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-1">{c.fullReportTitle}</h1>
      <p className="text-sm text-gray-500 mb-8">
        {data.range ? `${formatDay(data.range.from, locale)} – ${formatDay(data.range.to, locale)} · ` : ''}{formatDate(new Date(), locale)}
      </p>

      {mentoring && <ProgramScorecard />}
      <May permission="analytics.read" wholeOrg><SurveysBlock /></May>

      {dealValue?.enabled && (
        <Section title={t.dealValue.card.title}>
          {dealValue.ok ? (
            <DealValueTable months={dealValue.months} currency={dealValue.currency} />
          ) : (
            <p className="text-sm text-amber-700" data-testid="report-deal-value-error">
              {dealValue.error === 'mixed_currency'
                ? t.dealValue.card.mixedCurrency.replace('{currencies}', (dealValue.currencies ?? []).join(', '))
                : t.dealValue.card.error}
            </p>
          )}
        </Section>
      )}

      <Section title={c.funnel}>
        <table className="w-full"><thead><tr>
          <th className={th}>{c.funnel}</th><th className={th}>#</th>
        </tr></thead><tbody>
          {stages.map((s) => (
            <tr key={s.key}><td className={td}>{label(s.key)}</td><td className={td}>{data.funnel[s.key] || 0}</td></tr>
          ))}
        </tbody></table>
      </Section>

      {data.trends && (
        <Section title={c.trends}>
          <table className="w-full"><thead><tr>
            <th className={th}>{c.fullReportMonth}</th><th className={th}>{c.trendNewRelations}</th><th className={th}>{c.trendInteractions}</th>
          </tr></thead><tbody>
            {data.trends.months.map((m, i) => (
              <tr key={m}><td className={td}>{formatMonth(m, locale)}</td><td className={td}>{data.trends!.newRelations[i]}</td><td className={td}>{data.trends!.interactions[i]}</td></tr>
            ))}
          </tbody></table>
        </Section>
      )}

      {/* The printed report is the same screen on paper, so it follows the same
          module gate (#2423): a vertical without the mentorship module gets no
          mentor section rather than a heading over an empty table. */}
      {mentoring && (
        <Section title={c.mentorWorkload}>
          <table className="w-full"><thead><tr>
            <th className={th}>Mentor</th><th className={th}>{c.active}</th><th className={th}>{c.hired}</th>
          </tr></thead><tbody>
            {data.mentorWorkload.map((m) => (
              <tr key={m.id}><td className={td}>{m.fullName}</td><td className={td}>{m.active}</td><td className={td}>{m.hired}</td></tr>
            ))}
          </tbody></table>
        </Section>
      )}

      {mentoring && (
        <Section title={c.cohortCompareTitle}>
          {cohorts && cohorts.length > 0 ? (
            <table className={stacked}><thead><tr>
              <th className={th}>{c.cohortName}</th><th className={th}>{c.cohortTotal}</th><th className={th}>{c.cohortInProgress}</th>
              <th className={th}>{c.cohortHired}</th><th className={th}>{c.cohortConversion}</th><th className={th}>{c.cohortAvgDays}</th>
            </tr></thead><tbody>
              {cohorts.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{r.name}{r.term ? ` (${r.term})` : ''}</td><td className={td} data-label={c.cohortTotal}>{r.total}</td><td className={td} data-label={c.cohortInProgress}>{r.inProgress}</td>
                  <td className={td} data-label={c.cohortHired}>{r.hired}</td><td className={td} data-label={c.cohortConversion}>{nf.rate(r.conversionToHired)}</td><td className={td} data-label={c.cohortAvgDays}>{r.avgDaysToHired ?? '—'}</td>
                </tr>
              ))}
            </tbody></table>
          ) : <p className="text-sm text-gray-400">{c.cohortCompareEmpty}</p>}
        </Section>
      )}

      <Section title={c.sourceConversionTitle}>
        {sources && sources.length > 0 ? (
          <table className={stacked}><thead><tr>
            <th className={th}>{c.sourceName}</th><th className={th}>{c.cohortTotal}</th><th className={th}>{c.sourceInPipeline}</th>
            <th className={th}>{c.cohortHired}</th><th className={th}>{c.cohortConversion}</th>
          </tr></thead><tbody>
            {sources.map((r) => (
              <tr key={r.id}>
                <td className={td}>{r.name}</td><td className={td} data-label={c.cohortTotal}>{r.mentees}</td><td className={td} data-label={c.sourceInPipeline}>{r.inPipeline}</td>
                <td className={td} data-label={c.cohortHired}>{r.hired}</td><td className={td} data-label={c.cohortConversion}>{nf.rate(r.conversionToHired)}</td>
              </tr>
            ))}
          </tbody></table>
        ) : <p className="text-sm text-gray-400">{c.sourceConversionEmpty}</p>}
      </Section>

      {trial && (
        <Section title={c.trialKpi.title}>
          <div data-testid="report-trial-kpi">
            <table className="w-full"><thead><tr>
              <th className={th}>{c.trialKpi.month}</th><th className={th}>{c.trialKpi.started}</th>
              <th className={th}>{c.trialKpi.paid}</th><th className={th}>{c.trialKpi.rate}</th>
            </tr></thead><tbody>
              {trial.months.map((m) => (
                <tr key={m.month}>
                  <td className={td}>{formatMonth(m.month, locale)}</td><td className={td}>{m.started}</td><td className={td}>{m.paid}</td>
                  <td className={td}>{m.rate === null ? '—' : nf.rate(m.rate)}</td>
                </tr>
              ))}
            </tbody></table>
            {trial.bySource && trial.bySource.length > 0 && (
              <table className="w-full mt-4"><thead><tr>
                <th className={th}>{c.trialKpi.source}</th><th className={th}>{c.trialKpi.started}</th>
                <th className={th}>{c.trialKpi.paid}</th><th className={th}>{c.trialKpi.rate}</th>
              </tr></thead><tbody>
                {trial.bySource.map((s) => (
                  <tr key={s.sourceId ?? '__none'}>
                    <td className={td}>{s.name ?? c.trialKpi.noSource}</td><td className={td}>{s.trials}</td><td className={td}>{s.paid}</td>
                    <td className={td}>{s.rate === null ? '—' : nf.rate(s.rate)}</td>
                  </tr>
                ))}
              </tbody></table>
            )}
            <p className="mt-2 text-xs text-gray-400">{c.trialKpi.historyNote}</p>
          </div>
        </Section>
      )}
    </div>
  );
}
