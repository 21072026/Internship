'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useT, useLocale } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { HIRING_QUEUES, type HiringQueue } from '@/lib/hiringQueues';
import { useNumberFormat } from '@/lib/useNumberFormat';

// The programme owner's hiring desk (#1874): queues of things waiting on a
// human, each with its real total, at most 20 rows and a link to the screen
// where the action is taken. Every queue resolves to rows or an explicit empty
// state; a failed request shows an error with a retry, never a spinner that
// does not end (#1374).

type Row = {
  id: string;
  candidate?: string;
  requisition?: string;
  panel?: string | null;
  company?: string | null;
  position?: string;
  stage?: string;
  offerStatus?: string;
  daysWaiting?: number;
  expiresAt?: string;
  placedAt?: string;
  startDate?: string;
  openings?: number;
  filled?: number;
  missing?: number;
  leftOpen?: number;
  href: string;
};
type Payload = {
  stallDays: number;
  header: { openRoles: number; hiresThisMonth: number; offersOutstanding: number; acceptanceRate: number | null };
  queues: Record<HiringQueue, { total: number; items: Row[] }>;
};

// Only the queues that have a list of their own; the others open here.
const SEE_ALL: Partial<Record<HiringQueue, string>> = {
  awaitingDecision: '/admin/interview-requests?status=PENDING',
  toSchedule: '/admin/interview-requests?status=APPROVED',
  scoresMissing: '/interviews?status=SCORES_MISSING',
  panelsToDecide: '/interviews?status=TO_DECIDE',
  offersExpiring: '/admin/offers?status=SENT&expiringWithinDays=7',
  unstatedHires: '/admin/placements?attribution=UNSTATED',
};

const ONLY_WHEN_WAITING = new Set<HiringQueue>(['toSchedule', 'scoresMissing', 'panelsToDecide', 'interviewsHeld', 'contactRequests', 'offerDrafts', 'offersEnded', 'hiredElsewhere', 'closedRoles', 'startPassed', 'unstatedHires']);

export default function AdminHiringPage() {
  const t = useT();
  const nf = useNumberFormat();
  const text = t.hiringDesk;
  const locale = useLocale();
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);

  const [whole, setWhole] = useState<HiringQueue | null>(null);

  const load = useCallback(async (all?: HiringQueue) => {
    setFailed(false);
    try {
      const res = await fetch(`/api/admin/hiring/queues${all ? `?all=${all}` : ''}`);
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const waiting = (n: number) => (n === 0 ? text.today : n === 1 ? text.daysWaitingOne : text.daysWaiting.replace('{n}', String(n)));

  const describe = (queue: HiringQueue, row: Row): { title: string; detail: string } => {
    switch (queue) {
      case 'awaitingDecision':
      case 'toSchedule':
      case 'interviewsHeld':
        return { title: `${row.candidate} · ${row.requisition}`, detail: [row.company, waiting(row.daysWaiting ?? 0)].filter(Boolean).join(' · ') };
      case 'contactRequests':
        return { title: [row.candidate, row.company].filter(Boolean).join(' · '), detail: waiting(row.daysWaiting ?? 0) };
      case 'scoresMissing':
        return { title: [row.candidate, row.panel].filter(Boolean).join(' · '), detail: [text.missingScores.replace('{n}', String(row.missing ?? 0)), waiting(row.daysWaiting ?? 0)].join(' · ') };
      case 'panelsToDecide':
        return { title: [row.candidate, row.panel].filter(Boolean).join(' · '), detail: waiting(row.daysWaiting ?? 0) };
      case 'offerDrafts':
        return { title: `${row.candidate} · ${row.position}`, detail: [row.company, waiting(row.daysWaiting ?? 0)].filter(Boolean).join(' · ') };
      case 'offersEnded':
        return {
          title: `${row.candidate} · ${row.position}`,
          detail: [(text.offerEnd as Record<string, string>)[row.offerStatus ?? ''], waiting(row.daysWaiting ?? 0)].filter(Boolean).join(' · '),
        };
      case 'hiredElsewhere':
        return { title: `${row.candidate}`, detail: [text.stillOpen.replace('{n}', String(row.leftOpen ?? 0)), waiting(row.daysWaiting ?? 0)].join(' · ') };
      case 'closedRoles':
        return { title: `${row.requisition}`, detail: [row.company, text.leftOpen.replace('{n}', String(row.leftOpen ?? 0)), waiting(row.daysWaiting ?? 0)].filter(Boolean).join(' · ') };
      case 'stalledApplications':
        return {
          title: `${row.candidate} · ${row.requisition}`,
          detail: [(text.stages as Record<string, string>)[row.stage ?? ''] ?? row.stage, waiting(row.daysWaiting ?? 0)].filter(Boolean).join(' · '),
        };
      case 'offersExpiring':
        return {
          title: `${row.candidate} · ${row.position}`,
          detail: [row.company, row.expiresAt ? text.expires.replace('{when}', formatDate(row.expiresAt, locale)) : null].filter(Boolean).join(' · '),
        };
      case 'startPassed':
        return { title: `${row.requisition}`, detail: [row.company, row.startDate ? text.started.replace('{when}', formatDate(row.startDate, locale)) : null].filter(Boolean).join(' · ') };
      case 'emptyRoles':
        return {
          title: `${row.requisition}`,
          detail: [row.company, text.seats.replace('{filled}', String(row.filled ?? 0)).replace('{openings}', String(row.openings ?? 0)), waiting(row.daysWaiting ?? 0)].filter(Boolean).join(' · '),
        };
      case 'unstatedHires':
        return { title: `${row.candidate}`, detail: [row.company, row.placedAt ? formatDate(row.placedAt, locale) : null].filter(Boolean).join(' · ') };
    }
  };

  return (
    <div data-testid="admin-hiring">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{text.title}</h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{text.subtitle}</p>
      </div>

      {failed ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/30" role="alert" data-testid="hiring-load-error">
          <p className="text-sm text-red-700 dark:text-red-300">{text.loadFailed}</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => void load()}>{text.retry}</Button>
        </div>
      ) : !data ? (
        <p className="py-10 text-center text-gray-600 dark:text-gray-400" data-testid="page-loading">{t.common.loading}</p>
      ) : (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="hiring-header">
            {([
              ['openRoles', data.header.openRoles],
              ['hiresThisMonth', data.header.hiresThisMonth],
              ['offersOutstanding', data.header.offersOutstanding],
              ['acceptanceRate', data.header.acceptanceRate === null ? text.header.noData : nf.rate(data.header.acceptanceRate)],
            ] as const).map(([key, value]) => (
              <div key={key} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                <dt className="text-xs font-medium text-gray-600 dark:text-gray-400">{text.header[key]}</dt>
                <dd className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100" data-testid={`hiring-header-${key}`}>{value}</dd>
              </div>
            ))}
          </dl>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {/* What waits comes first; an empty list keeps its place at the end. */}
            {[...HIRING_QUEUES].sort((a, b) => Number(data.queues[a].total === 0) - Number(data.queues[b].total === 0)).map((queue) => {
              const q = data.queues[queue];
              const labels = text.queues[queue];
              // Work in between two steps, not a list somebody checks: no card when there is none.
              if (ONLY_WHEN_WAITING.has(queue) && q.total === 0) return null;
              return (
                <Card key={queue} data-testid={`hiring-queue-${queue}`}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <CardTitle className="flex items-center gap-2">
                        {labels.title}
                        <Badge variant={q.total > 0 ? 'warning' : 'default'} data-testid={`hiring-queue-${queue}-count`}>{q.total}</Badge>
                      </CardTitle>
                      {SEE_ALL[queue] && <Link href={SEE_ALL[queue]} className="shrink-0 whitespace-nowrap text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">{text.seeAll}</Link>}
                    </div>
                    {queue === 'stalledApplications' && (
                      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{text.queues.stalledApplications.hint.replace('{days}', String(data.stallDays))}</p>
                    )}
                    {(queue === 'offerDrafts' || queue === 'offersEnded' || queue === 'hiredElsewhere' || queue === 'interviewsHeld' || queue === 'startPassed') && (
                      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{text.queues[queue].hint}</p>
                    )}
                    {queue === 'unstatedHires' && (
                      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{text.queues.unstatedHires.hint}</p>
                    )}
                  </CardHeader>
                  {q.items.length === 0 ? (
                    <p className="text-sm text-gray-600 dark:text-gray-400" data-testid={`hiring-queue-${queue}-empty`}>{labels.empty}</p>
                  ) : (
                    <>
                      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                        {q.items.map((row) => {
                          const { title, detail } = describe(queue, row);
                          return (
                            <li key={row.id} data-testid={`hiring-queue-${queue}-row-${row.id}`}>
                              <Link href={row.href} className="block rounded px-1 py-2 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                                <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{title}</span>
                                <span className="block text-xs text-gray-600 dark:text-gray-400">{detail}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                      {q.total > q.items.length && (
                        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                          {text.countOf.replace('{shown}', String(q.items.length)).replace('{total}', String(q.total))}
                          {!SEE_ALL[queue] && whole !== queue && (
                            <button type="button" className="ml-2 font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={() => { setWhole(queue); void load(queue); }} data-testid={`hiring-queue-${queue}-all`}>{text.seeAll}</button>
                          )}
                        </p>
                      )}
                    </>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
