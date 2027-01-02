'use client';

import { RecordTitle } from '@/components/RecordTitle';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { PageLoading } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, BarChart3, BellRing, Lock } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { loadJson } from '@/lib/loadJson';
import { RecordMissing } from '@/components/ui/RecordMissing';
import { useLocale, useT } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import type { SurveyCompletion } from '@/lib/surveyCompletion';
import { interpolate } from '@/lib/interpolate';
import { May } from '@/lib/adminTierClient';
import { useRefusal } from '@/hooks/useRefusal';
import { sendRequest } from '@/lib/sendRequest';
import { ShownError, shownMessage } from '@/lib/apiFailure';

// A survey's completion console (#1889): who still owes an answer, and the
// nudge. What the server leaves out stays out — an anonymous survey's payload
// carries no people, so this screen has none to draw (src/lib/surveyCompletion.ts).

type Wire = Omit<SurveyCompletion, 'pending'> & {
  pending: { invitationId: string; name: string | null; email: string; remindersSent: number; lastRemindedAt: string | null; cannotRemind: string | null }[] | null;
};

export default function SurveyCompletionPage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const refusal = useRefusal();
  const c = t.surveyCompletion;
  const r = t.surveyResults;
  const locale = useLocale();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const got = await loadJson<{ completion: Wire }>(`/api/admin/surveys/${id}/completion`);
    setFailed(got.state === 'failed');
    setMissing(got.state === 'closed');
    if (got.state === 'ok') setData(got.data.completion);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const remind = async (invitationIds?: string[]) => {
    // Everybody at once, out of the few reminders each person ever gets.
    if (!invitationIds) {
      const n = data?.pending ? data.pending.filter((p) => !p.cannotRemind).length : pendingTotal;
      if (!(await confirm({ message: interpolate(c.remindAllConfirm, { n }), confirmLabel: c.remind }))) return;
    }
    setBusy(invitationIds?.[0] ?? 'all');
    try {
      const res = await sendRequest(`/api/admin/surveys/${id}/remind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invitationIds ? { invitationIds } : {}),
      });
      if (!res.ok) throw new ShownError(await refusal(res, t.common.error));
      const { result } = await res.json();
      toast(interpolate(c.sent, { n: result.sent }));
      await load();
    } catch (err) {
      toast(shownMessage(err, t.common.error), 'error');
    } finally {
      setBusy('');
    }
  };

  const reason = (why: string) => (c as Record<string, string>)[`why_${why}`] ?? why;
  const pendingTotal = data ? data.pendingByReminders.reduce((a, b) => a + b, 0) : 0;
  const answeredPct = data && data.rate !== null ? data.rate : null;

  if (missing) return <RecordMissing list="/admin/surveys" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/admin/surveys" className="inline-flex min-h-[44px] items-center gap-1 text-sm text-blue-600 dark:text-blue-400">
          <ArrowLeft className="h-4 w-4" /> {r.back}
        </Link>
        <Link href={`/admin/surveys/${id}/results`} className="inline-flex min-h-[44px] items-center gap-1 text-sm text-blue-600 dark:text-blue-400" data-testid="completion-results-link">
          <BarChart3 className="h-4 w-4" /> {r.viewResults}
        </Link>
      </div>
      {failed && <LoadErrorCard onRetry={() => void load()} testId="survey-completion-load-error" />}
      {!data && !failed && <PageLoading label={t.common.loading} />}
      {data && (
        <>
          <div>
            <RecordTitle name={data.survey.title} />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">{data.survey.title || c.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-500">
              <Badge variant="purple">{(r as Record<string, string>)[`anonymity_${data.survey.anonymity}`]}</Badge>
              <span>{c.title}</span>
            </div>
          </div>

          <Card data-testid="completion-progress">
            <p className="text-sm text-gray-600 dark:text-gray-300">{interpolate(c.invited, { n: data.invited })}</p>
            {answeredPct !== null ? (
              <>
                <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100" data-testid="completion-rate">
                  {interpolate(c.answeredOf, { responded: data.responded ?? 0, invited: data.invited, rate: answeredPct })}
                </p>
                <div className="mt-3 h-3 overflow-hidden rounded bg-gray-100 dark:bg-gray-800" aria-hidden="true">
                  <span className="block h-3 bg-green-500" style={{ width: `${answeredPct}%` }} />
                </div>
              </>
            ) : (
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300" data-testid="completion-below-floor">{interpolate(c.belowFloor, { floor: data.floor })}</p>
            )}
            <h2 className="mt-4 text-sm font-medium text-gray-700 dark:text-gray-200">{c.byReminders}</h2>
            <ul className="mt-1 flex flex-wrap gap-2 text-sm" data-testid="completion-by-reminders">
              {data.pendingByReminders.map((count, k) => (
                <li key={k} className="rounded-lg border border-gray-200 px-2 py-1 dark:border-gray-700">
                  {interpolate(c.reminderBucket, { k, max: data.maxReminders })}: <span className="font-medium">{count}</span>
                </li>
              ))}
            </ul>
            {pendingTotal > 0 && (
              <May permission="content.write"><Button className="mt-4" variant="outline" onClick={() => remind()} loading={busy === 'all'} disabled={!!busy} data-testid="remind-all">
                <BellRing className="mr-1 h-4 w-4" /> {c.remindAll}
              </Button></May>
            )}
            <p className="mt-2 text-xs text-gray-500">{interpolate(c.capNote, { max: data.maxReminders })}</p>
          </Card>

          {data.pending === null ? (
            <Card data-testid="completion-anonymous">
              <p className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200"><Lock className="mt-0.5 h-4 w-4 shrink-0" /> {c.anonymousBanner}</p>
            </Card>
          ) : (
            <Card>
              <h2 className="mb-3 font-semibold text-gray-900 dark:text-gray-100">{c.pendingTitle}</h2>
              {data.pending.length === 0 ? (
                <p className="text-sm text-gray-500">{c.pendingEmpty}</p>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-800" data-testid="completion-pending">
                  {data.pending.map((p) => (
                    <li key={p.invitationId} className="flex flex-wrap items-center gap-3 py-2" data-testid={`pending-${p.invitationId}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-gray-900 dark:text-gray-100">{p.name ?? p.email}</p>
                        <p className="text-xs text-gray-500">
                          {interpolate(c.reminderState, { n: p.remindersSent, max: data.maxReminders })}
                          {p.lastRemindedAt && ` · ${interpolate(c.lastReminded, { date: formatDate(p.lastRemindedAt, locale) })}`}
                        </p>
                      </div>
                      {p.cannotRemind ? (
                        <span className="text-xs text-gray-500" data-testid={`cannot-remind-${p.invitationId}`}>{reason(p.cannotRemind)}</span>
                      ) : (
                        <May permission="content.write"><Button size="sm" variant="outline" onClick={() => remind([p.invitationId])} loading={busy === p.invitationId} disabled={!!busy} data-testid={`remind-${p.invitationId}`}>
                          {c.remind}
                        </Button></May>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
