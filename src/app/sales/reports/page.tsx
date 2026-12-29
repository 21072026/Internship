import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { Download, X } from 'lucide-react';
import { authOptions } from '@/lib/auth';
import { hasSalesSurface } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { salesTargetApplies } from '@/lib/salesTargetRule';
import { loadSalesReport } from '@/lib/salesOutcomes';
import { SALES_REPORT_PERIODS } from '@/lib/salesOutcomeRule';
import { salesReportHref, type SalesReportState } from '@/lib/salesReportHref';
import { formatDate } from '@/lib/relativeTime';
import { formatRate } from '@/lib/money';
import { getServerDictionary } from '@/i18n/server';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';

// The sales report (#4273, MARKETING only): what was won and lost in a period,
// why, how long winning took and how far new leads got. Rules and access live in
// src/lib/salesOutcomeRule.ts and src/lib/salesOutcomes.ts; every choice is in
// the URL, so a report can be bookmarked or sent to a colleague.

/** The page lists this many records; the CSV has all of them. */
const LIST_LIMIT = 100;

const pill = (active: boolean) =>
  `rounded-full border px-3 py-1 text-sm ${active ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800'}`;

export default async function SalesReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect('/auth/signin');
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!hasSalesSurface(session.user.role, capabilities) || !salesTargetApplies(capabilities)) notFound();

  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === 'string' ? (params[key] as string) : null);
  const { t, locale } = await getServerDictionary();
  const r = t.sales.reports;
  const reasonLabels: Record<string, string> = t.dropoff.reasons;
  const report = await loadSalesReport(
    session,
    { period: one('period'), owner: one('owner'), result: one('result'), reason: one('reason') },
    locale,
  );
  const me = session.user.id;
  const { summary } = report;
  // Without the team read the owner is always the viewer; the URL need not say so.
  const state: SalesReportState = { period: report.period, owner: report.teamRead ? report.owner : null, result: report.result, reason: report.reason };
  const plain = { result: null, reason: null };
  const list = (change: Partial<SalesReportState>) => `${salesReportHref(state, { ...plain, ...change })}#records`;
  const fill = (text: string, values: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
  const date = (d: Date) => formatDate(d, locale, { timeZone: 'UTC' });
  const days = (n: number | null) => (n === null ? '—' : fill(r.daysValue, { n }));
  const reasonsReadable = report.detail || report.owner === me;

  const tiles: Array<{ key: string; value: string; label: string; hint?: string; href?: string }> = [
    { key: 'new', value: String(report.newLeads), label: r.newLeads, hint: fill(r.stillOpen, { n: report.stillOpen }) },
    { key: 'won', value: String(summary.won), label: r.won, href: list({ result: 'won' }) },
    {
      key: 'lost',
      value: String(summary.lost),
      label: r.lost,
      hint: summary.cancelled > 0 ? fill(r.ofWhichCancelled, { n: summary.cancelled }) : undefined,
      href: list({ result: 'lost' }),
    },
    { key: 'win-rate', value: summary.winRate === null ? '—' : formatRate(summary.winRate, locale), label: r.winRate, hint: r.winRateHint },
    {
      key: 'days',
      value: days(summary.medianDays),
      label: r.timeToWin,
      hint: summary.averageDays === null ? undefined : fill(r.average, { days: days(summary.averageDays) }),
    },
  ];

  return (
    <div data-testid="sales-reports">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{r.title}</h1>
          <p className="mt-1 text-gray-500" data-testid="sales-report-range">
            {fill(r.rangeLine, { from: date(report.range.gte), to: date(new Date(report.range.lt.getTime() - 1)) })}
          </p>
        </div>
        <a
          href={salesReportHref(state, {}, '/api/sales/reports')}
          download
          className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
          data-testid="sales-report-csv"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {r.csv}
        </a>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        <nav aria-label={r.periodLabel} className="flex flex-wrap gap-2">
          {SALES_REPORT_PERIODS.map((p) => (
            <Link
              key={p}
              href={salesReportHref(state, { ...plain, period: p })}
              aria-current={p === report.period ? 'page' : undefined}
              className={pill(p === report.period)}
              data-testid={`sales-report-period-${p}`}
            >
              {r.periods[p]}
            </Link>
          ))}
        </nav>
        {report.teamRead && (
          <nav aria-label={t.sales.view.label} className="flex flex-wrap gap-2">
            <Link href={salesReportHref(state, { ...plain, owner: null })} aria-current={!report.owner ? 'page' : undefined} className={pill(!report.owner)} data-testid="sales-report-team">
              {t.sales.view.team}
            </Link>
            <Link href={salesReportHref(state, { ...plain, owner: 'me' })} aria-current={report.owner === me ? 'page' : undefined} className={pill(report.owner === me)} data-testid="sales-report-mine">
              {t.sales.view.mine}
            </Link>
            {report.owner && report.owner !== me && (
              <span className={pill(true)} data-testid="sales-report-owner">{report.ownerName ?? '—'}</span>
            )}
          </nav>
        )}
      </div>

      <dl className="mb-8 grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-5">
        {tiles.map((tile) => (
          <Card key={tile.key} className="p-4" data-testid={`sales-report-${tile.key}`}>
            <dt className="text-sm text-gray-500">{tile.label}</dt>
            <dd className="mt-1 text-2xl font-bold text-gray-900">
              {tile.href ? (
                <Link href={tile.href} className="text-blue-600 hover:underline">{tile.value}</Link>
              ) : (
                tile.value
              )}
            </dd>
            {tile.hint && <dd className="mt-1 text-xs text-gray-500">{tile.hint}</dd>}
          </Card>
        ))}
      </dl>

      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card data-testid="sales-report-reasons">
          <CardHeader>
            <CardTitle>{r.reasonsTitle}</CardTitle>
            <CardDescription>{r.reasonsHint}</CardDescription>
          </CardHeader>
          {report.reasons.length === 0 ? (
            <p className="text-sm text-gray-500">{r.reasonsEmpty}</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-3 font-medium">{r.columns.reason}</th>
                  <th scope="col" className="w-1/3 py-2 pr-3" aria-hidden="true" />
                  <th scope="col" className="py-2 pr-3 text-right font-medium">{r.count}</th>
                  <th scope="col" className="py-2 text-right font-medium">{r.share}</th>
                </tr>
              </thead>
              <tbody>
                {report.reasons.map((x) => (
                  <tr key={x.reason} className="border-b border-gray-100 last:border-0" data-testid={`sales-report-reason-${x.reason}`}>
                    <th scope="row" className="py-2 pr-3 font-normal text-gray-900">
                      {reasonsReadable ? (
                        <Link href={list({ result: 'lost', reason: x.reason })} className="text-blue-600 hover:underline">
                          {reasonLabels[x.reason] ?? x.reason}
                        </Link>
                      ) : (
                        reasonLabels[x.reason] ?? x.reason
                      )}
                    </th>
                    <td className="py-2 pr-3"><Bar percent={x.share} /></td>
                    <td className="py-2 pr-3 text-right tabular-nums text-gray-900">{x.count}</td>
                    <td className="py-2 text-right tabular-nums text-gray-900">{formatRate(x.share, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card data-testid="sales-report-conversion">
          <CardHeader>
            <CardTitle>{r.conversionTitle}</CardTitle>
            <CardDescription>
              {r.conversionHint}
              {report.startedWon > 0 && ` ${fill(r.startedWon, { n: report.startedWon })}`}
            </CardDescription>
          </CardHeader>
          {report.newLeads === report.startedWon ? (
            <p className="text-sm text-gray-500">{r.conversionEmpty}</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-3 font-medium">{r.stage}</th>
                  <th scope="col" className="w-1/3 py-2 pr-3" aria-hidden="true" />
                  <th scope="col" className="py-2 pr-3 text-right font-medium">{r.reached}</th>
                  <th scope="col" className="py-2 text-right font-medium">{r.movedOn}</th>
                </tr>
              </thead>
              <tbody>
                {report.conversion.map((c) => (
                  <tr key={c.key} className="border-b border-gray-100 last:border-0" data-testid={`sales-report-stage-${c.key}`}>
                    <th scope="row" className="py-2 pr-3 font-normal text-gray-900">{c.label}</th>
                    <td className="py-2 pr-3"><Bar percent={(c.entered / Math.max(1, report.newLeads - report.startedWon)) * 100} /></td>
                    <td className="py-2 pr-3 text-right tabular-nums text-gray-900">{c.entered}</td>
                    <td className="py-2 text-right tabular-nums text-gray-900">{c.rate === null ? '—' : formatRate(c.rate, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {report.people && report.people.length > 0 && (
        <Card className="mb-8" data-testid="sales-report-people">
          <CardHeader>
            <CardTitle>{t.sales.team.repsTitle}</CardTitle>
          </CardHeader>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.sales.team.repsTitle}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-3 font-medium">{t.sales.team.rep}</th>
                  {[r.won, r.lost, r.winRate, r.timeToWin].map((label) => (
                    <th key={label} scope="col" className="py-2 pr-3 text-right font-medium last:pr-0">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.people.map((p) => (
                  <tr key={p.userId} className="border-b border-gray-100 last:border-0" data-testid={`sales-report-person-${p.userId}`}>
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <Link href={salesReportHref(state, { ...plain, owner: p.userId })} className="text-blue-600 hover:underline">{p.name}</Link>
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums text-gray-900">{p.summary.won}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-gray-900">{p.summary.lost}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-gray-900">{p.summary.winRate === null ? '—' : formatRate(p.summary.winRate, locale)}</td>
                    <td className="py-2 text-right tabular-nums text-gray-900">{days(p.summary.medianDays)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card id="records" className="scroll-mt-24" data-testid="sales-report-records">
        <CardHeader>
          <CardTitle>{r.recordsTitle}</CardTitle>
          {(report.result || report.reason) && (
            <Link href={`${salesReportHref(state, plain)}#records`} className="mt-1 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline" data-testid="sales-report-clear">
              <X className="h-4 w-4" aria-hidden="true" />
              {fill(r.clearFilter, { filter: report.reason ? reasonLabels[report.reason] ?? report.reason : report.result === 'won' ? r.won : r.lost })}
            </Link>
          )}
        </CardHeader>
        {report.rows.length === 0 ? (
          <p className="text-sm text-gray-500" data-testid="sales-report-empty">{r.recordsEmpty}</p>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={r.recordsTitle}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-3 font-medium">{r.columns.record}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{r.columns.result}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{r.columns.reason}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{r.columns.owner}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{r.columns.date}</th>
                  <th scope="col" className="py-2 text-right font-medium">{r.columns.days}</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.slice(0, LIST_LIMIT).map((o) => (
                  <tr key={`${o.relationId}-${o.result}`} className="border-b border-gray-100 last:border-0" data-testid={`sales-report-row-${o.relationId}`}>
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <Link href={`/sales/leads/${o.relationId}`} className="text-blue-600 hover:underline">{o.name}</Link>
                      {o.company && <span className="block text-xs text-gray-500">{o.company}</span>}
                    </th>
                    <td className="py-2 pr-3 text-gray-900">{o.result === 'won' ? r.won : o.wasCustomer ? r.cancelled : r.lost}</td>
                    <td className="py-2 pr-3 text-gray-700">{o.reason ? reasonLabels[o.reason] ?? o.reason : '—'}</td>
                    <td className="py-2 pr-3 text-gray-700">{o.owner}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-gray-700">{date(o.at)}</td>
                    <td className="py-2 text-right tabular-nums text-gray-900">{o.days ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {report.rows.length > LIST_LIMIT && (
          <p className="mt-3 text-xs text-gray-500">{fill(r.more, { n: LIST_LIMIT, total: report.rows.length })}</p>
        )}
      </Card>
    </div>
  );
}

/** A share as a bar. The numbers in the same row carry the meaning; the bar is decoration. */
function Bar({ percent }: { percent: number }) {
  return (
    <div className="h-2 w-full min-w-[3rem] overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
      <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}
