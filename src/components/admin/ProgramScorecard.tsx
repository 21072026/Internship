'use client';

import Link from 'next/link';
import { ArrowRight, HeartPulse } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { usePanelData } from '@/lib/usePanelData';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { MIN_TO_JUDGE, SCORECARD_THRESHOLDS, type ScorecardBand, type ScorecardRow, type ScorecardUnit } from '@/lib/programScorecard';

// The programme health scorecard (#1908): one row per indicator — value, the
// count behind it, the target, a band chip and, for an amber or red row, the
// screen where it is fixed. Shared by /admin/analytics and its print report,
// so the sponsor's printout and the coordinator's screen cannot disagree. The
// judgement is src/lib/programScorecard.ts; this only draws it.

const BAND_VARIANT: Record<ScorecardBand, 'success' | 'warning' | 'danger'> = { GREEN: 'success', AMBER: 'warning', RED: 'danger' };

export function ProgramScorecard() {
  const t = useT();
  const s = t.scorecard;
  const { data, failed, reload } = usePanelData<{ rows?: ScorecardRow[] }>('/api/admin/analytics/scorecard');
  const rows = data?.rows ?? [];

  if (failed) return <LoadErrorCard onRetry={reload} title={s.title} testId="program-scorecard-failed" />;
  // The card keeps its place while it is read: everything below it would jump.
  if (!data) {
    return (
      <Card className="mb-6" aria-hidden="true">
        <CardHeader><CardTitle>{s.title}</CardTitle></CardHeader>
        <Skeleton className="h-[26rem]" />
      </Card>
    );
  }
  if (rows.length === 0) return null;

  const fmt = (value: number, unit: ScorecardUnit) => s.units[unit].replace('{v}', String(value));
  const target = (row: { target: number; direction: 'higher' | 'lower'; unit: ScorecardUnit }) =>
    (row.direction === 'higher' ? s.targetAtLeast : s.targetAtMost).replace('{v}', fmt(row.target, row.unit));

  return (
    <Card className="mb-6 break-inside-avoid" data-testid="program-scorecard">
      <CardHeader>
        <div className="flex items-center gap-2">
          <HeartPulse className="h-5 w-5 text-red-500" />
          <CardTitle>{s.title}</CardTitle>
        </div>
        <p className="text-sm text-gray-500 mt-1">{s.subtitle}</p>
      </CardHeader>
      <div className="overflow-x-auto">
        <table role="table" className="stack-table w-full text-sm">
          <thead role="rowgroup">
            <tr role="row" className="border-b border-gray-200 dark:border-gray-800 text-left text-xs text-gray-500">
              <th role="columnheader" className="py-2 pr-3 font-medium">{s.colIndicator}</th>
              <th role="columnheader" className="py-2 pr-3 font-medium text-right">{s.colValue}</th>
              <th role="columnheader" className="py-2 pr-3 font-medium">{s.colTarget}</th>
              <th role="columnheader" className="py-2 pr-3 font-medium">{s.colBand}</th>
              <td role="cell" className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row) => (
              <tr role="row" key={row.key} data-testid={`scorecard-row-${row.key}`} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                <td role="cell" className="py-2 pr-3 font-medium text-gray-900 md:font-normal dark:text-gray-100">{s.indicators[row.key]}</td>
                {row.status === 'ok' ? (
                  <>
                    <td role="cell" data-label={s.colValue} className="py-2 pr-3 text-right whitespace-nowrap">
                      <span className="font-semibold text-gray-900 dark:text-gray-100" data-testid={`scorecard-value-${row.key}`}>{fmt(row.value, row.unit)}</span>
                      <span className="ml-1 text-xs text-gray-400">{s.basis.replace('{n}', String(row.basis))}</span>
                    </td>
                    <td role="cell" data-label={s.colTarget} className="py-2 pr-3 text-gray-500 whitespace-nowrap">{target(row)}</td>
                    <td role="cell" data-label={s.colBand} className="py-2 pr-3">
                      <Badge variant={BAND_VARIANT[row.band]} data-testid={`scorecard-band-${row.key}`} data-band={row.band}>
                        {s.bands[row.band]}
                      </Badge>
                    </td>
                    <td role="cell" data-empty={row.nextAction ? undefined : ''} className="py-2 text-right whitespace-nowrap">
                      {row.nextAction && (
                        <Link
                          href={row.nextAction}
                          className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
                          data-testid={`scorecard-action-${row.key}`}
                        >
                          {s.actions[row.key as keyof typeof s.actions]} <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </td>
                  </>
                ) : row.status === 'insufficient' ? (
                  <>
                    <td role="cell" data-label={s.colValue} className="py-2 pr-3 text-right text-xs text-gray-400" data-testid={`scorecard-value-${row.key}`}>{s.notEnough}</td>
                    <td role="cell" data-label={s.colTarget} className="py-2 pr-3 text-gray-500 whitespace-nowrap">{target(row)}</td>
                    <td role="cell" className="py-2 pr-3" />
                    <td role="cell" className="py-2" />
                  </>
                ) : (
                  <>
                    <td role="cell" data-label={s.colValue} className="py-2 pr-3 text-right text-xs text-gray-400" data-testid={`scorecard-value-${row.key}`}>{s.notMeasurable}</td>
                    <td role="cell" className="py-2 pr-3 text-xs text-gray-400" colSpan={3}>
                      {row.dependsOn.map((n) => s.needs.replace('{n}', String(n))).join(' · ')}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="no-print mt-3 text-sm" data-testid="scorecard-how">
        <summary className="cursor-pointer text-blue-600 dark:text-blue-400">{s.how}</summary>
        <p className="mt-2 text-gray-600 dark:text-gray-400">{s.howLead.replace('{n}', String(MIN_TO_JUDGE))}</p>
        <dl className="mt-2 space-y-2">
          {rows.map(({ key }) => {
            const { green, amber, unit, direction } = SCORECARD_THRESHOLDS[key];
            return (
              <div key={key}>
                <dt className="font-medium text-gray-900 dark:text-gray-100">{s.indicators[key]}</dt>
                <dd className="text-gray-600 dark:text-gray-400">
                  {s.howCounted[key]} {(direction === 'higher' ? s.howLineHigher : s.howLineLower).replace('{green}', fmt(green, unit)).replace('{amber}', fmt(amber, unit))}
                </dd>
              </div>
            );
          })}
        </dl>
      </details>
    </Card>
  );
}
