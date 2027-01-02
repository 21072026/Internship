'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { NoMatches } from '@/components/ui/NoMatches';
import { RecordMissing } from '@/components/ui/RecordMissing';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useLongList } from '@/components/ui/ShortList';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { useLocale, useT } from '@/i18n/client';
import { May } from '@/lib/adminTierClient';
import { answerCounts, answerFilter, answerText, isNoAnswer, localized, questionText } from '@/lib/forms/answerRule';
import type { AnswersOverview } from '@/lib/forms/answersOverview';
import { interpolate } from '@/lib/interpolate';
import { peopleAnswering } from '@/lib/reports/formAnswersSheet';
import { useListState } from '@/lib/useListState';
import { usePanelData } from '@/lib/usePanelData';

// What everybody answered to one form: a bar per possible answer, which filters
// the people under it, and the same people as a file.

export default function FormAnswersPage() {
  const id = useParams().id as string;
  const t = useT();
  const F = t.formsAdmin;
  const locale = useLocale();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const toast = useToast();
  const [reminding, setReminding] = useState(false);
  const { data, failed, closed, reload } = usePanelData<AnswersOverview & { owing: number }>(`/api/admin/forms/${id}/answers`);
  const { values, set } = useListState({ answer: '', search: '' });
  const search = values.search.trim();
  const people = peopleAnswering(data?.people ?? [], { answer: values.answer, search });
  const list = useLongList(people, { testId: 'form-answers-more' });
  const filtered = !!(values.answer || search);
  useFilterAnnouncement(data && filtered ? resultCountMessage(t.a11y, people.length) : null);

  if (closed) return <RecordMissing list="/admin/forms" />;
  if (failed && !data) return <LoadErrorCard onRetry={reload} />;
  const questions = data?.questions ?? [];

  const remind = async () => {
    if (!(await confirm({ message: interpolate(F.remindConfirm, { n: data?.owing ?? 0 }), confirmLabel: F.remind }))) return;
    setReminding(true);
    try {
      const res = await write(`/api/admin/forms/${id}/remind`, { method: 'POST' });
      if (!res.ok) return;
      const { reminded } = await res.json();
      toast(reminded ? interpolate(F.reminded, { n: reminded }) : F.remindedNobody);
    } finally {
      setReminding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/admin/forms/${id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200">
          <ArrowLeft className="h-4 w-4" aria-hidden /> {data ? localized(data.form.title, locale) || data.form.key : F.back}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{F.answers}</h1>
            <p className="mt-1 text-gray-500">{F.answersSubtitle}</p>
          </div>
          {data && data.people.length > 0 && (
            <ExportCsvLink dataset="form-answers" qs={new URLSearchParams({ form: id, ...(values.answer && { answer: values.answer }), ...(search && { search }) }).toString()} />
          )}
        </div>
      </div>

      {data && data.owing > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-200" data-testid="form-owing">
          {interpolate(F.waiting, { n: data.owing })}
          <May permission="content.write"><Button type="button" size="sm" variant="outline" loading={reminding} onClick={() => void remind()} data-testid="form-remind">{F.remind}</Button></May>
        </div>
      )}

      {!data ? <Card><SkeletonRows rows={4} /></Card> : data.people.length === 0 ? (
        <Card><p className="py-8 text-center text-gray-500" data-testid="form-answers-none">{F.answersNone}</p></Card>
      ) : (
        <>
          <section aria-label={F.questions} className="grid gap-4 md:grid-cols-2">
            {questions.map((q) => {
              const given = data.people.map((p) => p.answers[q.key]).filter((v) => !isNoAnswer(v));
              const counts = answerCounts(q, given);
              const most = Math.max(1, ...(counts ?? []).map((c) => c.count));
              return (
                <Card key={q.key} data-testid={`form-question-${q.key}`}>
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <h2 className="font-medium text-gray-900 dark:text-gray-100">{questionText(q, locale)}</h2>
                    {q.retired && <Badge variant="default">{F.noLonger}</Badge>}
                  </div>
                  {counts ? (
                    <ul className="space-y-1">
                      {counts.map((c) => {
                        const on = values.answer === answerFilter(q.key, c.value);
                        const label = answerText(q, q.type === 'BOOLEAN' ? c.value === 'true' : c.value, locale, t.surveyRespond);
                        return (
                          <li key={c.value}>
                            <button
                              type="button"
                              aria-pressed={on}
                              disabled={c.count === 0 && !on}
                              onClick={() => set({ answer: on ? '' : answerFilter(q.key, c.value) })}
                              className={`flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left text-sm enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-800 ${on ? 'ring-2 ring-blue-500' : ''}`}
                              data-testid={`form-count-${q.key}-${c.value}`}
                            >
                              <span className="w-2/5 shrink-0 truncate text-gray-700 dark:text-gray-200" title={label}>{label}</span>
                              <span className="h-3 flex-1 rounded bg-gray-100 dark:bg-gray-800" aria-hidden="true">
                                <span className="block h-3 rounded bg-blue-500" style={{ width: `${(c.count / most) * 100}%` }} />
                              </span>
                              <span className="w-10 shrink-0 text-right tabular-nums text-gray-700 dark:text-gray-200">{c.count}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-500">{interpolate(F.freeAnswers, { n: given.length })}</p>
                  )}
                </Card>
              );
            })}
          </section>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <CardTitle>{F.people} ({people.length})</CardTitle>
                <input type="search" value={values.search} onChange={(e) => set({ search: e.target.value })} aria-label={t.common.searchPerson} placeholder={t.common.searchPerson} data-testid="form-answers-search" className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-56" />
              </div>
            </CardHeader>
            {people.length === 0 ? <NoMatches onClear={() => set({ answer: '', search: '' })} /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="form-answers-table">
                  <thead>
                    <tr className="border-b border-gray-100 text-left text-gray-500">
                      <th className="py-2 pr-4">{F.person}</th>
                      <th className="py-2 pr-4">{F.answeredAt}</th>
                      {questions.map((q) => <th key={q.key} className="max-w-48 truncate py-2 pr-4" title={questionText(q, locale)}>{questionText(q, locale)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {list.shown.map((p) => (
                      <tr key={p.id} className="border-b border-gray-50 last:border-0" data-testid={`form-answers-row-${p.id}`}>
                        <td className="whitespace-nowrap py-2 pr-4 font-medium">
                          <PersonHoverCard personId={p.id} role={p.role}><Link href={`/admin/${p.role === 'MENTOR' ? 'mentors' : 'candidates'}/${p.id}`} className="text-blue-600 hover:underline">{p.fullName}</Link></PersonHoverCard>
                        </td>
                        <td className="whitespace-nowrap py-2 pr-4 text-gray-500"><RelativeTime date={p.answeredAt} /></td>
                        {questions.map((q) => {
                          const text = answerText(q, p.answers[q.key], locale, t.surveyRespond);
                          return <td key={q.key} className="max-w-48 truncate py-2 pr-4 text-gray-700 dark:text-gray-200" title={text || undefined}>{text || '—'}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {list.more}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
