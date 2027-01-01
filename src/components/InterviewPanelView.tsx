'use client';

// One interview panel: your own scorecard, and — only once the panel is done —
// everyone else's side by side with the divergence the calibration conversation
// should start from (#824).
//
// Everything gated here is ALSO gated on the server. This component never
// receives another interviewer's scores until it is allowed to, so hiding is
// not what protects them; the API is (#740 is the reason that sentence is in
// this file).

import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Textarea';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CheckCircle2, Circle, Lock, TriangleAlert, UserRoundX } from 'lucide-react';
import { useT, useLocale } from '@/i18n/client';
import { formatDateTime } from '@/lib/relativeTime';
import { useCriterionLabel } from '@/lib/evaluationCriteriaClient';
import { DIVERGENCE_THRESHOLD, type CriterionDivergence } from '@/lib/interviewPanel';
import type { ResolvedCriterion } from '@/lib/evaluation';
import { DISPOSITION_CODES } from '@/lib/applications';
import { INTERVIEW_OUTCOMES, type InterviewOutcome } from '@/lib/interviewOutcome';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useSave } from '@/lib/useSave';
import { loadJson } from '@/lib/loadJson';
import { InterviewPanelEdit } from '@/components/InterviewPanelEdit';
import { MissingRecord } from '@/components/MissingRecord';
import { useToast } from '@/components/ui/Toast';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

interface PanelData {
  panel: {
    id: string;
    title: string | null;
    subjectName: string | null;
    // Blind review (#819): the identity is withheld server-side until this
    // viewer has submitted their own scorecard.
    blind: boolean;
    blindLabel: string | null;
    scheduledAt: string | null;
    closedAt: string | null;
    complete: boolean;
    canClose: boolean;
    canRemind: boolean;
    calledOff: boolean;
    // #1893 — the owner or an admin can put a panel closed too early back to
    // collecting. The route re-checks both, and the blind gate is recomputed on
    // every read, so reopening cannot reveal anything.
    canReopen: boolean;
    canEdit: boolean;
    // The decision a closed panel produced (#1846), and whether this viewer may record it.
    outcome: string | null;
    outcomeAt: string | null;
    meetingId: string | null;
    canDecide: boolean;
  };
  applications: { id: string; stage: string; requisition: { title: string }; company: { name: string } }[];
  criteria: ResolvedCriterion[];
  roster: { userId: string; name: string | null; submittedAt: string | null; isMe: boolean }[];
  own: { scores: Record<string, number>; comment: string | null; submittedAt: string | null } | null;
  revealed: boolean;
  scorecards: { authorId: string; authorName: string | null; scores: Record<string, number>; comment: string | null }[];
  divergence: CriterionDivergence[];
  average: number | null;
}

type PanelText = ReturnType<typeof useT>['interviewPanel'];

function outcomeLabel(text: PanelText, decision: string): string {
  switch (decision) {
    case 'ADVANCE': return text.outcomeAdvance;
    case 'OFFER': return text.outcomeOffer;
    case 'REJECT': return text.outcomeReject;
    default: return decision;
  }
}

// What happens next for the candidate's application, recorded once the panel
// is closed (#1846). The server decides the legal move, requires a reason on a
// rejection and moves the pipeline only on the explicit checkbox; the company
// is told the decision and nothing from the scorecards.
function OutcomeCard({ panelId, panel, applications, text, dispositionText, onDone }: {
  panelId: string;
  panel: PanelData['panel'];
  applications: PanelData['applications'];
  text: PanelText;
  dispositionText: Record<string, string>;
  onDone: () => Promise<void>;
}) {
  const t = useT();
  const [applicationId, setApplicationId] = useState(applications[0]?.id ?? '');
  const [decision, setDecision] = useState<InterviewOutcome>('ADVANCE');
  const [dispositionCode, setDispositionCode] = useState('');
  const [note, setNote] = useState('');
  const [advancePipeline, setAdvancePipeline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  if (panel.outcome) {
    return (
      <Card className="mb-4" data-testid="panel-outcome">
        <CardHeader><CardTitle>{text.outcomeTitle}</CardTitle></CardHeader>
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100" data-testid="panel-outcome-recorded">
          {text.outcomeRecorded.replace('{decision}', outcomeLabel(text, panel.outcome))}
        </p>
        {notice && <p role="status" className="mt-2 text-sm text-gray-600 dark:text-gray-300">{notice}</p>}
      </Card>
    );
  }
  if (!panel.canDecide) return null;
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await sendRequest(`/api/interview-panels/${panelId}/outcome`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          applicationId,
          ...(decision === 'REJECT' && dispositionCode ? { dispositionCode } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(advancePipeline ? { advancePipeline: true } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(apiFailure(res, body, t)); return; }
      if (body.pipeline) {
        setNotice(body.pipeline.moved ? text.outcomePipelineMoved.replace('{stage}', body.pipeline.toLabel ?? body.pipeline.to ?? '') : text.outcomePipelineSkipped.replace('{reason}', (text.outcomePipelineReasons as Record<string, string>)[body.pipeline.reason] ?? text.outcomePipelineReasons.changed_meanwhile));
      }
      await onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mb-4" data-testid="panel-outcome">
      <CardHeader><CardTitle>{text.outcomeTitle}</CardTitle></CardHeader>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">{text.outcomeHint}</p>
      {applications.length === 0 ? (
        <p className="text-sm text-amber-700 dark:text-amber-300" data-testid="panel-outcome-no-application">{text.outcomeNoApplication}</p>
      ) : (
        <div className="space-y-3">
          <Select
            label={text.outcomeApplication}
            value={applicationId}
            onChange={(e) => setApplicationId(e.target.value)}
            options={applications.map((a) => ({ value: a.id, label: `${a.requisition.title} · ${a.company.name} · ${(text.applicationStages as Record<string, string>)[a.stage] ?? a.stage}` }))}
            data-testid="panel-outcome-application"
          />
          <div className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
            <p className="font-medium">{text.outcomeDecision}</p>
            {INTERVIEW_OUTCOMES.map((d) => (
              <label key={d} className="flex items-center gap-2">
                <input type="radio" name={`outcome-${panelId}`} value={d} checked={decision === d} onChange={() => setDecision(d)} data-testid={`panel-outcome-${d.toLowerCase()}`} />
                <span>{outcomeLabel(text, d)}</span>
              </label>
            ))}
          </div>
          {decision === 'REJECT' && (
            <Select
              label={text.outcomeDisposition}
              value={dispositionCode}
              onChange={(e) => setDispositionCode(e.target.value)}
              placeholder={text.outcomeDispositionPlaceholder}
              options={DISPOSITION_CODES.map((code) => ({ value: code, label: dispositionText[code] ?? code }))}
              data-testid="panel-outcome-disposition"
            />
          )}
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} aria-label={text.outcomeNote} placeholder={text.outcomeNote} data-testid="panel-outcome-note" />
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" checked={advancePipeline} onChange={(e) => setAdvancePipeline(e.target.checked)} disabled={decision === 'REJECT'} data-testid="panel-outcome-advance-pipeline" />
            <span>{text.outcomeAdvancePipeline}</span>
          </label>
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <Button size="sm" loading={busy} disabled={!applicationId} onClick={() => void submit()} data-testid="panel-outcome-record">{text.outcomeRecord}</Button>
        </div>
      )}
    </Card>
  );
}

export function InterviewPanelView({ panelId }: { panelId: string }) {
  const t = useT();
  const sendSave = useSave();
  const toast = useToast();
  const locale = useLocale();
  const criterionLabel = useCriterionLabel();
  const [data, setData] = useState<PanelData | null>(null);
  const [failed, setFailed] = useState(false);
  const [closed, setClosed] = useState(false);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<PanelData>(`/api/interview-panels/${panelId}`);
    setFailed(got.state === 'failed');
    setClosed(got.state === 'closed');
    if (got.state !== 'ok') return;
    const d = got.data;
    setData(d);
    if (d.own) {
      setScores(d.own.scores ?? {});
      setComment(d.own.comment ?? '');
    }
  }, [panelId]);
  useEffect(() => {
    load();
  }, [load]);
  // A half-filled scorecard is asked about before the page is left.
  const markSaved = useUnsavedChanges(data ? { scores, comment } : null);

  const save = async (submit: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/interview-panels/${panelId}/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scores, comment, submit }),
      });
      const body = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, body, t));
      await load();
      markSaved();
    } catch (e) {
      setError(shownMessage(e, t.common.error));
    } finally {
      setBusy(false);
      setConfirmSubmit(false);
    }
  };

  const remind = async () => {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/interview-panels/${panelId}/remind`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return toast(apiFailure(res, body, t), 'error');
      toast(body.reminded ? t.interviewPanel.reminded.replace('{n}', String(body.reminded)) : t.interviewPanel.remindedNobody);
    } finally {
      setBusy(false);
    }
  };

  const closePanel = async () => {
    setBusy(true);
    try {
      await sendSave(`/api/interview-panels/${panelId}/close`, { method: 'POST' });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const reopenPanel = async () => {
    setBusy(true);
    try {
      await sendSave(`/api/interview-panels/${panelId}/reopen`, { method: 'POST' });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data && closed) return <MissingRecord backHref="/interviews" />;
  if (!data) return failed ? <LoadErrorCard onRetry={() => void load()} testId="interview-panel-error" /> : null;
  const { panel, criteria, roster, own, revealed } = data;
  const isMember = roster.some((r) => r.isMe);
  const submitted = !!own?.submittedAt;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          {panel.title || t.interviewPanel.title} ·{' '}
          {panel.blind ? (
            <span data-testid="blind-subject">
              {t.interviewPanel.blindLabelPrefix} #{panel.blindLabel}
            </span>
          ) : (
            panel.subjectName
          )}
        </h1>
        {panel.scheduledAt && <p className="text-gray-500 mt-1">{formatDateTime(panel.scheduledAt, locale)}</p>}
        {panel.blind && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-2.5">
            <UserRoundX className="h-4 w-4 text-indigo-600 dark:text-indigo-400 flex-shrink-0 mt-0.5" aria-hidden />
            <div>
              <p className="text-xs font-semibold text-indigo-800 dark:text-indigo-200">{t.interviewPanel.blindTitle}</p>
              <p className="text-sm text-indigo-900 dark:text-indigo-100 mt-0.5">{t.interviewPanel.blindHintCandidate}</p>
            </div>
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{t.interviewPanel.interviewers}</CardTitle>
            <Badge variant={panel.complete ? 'success' : 'default'} data-testid="panel-state">
              {panel.closedAt ? t.interviewPanel.closed : panel.complete ? t.interviewPanel.complete : panel.calledOff ? t.interviewPanel.calledOff : t.interviewPanel.waiting}
            </Badge>
          </div>
        </CardHeader>
        {/* Who has scored is not a score — the panel cannot know when it is done
            without it, and it is the only thing shown before the reveal. */}
        <ul className="space-y-1.5" data-testid="panel-roster">
          {roster.map((r) => (
            <li key={r.userId} className="flex items-center gap-2 text-sm">
              {r.submittedAt ? (
                <CheckCircle2 className="h-4 w-4 text-green-600 flex-shrink-0" />
              ) : (
                <Circle className="h-4 w-4 text-gray-400 flex-shrink-0" />
              )}
              <span className={r.submittedAt ? 'text-gray-800 dark:text-gray-200' : 'text-gray-400'}>{r.name}</span>
            </li>
          ))}
        </ul>
        {panel.canEdit && <InterviewPanelEdit panelId={panelId} panel={panel} roster={roster} onDone={load} />}
        {panel.canRemind && (
          <div className="mt-4 border-t border-gray-100 dark:border-gray-800 pt-3">
            <Button size="sm" variant="outline" loading={busy} onClick={remind} data-testid="panel-remind">
              {t.interviewPanel.remind}
            </Button>
            <p className="mt-2 text-xs text-gray-500">{t.interviewPanel.remindHint}</p>
          </div>
        )}
        {panel.canClose && (
          <div className="mt-4 border-t border-gray-100 dark:border-gray-800 pt-3">
            <Button size="sm" variant="secondary" loading={busy} onClick={closePanel} data-testid="panel-close">
              {t.interviewPanel.close}
            </Button>
            <p className="mt-2 text-xs text-gray-500">{t.interviewPanel.closeHint}</p>
          </div>
        )}
        {panel.canReopen && (
          <div className="mt-4 border-t border-gray-100 dark:border-gray-800 pt-3">
            <Button size="sm" variant="secondary" loading={busy} onClick={reopenPanel} data-testid="panel-reopen">
              {t.interviewPanel.reopen}
            </Button>
            <p className="mt-2 text-xs text-gray-500">{t.interviewPanel.reopenHint}</p>
          </div>
        )}
      </Card>

      {isMember && (
        <Card>
          <CardHeader>
            <CardTitle>{t.interviewPanel.yourScorecard}</CardTitle>
          </CardHeader>
          <p className="text-sm text-gray-500 mb-4">
            {submitted ? t.interviewPanel.submittedHint : t.interviewPanel.blindHint}
          </p>
          {error && <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
            {criteria.map((c) => (
              <label key={c.key} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words text-gray-700 dark:text-gray-300">{criterionLabel(c)}</span>
                <select
                  value={scores[c.key] ?? ''}
                  disabled={submitted || busy}
                  data-testid={`score-${c.key}`}
                  onChange={(e) => setScores({ ...scores, [c.key]: Number(e.target.value) })}
                  className="flex-shrink-0 rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-2 py-1 text-sm disabled:opacity-60"
                >
                  <option value="">–</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="mt-3">
            <Textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              maxLength={2000}
              disabled={submitted || busy}
              aria-label={t.interviewPanel.comment}
              placeholder={t.interviewPanel.comment}
              showCounter
            />
          </div>
          {!submitted && (
            <div className="mt-3 flex items-center gap-2">
              <Button size="sm" variant="secondary" loading={busy} onClick={() => save(false)} data-testid="save-draft">
                {t.interviewPanel.saveDraft}
              </Button>
              <Button
                size="sm"
                loading={busy}
                disabled={Object.keys(scores).length === 0}
                onClick={() => setConfirmSubmit(true)}
                data-testid="submit-scores"
              >
                {t.interviewPanel.submitScores}
              </Button>
            </div>
          )}
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t.interviewPanel.calibration}</CardTitle>
        </CardHeader>
        {!revealed ? (
          <div className="flex items-start gap-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2.5" data-testid="calibration-locked">
            <Lock className="h-4 w-4 text-gray-400 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {!panel.complete
                ? t.interviewPanel.hiddenUntilComplete
                : t.interviewPanel.hiddenUntilYouSubmit}
            </p>
          </div>
        ) : (
          <div data-testid="calibration">
            <p className="text-sm text-gray-500 mb-3">
              {t.interviewPanel.calibrationHint.replace('{n}', String(DIVERGENCE_THRESHOLD))}
            </p>
            {data.average !== null && (
              <p className="text-sm mb-4">
                <span className="text-gray-500">{t.interviewPanel.panelAverage}:</span>{' '}
                <strong className="text-gray-900 dark:text-gray-100">{data.average}/5</strong>
              </p>
            )}
            {data.divergence.every((d) => !d.flagged) && (
              <p className="text-sm text-green-700 dark:text-green-400 mb-3">{t.interviewPanel.agreed}</p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <td className="py-1.5 pr-3" />
                    {data.scorecards.map((s) => (
                      <th key={s.authorId} className="py-1.5 pr-3 font-medium">{s.authorName}</th>
                    ))}
                    <td className="py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {criteria.map((c) => {
                    const d = data.divergence.find((x) => x.key === c.key);
                    return (
                      <tr key={c.key} className="border-t border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 pr-3 text-gray-700 dark:text-gray-300">{criterionLabel(c)}</td>
                        {data.scorecards.map((s) => (
                          <td key={s.authorId} className="py-1.5 pr-3 text-gray-900 dark:text-gray-100">
                            {typeof s.scores?.[c.key] === 'number' ? `${s.scores[c.key]}/5` : '–'}
                          </td>
                        ))}
                        <td className="py-1.5">
                          {d?.flagged && (
                            <span
                              className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"
                              data-testid={`divergence-${c.key}`}
                            >
                              <TriangleAlert className="h-3.5 w-3.5" />
                              {t.interviewPanel.spread.replace('{n}', String(d.spread))}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {data.scorecards.some((s) => s.comment) && (
              <div className="mt-4 space-y-3">
                {data.scorecards
                  .filter((s) => s.comment)
                  .map((s) => (
                    <div key={s.authorId} className="rounded-lg border border-gray-100 dark:border-gray-800 p-3">
                      <p className="text-xs font-medium text-gray-600 dark:text-gray-400">{s.authorName}</p>
                      <p className="text-sm text-gray-700 dark:text-gray-300 mt-1 whitespace-pre-wrap">{s.comment}</p>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {(panel.outcome || panel.canDecide) && (
        <OutcomeCard panelId={panelId} panel={panel} applications={data.applications ?? []} text={t.interviewPanel} dispositionText={t.dispositionCodes} onDone={load} />
      )}
      <ConfirmDialog
        open={confirmSubmit}
        message={t.interviewPanel.confirmSubmit}
        confirmLabel={t.interviewPanel.submitScores}
        cancelLabel={t.common.cancel}
        loading={busy}
        onConfirm={() => save(true)}
        onCancel={() => setConfirmSubmit(false)}
      />
    </div>
  );
}
