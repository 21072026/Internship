'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { NotebookPen, Printer } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useLocale, useT } from '@/i18n/client';
import { sendRequest } from '@/lib/sendRequest';
import { apiFailure } from '@/lib/apiFailure';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useToast } from '@/components/ui/Toast';

type ReportStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'CHANGES_REQUESTED';
interface Report { id: string; weekStart: string; summary: string; hoursSpent: number | null; blockers: string | null; status: ReportStatus; mentorComment: string | null }

interface ReportsAnswer { reports: Report[]; page: number; hasMore: boolean; currentWeekStart: string }

const MAX_HOURS = 168;

const badgeVariant: Record<ReportStatus, 'info' | 'success' | 'warning' | 'purple'> = {
  DRAFT: 'info', SUBMITTED: 'purple', APPROVED: 'success', CHANGES_REQUESTED: 'warning',
};

// `readOnly` is not cosmetic here: POST /api/weekly-reports already answers 409
// `inactive_relation` for a mentorship that is not ACTIVE, so on an archive
// (#1408) an open compose form could only ever produce an error. The diary
// itself stays readable.
export function WeeklyReportsPanel({
  relationId,
  mode,
  readOnly = false,
}: {
  relationId: string;
  mode: 'mentee' | 'mentor';
  readOnly?: boolean;
}) {
  const tt = useT();
  const t = tt.weeklyReports;
  const locale = useLocale();
  const toast = useToast();
  const [reports, setReports] = useState<Report[]>([]);
  const [currentWeekStart, setCurrentWeekStart] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  // Which button is at work: 'DRAFT' / 'SUBMITTED' of the form, or
  // '<report id>:<status>' of a review. The others wait, but do not spin.
  const [busy, setBusy] = useState<string | null>(null);
  // Said next to the button that was pressed: the form's own line (`form`), or
  // the line of the report under review (its id) (#4198).
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Whether the FIRST page could not be read, or a later one.
  const [failed, setFailed] = useState<'first' | 'more' | null>(null);
  const [form, setForm] = useState({ summary: '', hoursSpent: '', blockers: '' });
  const [comments, setComments] = useState<Record<string, string>>({});

  const load = useCallback(async (pageToLoad = 1, append = false) => {
    if (append) setLoadingMore(true);
    setFailed(null);
    const got = await loadJson<ReportsAnswer>(`/api/weekly-reports?relationId=${encodeURIComponent(relationId)}&page=${pageToLoad}&pageSize=20`);
    setLoading(false);
    setLoadingMore(false);
    if (got.state !== 'ok') {
      if (got.state === 'failed') setFailed(append ? 'more' : 'first');
      return;
    }
    const data = got.data;
    setReports((previous) => append
      ? [...previous, ...data.reports.filter((report) => !previous.some((item) => item.id === report.id))]
      : data.reports);
    setPage(data.page);
    setHasMore(data.hasMore);
    if (append) return;
    setCurrentWeekStart(data.currentWeekStart.slice(0, 10));
    const current = data.reports.find((report) => report.weekStart.slice(0, 10) === data.currentWeekStart.slice(0, 10));
    if (current) setForm({ summary: current.summary, hoursSpent: current.hoursSpent?.toString() ?? '', blockers: current.blockers ?? '' });
  }, [relationId]);

  useEffect(() => { void load(); }, [load]);
  const current = reports.find((report) => report.weekStart.slice(0, 10) === currentWeekStart);
  const editable = !readOnly && (!current || current.status === 'DRAFT' || current.status === 'CHANGES_REQUESTED');
  // The mentee view lifts the current week out of the history into the compose
  // section — but on an archive there is no compose section, so a report filed
  // in the week the mentorship ended would otherwise be invisible.
  const historyReports = mode === 'mentee' && !readOnly ? reports.filter((report) => report.id !== current?.id) : reports;

  const setError = (key: string, message: string) => setErrors((previous) => ({ ...previous, [key]: message }));

  // The saved report replaces its own row. Reading page 1 again would fold up
  // every older page the reader had opened.
  async function send(key: string, busyKey: string, url: string, method: 'POST' | 'PATCH', body: unknown): Promise<Report | null> {
    setBusy(busyKey);
    setError(key, '');
    const response = await sendRequest(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await response.json().catch(() => null);
    setBusy(null);
    if (!response.ok) {
      setError(key, apiFailure(response, answer, tt, { codes: t.errors, fallback: t.error }));
      return null;
    }
    const saved = answer.report as Report;
    setReports((previous) => previous.some((item) => item.id === saved.id)
      ? previous.map((item) => (item.id === saved.id ? saved : item))
      : [saved, ...previous]);
    return saved;
  }

  async function save(status: 'DRAFT' | 'SUBMITTED') {
    const hoursSpent = form.hoursSpent === '' ? null : Number(form.hoursSpent);
    if (hoursSpent !== null && !(Number.isInteger(hoursSpent) && hoursSpent >= 0 && hoursSpent <= MAX_HOURS)) return setError('form', t.errors.hours_range);
    if (status === 'SUBMITTED' && !form.summary.trim()) return setError('form', t.errors.summary_required);
    const payload = { summary: form.summary, hoursSpent, blockers: form.blockers || null, ...(status === 'SUBMITTED' ? { status } : {}) };
    const saved = current
      ? await send('form', status, `/api/weekly-reports/${current.id}`, 'PATCH', payload)
      : await send('form', status, '/api/weekly-reports', 'POST', { relationId, status, ...payload });
    if (!saved) return;
    // A page left open over the week's end creates the report of the NEW week.
    setCurrentWeekStart(saved.weekStart.slice(0, 10));
    toast(t.saved);
  }

  async function review(report: Report, status: 'APPROVED' | 'CHANGES_REQUESTED') {
    const comment = comments[report.id]?.trim() ?? '';
    if (status === 'CHANGES_REQUESTED' && !comment) return setError(report.id, t.errors.mentor_comment_required);
    if (await send(report.id, `${report.id}:${status}`, `/api/weekly-reports/${report.id}`, 'PATCH', { status, mentorComment: comment || null })) toast(t.reviewed);
  }

  const date = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
  if (loading) return <Card data-testid="weekly-reports-panel"><p className="text-sm text-gray-500 dark:text-gray-400">{t.loading}</p></Card>;

  return (
    <Card data-testid="weekly-reports-panel">
      <CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle>{t.title}</CardTitle><Link href={`/weekly-reports/print?relationId=${encodeURIComponent(relationId)}`} className="inline-flex items-center gap-1.5 text-sm text-blue-600 dark:text-blue-400 hover:underline"><Printer className="h-4 w-4" />{t.printDiary}</Link></div></CardHeader>
      {mode === 'mentee' && !readOnly && failed !== 'first' && (
        <section className="mb-6 space-y-3" data-testid="current-weekly-report">
          <h3 className="font-medium text-gray-900 dark:text-gray-100">{t.current}</h3>
          {current?.mentorComment && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><strong>{t.mentorComment}:</strong> {current.mentorComment}</p>}
          <div><label htmlFor="weekly-reports-panel-summary" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{t.summary}</label><Textarea id="weekly-reports-panel-summary" data-testid="weekly-report-summary" value={form.summary} disabled={!editable} onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))} placeholder={t.summaryPlaceholder} maxLength={TEXT_LIMITS.weeklyReportSummary} showCounter rows={5} /></div>
          <Input data-testid="weekly-report-hours" label={t.hours} type="number" min="0" max={MAX_HOURS} step="1" value={form.hoursSpent} disabled={!editable} onChange={(e) => setForm((p) => ({ ...p, hoursSpent: e.target.value }))} />
          <div><label htmlFor="weekly-reports-panel-blockers" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{t.blockers}</label><Textarea id="weekly-reports-panel-blockers" data-testid="weekly-report-blockers" value={form.blockers} disabled={!editable} onChange={(e) => setForm((p) => ({ ...p, blockers: e.target.value }))} placeholder={t.blockersPlaceholder} maxLength={TEXT_LIMITS.weeklyReportBlockers} showCounter rows={3} /></div>
          {errors.form && <p role="alert" data-testid="weekly-report-form-error" className="text-sm text-red-600 dark:text-red-400">{errors.form}</p>}
          {editable && <div className="flex flex-wrap gap-2"><Button data-testid="weekly-report-save-draft" variant="outline" loading={busy === 'DRAFT'} disabled={busy !== null} onClick={() => void save('DRAFT')}>{t.saveDraft}</Button><Button data-testid="weekly-report-submit" loading={busy === 'SUBMITTED'} disabled={busy !== null} onClick={() => void save('SUBMITTED')}>{t.submit}</Button></div>}
          {current && <Badge variant={badgeVariant[current.status]}>{t.status[current.status]}</Badge>}
        </section>
      )}
      <section className="space-y-3">
        <h3 className="font-medium text-gray-900 dark:text-gray-100">{t.history}</h3>
        {failed === 'first' && <LoadErrorLine onRetry={() => void load()} testId="weekly-reports-load-error" />}
        {historyReports.length === 0 && !failed && (
          <EmptyState
            testId="weekly-reports"
            size="sm"
            icon={NotebookPen}
            role={mode === 'mentee' ? 'MENTEE' : 'MENTOR'}
            title={tt.emptyStates.weeklyReports.title}
            byRole={{
              MENTEE: { body: tt.emptyStates.weeklyReports.menteeBody },
              MENTOR: { body: tt.emptyStates.weeklyReports.mentorBody },
            }}
          />
        )}
        {historyReports.map((report) => (
          <article key={report.id} className="rounded-xl border border-gray-200 p-4 dark:border-gray-700" data-testid="weekly-report-row">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 className="font-medium text-gray-900 dark:text-gray-100">{t.weekOf.replace('{date}', date(report.weekStart))}</h4><Badge variant={badgeVariant[report.status]}>{t.status[report.status]}</Badge></div>
            <p className="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-300">{report.summary}</p>
            {report.hoursSpent !== null && <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t.hours}: {report.hoursSpent}</p>}
            {report.blockers && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-500 dark:text-gray-400"><strong>{t.blockers}:</strong> {report.blockers}</p>}
            {report.mentorComment && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-500 dark:text-gray-400"><strong>{t.mentorComment}:</strong> {report.mentorComment}</p>}
            {mode === 'mentor' && !readOnly && report.status === 'SUBMITTED' && <div className="mt-4 space-y-2"><Textarea aria-label={t.mentorComment} value={comments[report.id] || ''} onChange={(e) => setComments((p) => ({ ...p, [report.id]: e.target.value }))} placeholder={t.commentPlaceholder} maxLength={TEXT_LIMITS.weeklyReportMentorComment} showCounter rows={3} />{errors[report.id] && <p role="alert" data-testid="weekly-report-review-error" className="text-sm text-red-600 dark:text-red-400">{errors[report.id]}</p>}<div className="flex flex-wrap gap-2"><Button size="sm" loading={busy === `${report.id}:APPROVED`} disabled={busy !== null} onClick={() => void review(report, 'APPROVED')}>{t.approve}</Button><Button size="sm" variant="outline" loading={busy === `${report.id}:CHANGES_REQUESTED`} disabled={busy !== null} onClick={() => void review(report, 'CHANGES_REQUESTED')}>{t.requestChanges}</Button></div></div>}
          </article>
        ))}
        {failed === 'more' && <LoadErrorLine onRetry={() => void load(page + 1, true)} testId="weekly-reports-load-error" />}
        {hasMore && failed !== 'more' && <Button data-testid="weekly-reports-load-more" variant="outline" loading={loadingMore} onClick={() => void load(page + 1, true)}>{t.loadMore}</Button>}
      </section>
    </Card>
  );
}
