'use client';

import { useLatestRequest } from '@/lib/useLatestRequest';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PeriodSelect } from '@/components/ui/PeriodSelect';
import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useT } from '@/i18n/client';
import type { ClosureScores } from '@/lib/closureReport';
import type { ClosureReportWithPairs } from '@/lib/closureReportData';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { useReportPeriod } from '@/lib/useReportPeriod';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { May } from '@/lib/adminTierClient';

// How pairings ended (#1795): the pairings that ended in the period by outcome
// and end reason, with the close-loop survey's answers above the response
// floor. Only a COMPLETED ending reads as a success — every other outcome is
// labelled "not a completion", whatever its reason (src/lib/closureReport.ts).

interface Setup {
  surveyId: string;
  status: string;
  campaignActive: boolean;
}
type Report = ClosureReportWithPairs & { setup: Setup | null };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export default function ClosureReportPage() {
  const t = useT();
  const write = useAdminWrite();
  const nf = useNumberFormat();
  const c = t.closure;
  const reasons = t.relationLifecycle.reasons as Record<string, string>;
  const { from, to, setPeriod } = useReportPeriod({ from: isoDay(new Date(Date.now() - 364 * 24 * 60 * 60 * 1000)), to: isoDay(new Date()) }, {});
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const got = await loadJson<Report>(`/api/admin/analytics/closure?from=${from}&to=${to}`);
    if (!isLatest()) return;
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setData(got.data);
  }, [from, to, beginRequest]);
  useEffect(() => {
    load();
  }, [load]);

  // A hidden score is null and stays last, so the order gives none away.
  const { rows: groups, sort } = useTableSort(data?.groups ?? [], {
    outcome: (g) => c.outcomes[g.outcome], reason: (g) => (g.reasonCode ? (reasons[g.reasonCode] ?? g.reasonCode) : null),
    relations: (g) => g.relations, invited: (g) => g.invited, responses: (g) => g.responses,
    overall: (g) => g.scores?.avgOverall, goals: (g) => g.scores?.avgGoalsMet, nps: (g) => (g.scores && !g.scores.nps.suppressed ? g.scores.nps.score : null),
  });

  const setup = async () => {
    setBusy(true);
    await write('/api/admin/analytics/closure', { method: 'POST' });
    setBusy(false);
    await load();
  };

  const scores = (s: ClosureScores | null) =>
    s ? (
      <>
        <td className="px-3 py-2" data-label={c.avgOverall}>{s.avgOverall ?? '—'}</td>
        <td className="px-3 py-2" data-label={c.avgGoals}>{s.avgGoalsMet ?? '—'}</td>
        <td className="px-3 py-2" data-label={c.nps}>{s.nps.suppressed ? '—' : s.nps.score}</td>
      </>
    ) : (
      <td colSpan={3} className="px-3 py-2 text-xs text-gray-500">{c.hidden}</td>
    );

  const on = !!data?.setup?.campaignActive && data.setup.status === 'OPEN';

  return (
    <div className="space-y-6" data-testid="closure-report">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/analytics" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400">
            <ArrowLeft className="h-4 w-4" /> {c.back}
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">{c.title}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300">{c.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <PeriodSelect from={from} to={to} onChange={setPeriod} />
          <label className="text-sm">
            <span className="block text-gray-600 dark:text-gray-300">{c.from}</span>
            <input type="date" value={from} onChange={(e) => e.target.value && setPeriod({ from: e.target.value })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800" />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 dark:text-gray-300">{c.to}</span>
            <input type="date" value={to} onChange={(e) => e.target.value && setPeriod({ to: e.target.value })} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800" />
          </label>
        </div>
      </div>

      {failed && <LoadErrorCard onRetry={() => void load()} />}

      {!failed && data && <Card>
        <CardHeader>
          <CardTitle>{c.setupTitle}</CardTitle>
        </CardHeader>
        <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="closure-setup-state">{on ? c.setupOn : c.setupOff}</p>
        {!on && (
          <May permission="content.write"><Button className="mt-3" size="sm" loading={busy} onClick={setup} data-testid="closure-setup">
            {c.setupButton}
          </Button></May>
        )}
      </Card>}

      {!failed && data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              [c.ended, data.relations],
              [c.successes, data.successes],
              [c.responseRate, data.responseRatePct === null ? '—' : nf.rate(data.responseRatePct)],
              [c.medianLength, data.medianLengthDays === null ? '—' : c.days.replace('{n}', String(data.medianLengthDays))],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
                <p className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{value}</p>
              </div>
            ))}
          </div>

          {data.groups.length === 0 ? (
            <p className="text-sm text-gray-500" data-testid="closure-empty">{c.none}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
              <table className="stack-table min-w-full text-sm" data-testid="closure-table">
                <thead className="text-left text-xs text-gray-500 dark:text-gray-400">
                  <tr>
                    <SortTh sort={sort} by="outcome" className="px-3 py-2">{c.outcome}</SortTh>
                    <SortTh sort={sort} by="reason" className="px-3 py-2">{c.reason}</SortTh>
                    <SortTh sort={sort} by="relations" className="px-3 py-2">{c.relations}</SortTh>
                    <SortTh sort={sort} by="invited" className="px-3 py-2">{c.invited}</SortTh>
                    <SortTh sort={sort} by="responses" className="px-3 py-2">{c.responses}</SortTh>
                    <SortTh sort={sort} by="overall" className="px-3 py-2">{c.avgOverall}</SortTh>
                    <SortTh sort={sort} by="goals" className="px-3 py-2">{c.avgGoals}</SortTh>
                    <SortTh sort={sort} by="nps" className="px-3 py-2">{c.nps}</SortTh>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {groups.map((g) => (
                    <tr key={`${g.outcome}|${g.reasonCode ?? ''}`} data-testid={`closure-row-${g.outcome}-${g.reasonCode ?? 'none'}`}>
                      <td className="px-3 py-2">
                        <span className="font-medium text-gray-900 dark:text-gray-100">{c.outcomes[g.outcome]}</span>
                        <span className={`ml-2 text-xs ${g.success ? 'text-green-700 dark:text-green-400' : 'text-gray-500'}`} data-testid="closure-success">
                          {g.success ? c.success : c.notSuccess}
                        </span>
                        <details className="mt-1 text-xs" data-testid={`closure-pairs-${g.outcome}-${g.reasonCode ?? 'none'}`}>
                          <summary className="cursor-pointer text-blue-600 dark:text-blue-400">{c.showPairs}</summary>
                          <ul className="mt-1 space-y-0.5 text-gray-600 dark:text-gray-300">
                            {g.pairs.map((pair) => (
                              <li key={pair.id}>
                                <Link href={`/admin/candidates/${pair.mentee.id}`} className="text-blue-600 hover:underline">{pair.mentee.fullName}</Link> · {pair.mentor}
                              </li>
                            ))}
                          </ul>
                        </details>
                      </td>
                      <td className="px-3 py-2" data-label={c.reason}>{g.reasonCode ? (reasons[g.reasonCode] ?? g.reasonCode) : c.noReason}</td>
                      <td className="px-3 py-2" data-label={c.relations}>{g.relations}</td>
                      <td className="px-3 py-2" data-label={c.invited}>{g.invited}</td>
                      <td className="px-3 py-2" data-label={c.responses}>{g.responses ?? '—'}</td>
                      {scores(g.scores)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
