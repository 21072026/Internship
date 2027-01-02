'use client';

import { RecordTitle } from '@/components/RecordTitle';
import { tabKeys } from '@/components/ui/rovingKeys';
import { useState, useEffect, useCallback } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { InteractionTypeBadge } from '@/components/InteractionTypeBadge';
import { realEmail } from '@/lib/leadEmail';
import { INTERACTION_TYPES } from '@/lib/interactionTypes';
import { InteractionSummary } from '@/components/InteractionSummary';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ArrowLeft, Plus, Trash2, Pencil, ExternalLink, MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { stageGateFrom, stageMovedMeanwhile, useStageGateDialog } from '@/components/StageGateDialog';
import { EmploymentAttributionDialog, useNeedsAttribution } from '@/components/EmploymentAttributionDialog';
import type { EmploymentAttribution } from '@/lib/placementKind';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { referrerLabel } from '@/lib/referrer';
import { useT, useLocale } from '@/i18n/client';
import { EvaluationPanel } from '@/components/EvaluationPanel';
import { MenteeSkillLevels } from '@/components/MenteeSkillLevels';
import { RelationTimeline } from '@/components/RelationTimeline';
import { GoalsPanel } from '@/components/GoalsPanel';
import { JourneyView } from '@/components/JourneyView';
import { AgreementCard, type AgreementBlock } from '@/components/AgreementCard';
import { AgendaPanel } from '@/components/AgendaPanel';
import { SessionNotePanel } from '@/components/SessionNotePanel';
import { PersonTodos } from '@/components/todos/PersonTodos';
import { MeetingRequestsPanel } from '@/components/MeetingRequestsPanel';
import { SharedAiArtifacts } from '@/components/ai/SharedAiArtifacts';
import { RelationRecurringMeeting } from '@/components/meeting/RelationRecurringMeeting';
import { QuestionsPanel } from '@/components/QuestionsPanel';
import { RelationNotesPanel } from '@/components/RelationNotesPanel';
import { KudosPanel } from '@/components/KudosPanel';
import { ContactActions } from '@/components/ContactActions';
import { RelationLifecycleControls } from '@/components/RelationLifecycleControls';
import { effectiveLifecycleState } from '@/lib/relationLifecycle';
import { PersonGroupSessions } from '@/components/events/PersonGroupSessions';
import { UserActivityPanel } from '@/components/UserActivityPanel';
import { DocumentsManager } from '@/components/DocumentsManager';
import { CertificateGenerator } from '@/components/CertificateGenerator';
import { canIssueCertificate } from '@/lib/certificateEligibility';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/relativeTime';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { cvViewHref } from '@/lib/cvLink';
import { localDateTimeValue } from '@/components/InteractionFields';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { RelationHealthBadge, useRelationHealth } from '@/components/HealthBadge';
import { AutoLoggedBadge } from '@/components/AutoLoggedBadge';
import { MenteeActivationPanel } from '@/components/MenteeActivationPanel';
import { WeeklyReportsPanel } from '@/components/WeeklyReportsPanel';
import { StageClockChip } from '@/components/StageClockChip';
import { daysInStage, isStageOverdue } from '@/lib/stageClock';
import { FollowUpPanel } from '@/components/FollowUpPanel';
import { RelationCadencePanel } from '@/components/RelationCadencePanel';
import { TrialEndPanel } from '@/components/TrialEndPanel';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { MissingRecord } from '@/components/MissingRecord';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { contentLang } from '@/lib/contentLanguage';
import { PageLoading } from '@/components/ui/Skeleton';
import { SectionNav } from '@/components/ui/SectionNav';
import { interpolate } from '@/lib/interpolate';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { recordChanged } from '@/lib/recordChange';

interface InteractionLog {
  id: string;
  date: string;
  subject?: string | null;
  notes: string;
  type: string;
  autoLogged?: boolean;
}

interface RelationDetail {
  id: string;
  status: string;
  pipelineStatus: string;
  /** PLACEMENT | COACHING (#1503); a coaching pair has no stage to pick (#1507). */
  kind?: string | null;
  startDate: string;
  // The org's per-stage SLA deadline, when one is configured (lib/stageSla.ts).
  // `daysInStage` is derived client-side here from `statusChanges` below — this
  // route already returns the full audit trail, so the shared helper can read
  // the same "since the last recorded move, else since the relation started".
  stageDeadline: string | null;
  // The mentee is in the re-engagement pool (#834) — the clock shows, but it
  // can never read as a breach. Derived server-side; see the route.
  stageClockPaused?: boolean;
  // The owner's follow-up (#2563) — only ever present for the owner and ADMIN.
  nextActionAt?: string | null;
  nextActionNote?: string | null;
  nextActionTime?: string | null;
  // The trial window of a funnel record (#2551/#2553); null outside a trial.
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  completedAt: string | null;
  /** How the pairing ended, when COMPLETED is not the honest answer (#1801). */
  lifecycleState?: string | null;
  endReasonCode?: string | null;
  /** The pair's agreed next steps, written when it ended (#1795). */
  closurePlan?: string | null;
  mentor: { fullName: string };
  mentee: {
    id: string;
    fullName: string;
    email: string;
    university?: string;
    department?: string;
    graduationYear?: number;
    skills: string[];
    phone?: string;
    whatsapp?: string;
    city?: string;
    birthDate?: string;
    referralSource?: string;
    referredBy?: { fullName: string } | null;
    source?: { name: string } | null;
    cvUrl?: string;
    // No password set yet → the mentee cannot sign in (#1123).
    pendingActivation?: boolean;
  };
  company: { name: string; industry?: string } | null;
  companyInterest?: { status: 'INTERESTED' | 'SHORTLISTED' | 'PASS'; note?: string | null } | null;
  interactions: InteractionLog[];
  statusChanges: {
    id: string;
    fromStatus: string;
    toStatus: string;
    createdAt: string;
    changedBy: { fullName: string } | null;
  }[];
}

export default function MenteeDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const t = useT();
  const locale = useLocale();
  const label = useStageLabel();
  const stages = useResolvedStages();
  const toast = useToast();
  const { show: showGate, dialog: gateDialog } = useStageGateDialog();

  // Keys from the shared constant, labels from the dictionary (#1354) — the
  // menu must offer every type the API accepts, in the reader's language.
  const typeOptions = INTERACTION_TYPES.map((ty) => ({ value: ty, label: t.interactionTypes[ty] }));

  const [relation, setRelation] = useState<RelationDetail | null>(null);
  const [agreement, setAgreement] = useState<AgreementBlock | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ date: '', subject: '', notes: '', type: 'Meeting' });
  // The "set the next follow-up while logging" shortcut (#2563). Kept out of
  // formData: it is not part of the interaction and is written by another route.
  const [followUpDate, setFollowUpDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [savingStage, setSavingStage] = useState(false);
  const [stageError, setStageError] = useState('');
  const [deadlineDraft, setDeadlineDraft] = useState<string | null>(null);
  // The log being edited (#1356), or null while the form adds a new one. One
  // form for both, so an edit offers exactly the fields a new log has.
  const [editing, setEditing] = useState<InteractionLog | null>(null);
  const [deleteInteractionId, setDeleteInteractionId] = useState<string | null>(null);
  const [deletingInteraction, setDeletingInteraction] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'reports'>('overview');
  // "… handed in a weekly report" opens this page on its reports tab (#4198).
  const askedTab = useSearchParams().get('tab');
  useEffect(() => { if (askedTab === 'reports') setActiveTab('reports'); }, [askedTab]);

  // A failed load is its own state (#1374). A 404 still reads as "not found"
  // below; anything else that is not ok is an error with a retry, never an
  // endless "Loading…". Also the refresh after a save: on failure the page
  // keeps what it last showed rather than blanking it.
  const [loadError, setLoadError] = useState(false);
  const fetchRelation = useCallback(async () => {
    setLoadError(false);
    try {
      const res = await fetch(`/api/mentorship/${id}`);
      // 403: somebody else's mentee, since a transfer for example. Trying again changes nothing.
      if (res.status === 404 || res.status === 403) {
        setRelation(null);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRelation(data.relation);
      setAgreement(data.agreement ?? null);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchRelation();
  }, [fetchRelation]);

  const emptyForm = { date: '', subject: '', notes: '', type: 'Meeting' };

  const openNewLog = () => {
    setEditing(null);
    setFormData(emptyForm);
    setFormError('');
    setShowForm((open) => !open || editing !== null);
  };

  const startEditInteraction = (interaction: InteractionLog) => {
    setEditing(interaction);
    setFormData({
      // The date input takes YYYY-MM-DD; a log is stored at midnight UTC.
      date: interaction.date.slice(0, 10),
      subject: interaction.subject ?? '',
      notes: interaction.notes,
      type: interaction.type,
    });
    setFollowUpDate('');
    setFormError('');
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditing(null);
    setFormData(emptyForm);
  };

  // PUT only what changed (#1356): re-sending an untouched date would move a
  // log that carries a time of day back to midnight.
  const handleSaveEdit = async (original: InteractionLog) => {
    if (!formData.date || !formData.notes) {
      setFormError(t.mentor.dateAndNotesRequired);
      return;
    }
    const changes: Record<string, string> = {};
    if (formData.date !== original.date.slice(0, 10)) changes.date = formData.date;
    if (formData.type !== original.type) changes.type = formData.type;
    if (formData.subject !== (original.subject ?? '')) changes.subject = formData.subject;
    if (formData.notes !== original.notes) changes.notes = formData.notes;
    if (Object.keys(changes).length === 0) {
      closeForm();
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const res = await fetch(`/api/interactions/${original.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      if (!res.ok) throw new ShownError(apiFailure(res, await res.json().catch(() => null), t));
      await fetchRelation().catch(() => {});
      recordChanged();
      closeForm();
      toast(t.mentor.interactionUpdated);
    } catch (err) {
      setFormError(shownMessage(err, t.common.error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddInteraction = async () => {
    if (editing) return handleSaveEdit(editing);
    if (!formData.date || !formData.notes) {
      setFormError(t.mentor.dateAndNotesRequired);
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      // The follow-up goes FIRST because it is the idempotent half: putting the
      // same date twice changes nothing, logging the same interaction twice
      // does. So a failure here stops before anything is written and leaves
      // every field filled for a retry, and a failure of the interaction
      // below can be retried as a whole without a duplicate. The note already
      // on the record stays: the shortcut moves the date.
      if (followUpDate) {
        const fu = await fetch(`/api/mentorship/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nextActionAt: followUpDate }),
        });
        if (!fu.ok) throw new ShownError(t.followUp.saveError);
      }
      const res = await fetch('/api/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relationId: id, ...formData }),
      });
      if (!res.ok) {
        const body = await res.json();
        throw new ShownError(apiFailure(res, body, t));
      }
      setFollowUpDate('');
      await fetchRelation();
      recordChanged();
      closeForm();
      toast(t.mentor.interactionLogged);
    } catch (err) {
      setFormError(shownMessage(err, t.common.error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteInteraction = (interactionId: string) => setDeleteInteractionId(interactionId);

  const confirmDeleteInteraction = async () => {
    if (!deleteInteractionId || deletingInteraction) return;
    setDeletingInteraction(true);
    let deleted = false;
    let failure = '';
    // #1355: the response used to go unread, so a 403/404/500 still produced the
    // green "deleted" toast. Only the DELETE is guarded here — see below for why
    // the refresh is not.
    try {
      const res = await fetch(`/api/interactions/${deleteInteractionId}`, { method: 'DELETE' });
      if (res.ok) deleted = true;
      else failure = apiErrorMessage(res, t.common, t.common.deleteFailed);
    } catch {
      failure = t.common.deleteFailed;
    } finally {
      setDeletingInteraction(false);
      setDeleteInteractionId(null);
    }
    // The refresh sits outside that try on purpose, and swallows its own error:
    // a refetch that throws (connectivity dropped in the ~200ms after the
    // DELETE, or a proxy answered HTML mid-deploy) must never be narrated as
    // "nothing was removed" when the row is already gone from the database.
    // It runs on the failure path too, so the list converges on what the server
    // actually kept — a 404 means the row went away, whoever removed it.
    await fetchRelation().catch(() => {});
    recordChanged();
    if (deleted) toast(t.mentor.interactionDeleted);
    else toast(failure, 'error');
  };

  // Stage and its deadline share one PUT (#1373): the deadline is what the
  // attention queue's "overdue" reason reads (src/lib/mentorAttention.ts).
  const saveStageFields = async (
    patch: { pipelineStatus?: string; stageDeadline?: string | null; employmentAttribution?: EmploymentAttribution },
    done: string,
  ) => {
    setSavingStage(true);
    setStageError('');
    try {
      const res = await fetch(`/api/mentorship/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch.pipelineStatus ? { ...patch, expectedStage: relation?.pipelineStatus } : patch),
      });
      if (!res.ok) {
        const movedTo = await stageMovedMeanwhile(res);
        if (movedTo) {
          await fetchRelation();
          recordChanged();
          throw new ShownError(interpolate(t.board.stageMovedMeanwhile, { stage: label(movedTo) }));
        }
        // A gated stage (#1590): name what is missing, with the way to fix it.
        const gate = await stageGateFrom(res.clone());
        if (gate && patch.pipelineStatus) {
          showGate({ gate, stageLabel: label(patch.pipelineStatus), documentsHref: '#documents' });
          await fetchRelation();
          recordChanged();
          return;
        }
        const body = await res.json();
        throw new ShownError(apiFailure(res, body, t));
      }
      await fetchRelation();
      recordChanged();
      toast(done);
    } catch (err) {
      setStageError(shownMessage(err, t.common.error));
    } finally {
      setSavingStage(false);
    }
  };

  // A move into a hire stage asks whose outcome it is first (#1507).
  const needsAttribution = useNeedsAttribution();
  const [pendingHire, setPendingHire] = useState<string | null>(null);
  const handlePipelineChange = (pipelineStatus: string) => {
    if (needsAttribution(pipelineStatus, relation?.kind, relation?.pipelineStatus)) {
      setPendingHire(pipelineStatus);
      return;
    }
    saveStageFields({ pipelineStatus }, t.mentor.stageUpdated);
  };
  const confirmPendingHire = (employmentAttribution: EmploymentAttribution) => {
    if (!pendingHire) return;
    saveStageFields({ pipelineStatus: pendingHire, employmentAttribution }, t.mentor.stageUpdated);
    setPendingHire(null);
  };
  // Committed on blur, not per change: typing a year digit by digit in a date
  // input yields a valid value ("0002-…") at every keystroke.
  const commitDeadline = async () => {
    if (deadlineDraft === null || !relation) return;
    const current = relation.stageDeadline ? relation.stageDeadline.slice(0, 10) : '';
    if (deadlineDraft !== current) {
      await saveStageFields({ stageDeadline: deadlineDraft || null }, t.mentor.stageDeadlineUpdated);
    }
    setDeadlineDraft(null);
  };

  // The pair's health (#1904): the same score and reasons as the attention queue.
  const health = useRelationHealth(relation?.status === 'ACTIVE' ? [relation.id] : []);

  if (loading) return <PageLoading label={t.common.loading} />;
  if (loadError && !relation) return <LoadErrorCard onRetry={() => { setLoading(true); fetchRelation(); }} testId="mentee-load-error" />;
  if (!relation) return <MissingRecord backHref="/mentor/mentees" />;

  return (
    <>
    {gateDialog}
    <EmploymentAttributionDialog
      open={!!pendingHire}
      stageLabel={pendingHire ? label(pendingHire) : ''}
      loading={savingStage}
      onConfirm={confirmPendingHire}
      onCancel={() => setPendingHire(null)}
    />
    <div>
      <div className="mb-6">
        <Link href="/mentor/mentees" className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 mb-4">
          <ArrowLeft className="h-4 w-4" />
          {t.mentor.backToMentees}
        </Link>
        {/* Stacked on a phone: side by side, a long e-mail ran under the stage
            select and pushed the status badge off the right edge. `min-w-0` +
            `break-words` keep a long address inside its own column instead of
            widening the row. */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <RecordTitle name={relation.mentee.fullName} />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">{relation.mentee.fullName}</h1>
            <p className="text-gray-500 break-words" data-private>{realEmail(relation.mentee.email)}</p>
            {/* The in-app thread with this mentee (#1130). It used to be reachable
                only from the messages inbox, so the page you read about a mentee on
                had no way to write to them. */}
            <ButtonLink href={`/messages/${id}`} size="sm" className="mt-3" data-testid="mentee-message-link">
              <MessageSquare className="h-4 w-4" />
              {t.messages.sendMessage}
            </ButtonLink>
          </div>
          <div className="flex w-full flex-col items-start gap-2 sm:w-auto sm:min-w-[240px] sm:items-end">
            <div className="flex items-center gap-2">
              <StatusBadge status={relation.status} />
                  {/* Paused / ended early / re-matched … (#1774); live pairs say Active already. */}
                  <RelationLifecycleBadge relation={relation} hideLive />
              <RelationHealthBadge health={health[relation.id]} testId="relation-health" />
              <StageClockChip
                testId="stage-clock-detail"
                daysInStage={daysInStage(relation)}
                stageDeadline={relation.stageDeadline}
                pipelineStatus={relation.pipelineStatus}
                relationStatus={relation.status}
                paused={relation.stageClockPaused}
              />
            </div>
            <div className="w-full">
              {/* A coaching pair is outside the hiring funnel (#1507): no stage to
                  pick. Moving it into the funnel is an admin's decision. */}
              {relation.kind === 'COACHING' ? (
                <div data-testid="relation-coaching">
                  <span className="inline-block rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-700" data-testid="relation-kind-coaching">
                    {t.relationKind.coachingBadge}
                  </span>
                  <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{t.relationKind.coachingNote}</p>
                </div>
              ) : (
                <Select
                  label={t.mentor.pipelineStage}
                  data-testid="stage-select"
                  options={stages.map((s) => ({ value: s.key, label: s.label }))}
                  value={relation.pipelineStatus}
                  disabled={savingStage}
                  onChange={(e) => handlePipelineChange(e.target.value)}
                />
              )}
              <label htmlFor="stage-deadline" className="block text-sm font-medium text-gray-700 mt-2 mb-1.5">{t.candidateDetail.stageDeadline}</label>
              <input
                id="stage-deadline"
                type="date"
                data-testid="stage-deadline-input"
                value={deadlineDraft ?? (relation.stageDeadline ? relation.stageDeadline.slice(0, 10) : '')}
                disabled={savingStage}
                onChange={(e) => setDeadlineDraft(e.target.value)}
                onBlur={commitDeadline}
                className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm"
              />
              {isStageOverdue({ stageDeadline: relation.stageDeadline, pipelineStatus: relation.pipelineStatus }, stages) && (
                <p className="text-xs text-red-600 mt-1" data-testid="stage-deadline-overdue">{t.candidateDetail.overdue}</p>
              )}
              {stageError && <p role="alert" className="text-xs text-red-600 mt-1">{stageError}</p>}
            </div>
          </div>
        </div>
      </div>

      <div className="mb-6 flex gap-2 border-b border-gray-200 dark:border-gray-700" role="tablist" onKeyDown={tabKeys}>
        {(['overview', 'reports'] as const).map((tab) => (
          <button key={tab} role="tab" aria-selected={activeTab === tab} tabIndex={activeTab === tab ? 0 : -1} onClick={() => setActiveTab(tab)} className={`border-b-2 px-3 py-2 text-sm font-medium ${activeTab === tab ? 'border-blue-600 text-blue-700 dark:text-blue-300' : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}>
            {tab === 'overview' ? t.weeklyReports.overviewTab : t.weeklyReports.reportsTab}
          </button>
        ))}
      </div>

      {activeTab === 'reports' && <WeeklyReportsPanel relationId={id} mode="mentor" />}

      {activeTab === 'overview' && <>
      <SectionNav
        testId="mentee-sections"
        label={t.common.onThisPage}
        sections={[
          { id: 'interactions', label: t.mentor.interactionLog },
          { id: 'timeline', label: t.relationTimeline.title },
          { id: 'evaluations', label: t.evaluation.title },
          { id: 'goals', label: t.goals.title },
          { id: 'agenda', label: t.agenda.title },
          { id: 'minutes', label: t.sessionNotes.title },
          { id: 'todos', label: t.todos.personTitle },
          { id: 'documents', label: t.documents.title },
          { id: 'private-notes', label: t.relationNotes.title },
          { id: 'questions', label: t.portal.qa.titleAnswer },
          { id: 'meeting-requests', label: t.portal.meetingRequests.titleManage },
          { id: 'pairing', label: t.relationLifecycle.actions },
        ]}
      />

      {/* A mentee typed in by hand has no login yet — offer the way in (#1123). */}
      <MenteeActivationPanel
        menteeId={relation.mentee.id}
        email={relation.mentee.email}
        pending={!!relation.mentee.pendingActivation}
        onUpdated={fetchRelation}
      />

      <div className="mb-6">
        <FollowUpPanel
          relationId={relation.id}
          nextActionAt={relation.nextActionAt}
          nextActionNote={relation.nextActionNote}
          nextActionTime={relation.nextActionTime}
          pipelineStatus={relation.pipelineStatus}
          onSaved={fetchRelation}
        />
      </div>

      {/* The pair's meeting rhythm (#2014). */}
      <div className="mb-6">
        <RelationCadencePanel relationId={relation.id} />
      </div>

      {/* The trial end (#2553) — nothing renders outside a trial. */}
      <div className="mb-6 empty:hidden">
        <TrialEndPanel
          relationId={relation.id}
          pipelineStatus={relation.pipelineStatus}
          trialStartedAt={relation.trialStartedAt}
          trialEndsAt={relation.trialEndsAt}
          canEdit={relation.status === 'ACTIVE'}
          onSaved={fetchRelation}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 lg:grid-rows-[auto_1fr] gap-6">
        {/* Who this mentee is and how they got here: reference material the
            mentor reads while working the panels beside it. It stays first in
            the DOM so a phone still shows the profile above the working
            panels, and it is placed in the third column from `lg` up. Every
            working panel used to carry `lg:col-span-2` in this three-column
            grid, so nothing was ever placed in the third column and the right
            third of the page was empty top to bottom (#1370).
            `print:!block` because the app-chrome print rule in globals.css hides
            *every* `aside` (`@media print { aside, header, .no-print { display:
            none !important } }`) — without it this content sidebar would vanish
            from a printed / saved-as-PDF mentee page, which the two cards used to
            survive as plain grid children. */}
        <div className="space-y-6 print:!block lg:col-start-3 lg:row-start-1" data-testid="mentee-detail-sidebar">
          {/* Mentee info */}
          <Card>
            <CardHeader>
              <CardTitle>{t.mentor.profile}</CardTitle>
            </CardHeader>
            <div className="space-y-3">
              {relation.mentee.university && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.university}</p>
                  <p className="text-sm text-gray-900">{relation.mentee.university}</p>
                </div>
              )}
              {relation.mentee.department && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.department}</p>
                  <p className="text-sm text-gray-900">{relation.mentee.department}</p>
                </div>
              )}
              {relation.mentee.graduationYear && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.graduationYear}</p>
                  <p className="text-sm text-gray-900">{relation.mentee.graduationYear}</p>
                </div>
              )}
              {relation.mentee.phone && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.phone}</p>
                  <p className="text-sm text-gray-900" data-private>{relation.mentee.phone}</p>
                </div>
              )}
              {relation.mentee.whatsapp && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.whatsapp}</p>
                  <p className="text-sm text-gray-900" data-private>{relation.mentee.whatsapp}</p>
                </div>
              )}
              {(relation.mentee.whatsapp || relation.mentee.phone) && (
                <ContactActions
                  relationId={id}
                  phone={relation.mentee.phone || relation.mentee.whatsapp || ''}
                  whatsapp={relation.mentee.whatsapp}
                  onLogged={fetchRelation}
                />
              )}
              {relation.mentee.city && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.city}</p>
                  <p className="text-sm text-gray-900">{relation.mentee.city}</p>
                </div>
              )}
              {relation.mentee.birthDate && (
                <div>
                  <p className="text-xs text-gray-500">{t.candidateDetail.birthDate}</p>
                  <p className="text-sm text-gray-900">
                    {formatDate(relation.mentee.birthDate, locale)}
                  </p>
                </div>
              )}
              {/* Who brought this mentee in — one line, whether that is a
                  registered person, a source, or the legacy free text (#1296). */}
              {referrerLabel(relation.mentee) && (
                <div>
                  <p className="text-xs text-gray-500">{t.referrer.label}</p>
                  <p className="text-sm text-gray-900" data-testid="mentee-referrer">{referrerLabel(relation.mentee)}</p>
                </div>
              )}
              {relation.mentee.skills.length > 0 && (
                <div>
                  <p className="text-xs text-gray-500 mb-1">{t.candidateDetail.skills}</p>
                  <div className="flex flex-wrap gap-1">
                    {relation.mentee.skills.map((skill) => (
                      <Badge key={skill} variant="info" className="text-xs">{skill}</Badge>
                    ))}
                  </div>
                </div>
              )}
              {relation.mentee.cvUrl && (
                <a
                  href={cvViewHref(relation.mentee.cvUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-sm text-blue-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  {t.candidateDetail.viewCv}
                </a>
              )}
              {relation.company && (
                <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-950/40 rounded-lg">
                  <p className="text-xs text-blue-700 dark:text-blue-400 font-medium mb-1">{t.candidateDetail.company}</p>
                  <p className="text-sm font-medium text-blue-900 dark:text-blue-100">{relation.company.name}</p>
                  {relation.company.industry && (
                    <p className="text-xs text-blue-700 dark:text-blue-300">{relation.company.industry}</p>
                  )}
                  {relation.companyInterest && (
                    <div className="mt-2 pt-2 border-t border-blue-100 dark:border-blue-900">
                      <Badge variant={relation.companyInterest.status === 'PASS' ? 'danger' : relation.companyInterest.status === 'SHORTLISTED' ? 'success' : 'info'}>
                        {t.candidateDetail.companyInterest[relation.companyInterest.status.toLowerCase() as 'interested' | 'shortlisted' | 'pass']}
                      </Badge>
                      {relation.companyInterest.note && (
                        <p className="text-xs text-blue-700 dark:text-blue-300 mt-1.5 italic">“{relation.companyInterest.note}”</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* Pipeline stage history */}
          <Card>
            <CardHeader>
              <CardTitle>{t.mentor.stageHistory} ({relation.statusChanges.length})</CardTitle>
            </CardHeader>
            {relation.statusChanges.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">{t.mentor.noStageChanges}</p>
            ) : (
              <ol className="space-y-3">
                {relation.statusChanges.map((sc) => (
                  <li key={sc.id} className="text-sm border-l-2 border-blue-100 pl-3">
                    <p className="text-gray-700">
                      <span className="text-gray-400">{label(sc.fromStatus)}</span>
                      {' → '}
                      <span className="font-medium text-gray-900">{label(sc.toStatus)}</span>
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {sc.changedBy?.fullName ?? t.common.systemActor} · <RelativeTime date={sc.createdAt} />
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        {/* The working panels: two of the three columns, stacked in reading
            order. `space-y-6` replaces the grid gap they used to inherit. */}
        <div className="space-y-6 lg:col-start-1 lg:row-start-1 lg:row-span-2 lg:col-span-2" data-testid="mentee-detail-main">
          {/* Interactions */}
          <Card id="interactions" className="scroll-mt-20">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <CardTitle>{t.mentor.interactionLog} ({relation.interactions.length})</CardTitle>
                <Button size="sm" onClick={openNewLog}>
                  <Plus className="h-4 w-4" />
                  {t.mentor.addLog}
                </Button>
              </div>
            </CardHeader>

            {relation.interactions.length > 0 && <InteractionSummary relationId={relation.id} />}

            {showForm && (
              <div data-testid="interaction-log-form" data-mode={editing ? 'edit' : 'add'} className="mb-6 p-4 bg-gray-50 rounded-xl space-y-3">
                {editing && <p className="text-sm font-medium text-gray-700">{t.mentor.editLog}</p>}
                {formError && (
                  <p role="alert" className="text-sm text-red-600">{formError}</p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label={t.mentor.date}
                    type="date"
                    data-testid="interaction-log-date"
                    max={localDateTimeValue(new Date()).slice(0, 10)}
                    value={formData.date}
                    onChange={(e) => setFormData((p) => ({ ...p, date: e.target.value }))}
                  />
                  <Select
                    label={t.mentor.type}
                    options={typeOptions}
                    value={formData.type}
                    onChange={(e) => setFormData((p) => ({ ...p, type: e.target.value }))}
                  />
                </div>
                <Input
                  label={t.mentor.subject}
                  data-testid="interaction-log-subject"
                  value={formData.subject}
                  onChange={(e) => setFormData((p) => ({ ...p, subject: e.target.value }))}
                  placeholder={t.mentor.subjectPlaceholder}
                />
                <div>
                  <label htmlFor="mentee-notes" className="block text-sm font-medium text-gray-700 mb-1.5">{t.mentor.notes}</label>
                  <Textarea id="mentee-notes"
                    rows={3}
                    data-testid="interaction-log-notes"
                    value={formData.notes}
                    onChange={(e) => setFormData((p) => ({ ...p, notes: e.target.value }))}
                    placeholder={t.mentor.notesPlaceholder}
                    maxLength={TEXT_LIMITS.interactionNotes}
                    showCounter
                  />
                </div>
                {/* The follow-up shortcut belongs to logging a new contact, not to
                    correcting an old one. */}
                {!editing && (
                  <Input
                    label={t.followUp.alsoUpdate}
                    type="date"
                    data-testid="interaction-log-follow-up"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                  />
                )}
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleAddInteraction} loading={submitting} data-testid="interaction-log-save">{t.mentor.save}</Button>
                  <Button size="sm" variant="outline" onClick={closeForm}>{t.mentor.cancel}</Button>
                </div>
              </div>
            )}

            <div className="space-y-3" data-testid="interaction-list">
              {relation.interactions.length === 0 && (
                <div>
                  <p className="text-sm text-gray-400 text-center pt-4 pb-3">{t.mentor.noInteractionsYet}</p>
                  <div className="opacity-50 pointer-events-none">
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-2">{t.mentor.exampleLog}</p>
                    <div className="flex items-start gap-3 py-3 border-b border-dashed border-gray-200">
                      <InteractionTypeBadge type="Meeting" className="text-xs flex-shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-700">{t.mentor.exampleLogNote}</p>
                        <p className="text-xs text-gray-400 mt-1">{formatDate(new Date(), locale)}</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {relation.interactions.map((interaction) => (
                <div key={interaction.id} className="flex items-start gap-3 py-3 border-b border-gray-50 last:border-0">
                  <InteractionTypeBadge type={interaction.type} className="text-xs flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    {interaction.subject && (
                      <p className="text-sm font-medium text-gray-900">{interaction.subject}</p>
                    )}
                    <p lang={contentLang(interaction.notes)} className="text-sm text-gray-700">{interaction.notes}</p>
                    <AutoLoggedBadge autoLogged={interaction.autoLogged} className="text-xs mt-1" />
                    <p className="text-xs text-gray-400 mt-1">
                      {formatDate(interaction.date, locale)}
                    </p>
                  </div>
                  <button
                    onClick={() => startEditInteraction(interaction)}
                    aria-label={t.common.edit}
                    data-testid={`interaction-edit-${interaction.id}`}
                    className="-m-1 p-1.5 text-gray-400 hover:text-blue-600 transition-colors flex-shrink-0"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => handleDeleteInteraction(interaction.id)}
                    aria-label={t.common.delete}
                    data-testid={`interaction-delete-${interaction.id}`}
                    className="-m-1 p-1.5 text-gray-400 hover:text-red-500 transition-colors flex-shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </Card>

          {/* The mentoring agreement (#1792): a prompt, never a gate. */}
          {agreement && relation.status === 'ACTIVE' && <AgreementCard relationId={id} agreement={agreement} onAccepted={fetchRelation} />}

          {/* The programme journey (#1855) — forward-looking, onboarding as its
              first milestone; the timeline right below is the record behind it. */}
          <JourneyView relationId={id} />

          {/* The merged history (#1702) — the handover artefact when a mentor
              changes, right under the interaction log it summarizes. */}
          <div id="timeline" className="scroll-mt-20"><RelationTimeline relationId={id} /></div>

          <div id="evaluations" className="scroll-mt-20"><EvaluationPanel relationId={id} /></div>

          {/* Skill levels a mentor can confirm or correct (#1822). */}
          <MenteeSkillLevels relationId={id} />

          <div id="goals" className="scroll-mt-20"><GoalsPanel relationId={id} short /></div>

          {/* What the next session is about (#1843): a guide from the library,
              ticked live by both sides, unfinished lines carried forward. */}
          <div id="agenda" className="scroll-mt-20"><AgendaPanel relationId={id} /></div>

          {/* The pair's shared minutes (#1847) — beside the agenda, written by
              either seat; the two private note models stay private. */}
          <div id="minutes" className="scroll-mt-20"><SessionNotePanel relationId={id} /></div>

          {/* Everything on this mentee's list — what came from a project and what a
              mentor handed them directly — plus the box to add to it (#1113). */}
          <div id="todos" className="scroll-mt-20"><PersonTodos userId={relation.mentee.id} fullName={relation.mentee.fullName} /></div>

          {/* AI results the mentee chose to share (#2044) — nothing renders until they do. */}
          <SharedAiArtifacts subjectUserId={relation.mentee.id} />

          {/* The anchor a blocked stage move links to (#1590). */}
          <div id="documents" className="scroll-mt-20">
            <DocumentsManager targetUserId={relation.mentee.id} />
          </div>

          <div id="private-notes" className="scroll-mt-20"><RelationNotesPanel relationId={id} /></div>

        </div>

        {/* The pair itself — its state, its standing slot, what the mentee asked —
            in the column that used to end under the stage history while the page
            went on for several screens (#4175). After the working panels in the
            DOM, so a phone still reaches the log first. `print:!block`: see above. */}
        <div className="space-y-6 print:!block lg:col-start-3 lg:row-start-2" data-testid="mentee-detail-pair">
          {/* Pause, resume or end this pairing with a reason, and its history (#1770). */}
          <Card id="pairing" className="scroll-mt-20" data-testid="mentee-lifecycle-card">
            <CardHeader>
              <CardTitle>{t.relationLifecycle.actions}</CardTitle>
            </CardHeader>
            <RelationLifecycleControls
              relationId={relation.id}
              state={effectiveLifecycleState(relation)}
              isAdmin={false}
              menteeName={relation.mentee.fullName}
              mentorName={relation.mentor.fullName}
              showHistory
              onChanged={fetchRelation}
            />
            {relation.closurePlan && (
              <div className="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="closure-plan">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t.closure.archivedPlan}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-200">{relation.closurePlan}</p>
              </div>
            )}
          </Card>

          {/* A standing 1:1 (#2013): the recurring slot next to the one-off requests.
              Only a live pairing takes a new rule; a completed one still shows it. */}
          <RelationRecurringMeeting relationId={id} canManage={relation.status === 'ACTIVE'} />

          <div id="meeting-requests" className="scroll-mt-20"><MeetingRequestsPanel relationId={id} mode="manage" /></div>

          <div id="questions" className="scroll-mt-20"><QuestionsPanel relationId={id} mode="answer" /></div>

          <KudosPanel relationId={id} recipient={{ id: relation.mentee.id, fullName: relation.mentee.fullName }} />

          {canIssueCertificate(relation, stages) && (
            <div>
              <CertificateGenerator
                relationId={id}
                eligible
                mentee={{ fullName: relation.mentee.fullName, skills: relation.mentee.skills }}
                mentor={{ fullName: relation.mentor.fullName }}
                companyName={relation.company?.name ?? null}
                startDate={relation.startDate}
                completedAt={relation.completedAt}
                onGenerated={fetchRelation}
              />
            </div>
          )}

          {/* Activity feed sits last — it's the least frequently acted-on panel. */}
          <PersonGroupSessions userId={relation.mentee.id} board="/mentor/events" />
          <UserActivityPanel userId={relation.mentee.id} flagInactive />
        </div>
      </div>
      </>}
    </div>
    <ConfirmDialog
      open={deleteInteractionId !== null}
      message={t.common.confirmDelete}
      cancelLabel={t.common.cancel}
      confirmLabel={t.common.delete}
      variant="danger"
      loading={deletingInteraction}
      onConfirm={confirmDeleteInteraction}
      onCancel={() => setDeleteInteractionId(null)}
    />
    </>
  );
}
