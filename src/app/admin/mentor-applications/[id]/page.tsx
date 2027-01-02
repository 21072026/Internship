'use client';

import { RecordTitle } from '@/components/RecordTitle';
import { useState, useEffect, useCallback } from 'react';
import { PromotionRelationsChoice, type OpenRelationSummary } from '@/components/PromotionRelationsChoice';
import type { PromotionChoice } from '@/lib/promotionRelationsRule';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { useT, useLocale } from '@/i18n/client';
import { FormAnswers, type AnsweredForm } from '@/components/forms/FormAnswersPanel';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/relativeTime';
import { isRejectReasonAmbiguous } from '@/lib/mentorApplicationRejectReason';
import { MentorScreeningPanel, type ScreeningFields } from '@/components/admin/MentorScreeningPanel';
import type { ScreeningItem } from '@/lib/mentorScreeningRule';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { RecordMissing } from '@/components/ui/RecordMissing';
import { loadJson } from '@/lib/loadJson';
import { EditableFields, May } from '@/lib/adminTierClient';
import { useRefusal } from '@/hooks/useRefusal';
import { sendRequest } from '@/lib/sendRequest';
import { recordChanged } from '@/lib/recordChange';

type Status = 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';

interface ApplicationDetail extends ScreeningFields {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  expertise: string[];
  experience: string | null;
  motivation: string | null;
  capacity: number | null;
  linkedinUrl: string | null;
  status: Status;
  consentAt: string | null;
  createdAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
  adminNote: string | null;
}

const STATUS_VARIANT: Record<string, 'warning' | 'info' | 'success' | 'danger'> = {
  PENDING: 'warning',
  UNDER_REVIEW: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
};

function Field({ label, value }: { label: string; value?: string | number | null }) {
  if (value === undefined || value === null || value === '') return null;
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-sm text-gray-900 dark:text-gray-100 whitespace-pre-line">{value}</p>
    </div>
  );
}

export default function MentorApplicationDetailPage() {
  const id = useParams().id as string;
  const t = useT();
  const refusal = useRefusal();
  const locale = useLocale();
  const a = t.mentorApplicationsAdmin;
  const toast = useToast();
  const [app, setApp] = useState<ApplicationDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [rejectReasonText, setRejectReasonText] = useState('');
  const [answeredForms, setAnsweredForms] = useState<AnsweredForm[]>([]);
  const [screeningRequired, setScreeningRequired] = useState<ScreeningItem[]>([]);
  // The applicant's own open mentee relations (#1506): approving promotes the
  // account, so the admin chooses what happens to them first.
  const [openRelations, setOpenRelations] = useState<OpenRelationSummary[]>([]);
  const [promotionChoice, setPromotionChoice] = useState<PromotionChoice | null>(null);

  const load = useCallback(async () => {
    const got = await loadJson<{ application?: ApplicationDetail; screeningRequired?: ScreeningItem[]; openRelations?: OpenRelationSummary[]; answeredForms?: AnsweredForm[] }>(`/api/mentor-applications/${id}`);
    setFailed(got.state === 'failed');
    if (got.state === 'ok') {
      const d = got.data;
      setApp(d.application ?? null);
      setScreeningRequired(d.screeningRequired ?? []);
      setAnsweredForms(d.answeredForms ?? []);
      setOpenRelations(Array.isArray(d.openRelations) ? d.openRelations : []);
      // The note has its own column: reading it back out of `rejectReason`
      // was the other half of the bug that overwrote the reason (#1806).
      setNote(d.application?.adminNote ?? '');
    }
    setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const statusLabel = (s: string) =>
    ({ PENDING: a.statusPending, UNDER_REVIEW: a.statusUnderReview, APPROVED: a.statusApproved, REJECTED: a.statusRejected } as Record<string, string>)[s] ?? s;

  const decide = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/mentor-applications/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (d.code === 'already_decided') toast(a.alreadyDecided, 'error');
        else if (d.code === 'role_conflict') toast(a.roleConflict, 'error');
        else if (d.code === 'promotion_choice_required') toast(t.promotionRelations.title, 'error');
        else if (d.code === 'screening_incomplete')
          toast(a.screening.incomplete.replace('{items}', (d.missing as ScreeningItem[]).map((i) => a.screening.items[i]).join(', ')), 'error');
        else toast(adminFailure(res, d, t, { fallback: a.actionError }), 'error');
        await load();
        recordChanged();
        return;
      }
      await load();
      recordChanged();
      if (body.action === 'review') toast(a.reviewStarted);
      else if (body.action === 'approve') {
        toast(a.approvedToast);
        toast(d.accountAction === 'promoted' ? a.accountPromoted : a.accountInvited);
      } else if (body.action === 'reject') toast(a.rejectedToast);
    } catch {
      toast(a.actionError, 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveNote = async () => {
    setSavingNote(true);
    try {
      const res = await sendRequest(`/api/mentor-applications/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'note', note }),
      });
      if (!res.ok) return toast(await refusal(res, a.noteSaveError), 'error');
      toast(a.noteSaved);
    } finally {
      setSavingNote(false);
    }
  };

  if (loading) return <p className="text-gray-400 py-12 text-center">…</p>;
  if (failed && !app) return <LoadErrorCard onRetry={() => void load()} />;
  if (!app) return <RecordMissing list="/admin/mentor-applications" />;

  const decidable = app.status === 'PENDING' || app.status === 'UNDER_REVIEW';
  // Decided before notes and reasons had separate columns? Then this text is
  // either the reason or the note that overwrote it, and nothing can tell them
  // apart — see src/lib/mentorApplicationRejectReason.ts.
  const reasonAmbiguous = isRejectReasonAmbiguous(app.status, app.decidedAt);

  return (
    <div>
      <Link href="/admin/mentor-applications" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 mb-4">
        <ArrowLeft className="h-4 w-4" /> {a.backToList}
      </Link>

      <div className="flex items-start justify-between gap-3 mb-6">
        <div>
          <RecordTitle name={app.fullName} />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{app.fullName}</h1>
          <p className="text-gray-500 mt-1">{a.appliedOn.replace('{date}', formatDate(app.createdAt, locale))}</p>
        </div>
        <Badge variant={STATUS_VARIANT[app.status] ?? 'default'}>{statusLabel(app.status)}</Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader><CardTitle>{a.contactSection}</CardTitle></CardHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={t.applyMentor.email} value={app.email} />
              <Field label={a.phoneLabel} value={app.phone} />
              <Field label={a.linkedinLabel} value={app.linkedinUrl} />
              <Field label={a.capacitySection} value={app.capacity} />
            </div>
          </Card>

          <Card>
            <CardHeader><CardTitle>{a.skillsSection}</CardTitle></CardHeader>
            {app.expertise && app.expertise.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {app.expertise.map((s) => (
                  <span key={s} className="inline-flex rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-2.5 py-1 text-xs">
                    {s}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-400">{a.noSkills}</p>
            )}
          </Card>

          <Card>
            <CardHeader><CardTitle>{a.experienceSection}</CardTitle></CardHeader>
            <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line">{app.experience || '—'}</p>
          </Card>

          <Card>
            <CardHeader><CardTitle>{a.motivationSection}</CardTitle></CardHeader>
            <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line">{app.motivation || '—'}</p>
          </Card>

          <FormAnswers forms={answeredForms} />

          <Card>
            <CardHeader><CardTitle>{a.consentSection}</CardTitle></CardHeader>
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {app.consentAt ? a.consentedOn.replace('{date}', formatDate(app.consentAt, locale)) : a.noConsent}
            </p>
          </Card>

          {/* Only shown for a REJECTED application. A non-rejected row can
              still carry a value here from before #1806 — that is a note the
              old code mis-filed, not a decision, and labelling it as one would
              be worse than not showing it. The backfill copies those into
              adminNote instead.

              A REJECTED row decided before the split is ambiguous in the other
              direction: the text may be the reason, or the note that destroyed
              it. Those rows are shown under a label that does not decide which
              (isRejectReasonAmbiguous) — the CRM must not assert that a private
              note was why somebody was turned down. */}
          {app.status === 'REJECTED' && app.rejectReason ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {reasonAmbiguous ? a.rejectReasonRecordedUnverified : a.rejectReasonRecorded}
                </CardTitle>
              </CardHeader>
              <p className="text-xs text-gray-500 mb-2" data-testid="mentor-application-reject-reason-hint">
                {reasonAmbiguous ? a.rejectReasonRecordedUnverifiedHint : a.rejectReasonRecordedHint}
              </p>
              <p
                className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line"
                data-testid="mentor-application-recorded-reject-reason"
              >
                {app.rejectReason}
              </p>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <May permission="user.write"><Card data-testid="mentor-application-actions">
            <CardHeader><CardTitle>{a.approve} / {a.reject}</CardTitle></CardHeader>
            <div className="space-y-3">
              <Button
                variant="outline"
                className="w-full"
                disabled={app.status !== 'PENDING'}
                loading={busy}
                onClick={() => decide({ action: 'review' })}
              >
                {a.takeUnderReview}
              </Button>
              {decidable && openRelations.length > 0 && (
                <PromotionRelationsChoice
                  relations={openRelations}
                  choice={promotionChoice}
                  onChoice={setPromotionChoice}
                  testIdPrefix="mentor-application-promotion"
                />
              )}
              <Button
                className="w-full"
                disabled={!decidable || (openRelations.length > 0 && !promotionChoice)}
                loading={busy}
                onClick={() => decide({ action: 'approve', ...(promotionChoice ? { promotionChoice } : {}) })}
                data-testid="mentor-application-approve"
              >
                {a.approve}
              </Button>
              <div className="border-t border-gray-100 dark:border-gray-800 pt-3">
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">{a.rejectReasonLabel}</label>
                <Textarea
                  rows={2}
                  maxLength={2000}
                  value={rejectReasonText}
                  onChange={(e) => setRejectReasonText(e.target.value)}
                  disabled={!decidable}
                  aria-label={a.rejectReasonHint}
                  placeholder={a.rejectReasonHint}
                  data-testid="mentor-application-reject-reason"
                />
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full mt-2"
                  disabled={!decidable || !rejectReasonText.trim()}
                  loading={busy}
                  onClick={() => decide({ action: 'reject', reason: rejectReasonText.trim() })}
                  data-testid="mentor-application-reject"
                >
                  {a.reject}
                </Button>
              </div>
            </div>
          </Card></May>

          <MentorScreeningPanel applicationId={app.id} initial={app} required={screeningRequired} />

          <Card>
            <CardHeader>
              <CardTitle>
                <span className="inline-flex items-center gap-2">
                  {a.noteLabel}
                  <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                    {a.internalBadge}
                  </span>
                </span>
              </CardTitle>
            </CardHeader>
            <p className="text-xs text-gray-500 mb-2">{a.noteHint}</p>
            <EditableFields permission="user.write"><Textarea aria-label={a.noteLabel} rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} data-testid="mentor-application-note" /></EditableFields>
            <May permission="user.write"><Button variant="outline" size="sm" className="mt-2" loading={savingNote} onClick={saveNote}>
              {a.saveNote}
            </Button></May>
          </Card>
        </div>
      </div>
    </div>
  );
}
