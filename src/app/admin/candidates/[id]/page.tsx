'use client';

import { ReachLink } from '@/components/ui/ReachLink';
import { RecordTitle } from '@/components/RecordTitle';
import { notArchived } from '@/lib/notArchived';
import { realEmail } from '@/lib/leadEmail';
import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { RecordPager } from '@/components/ui/RecordPager';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { InteractionTypeBadge } from '@/components/InteractionTypeBadge';
import { CallDetailsLine } from '@/components/CallDetailsLine';
import { AutoLoggedBadge } from '@/components/AutoLoggedBadge';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { RoleConvertButton } from '@/components/RoleConvertButton';
import { KeyRound, Trash2, Plus } from 'lucide-react';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { isStageOverdue } from '@/lib/stageClock';
import { May, useMay, useWholeOrg } from '@/lib/adminTierClient';
import { UserQuickActions } from '@/components/UserQuickActions';
import { CvManager } from '@/components/CvManager';
import { nextAction } from '@/lib/matching';
import { EvaluationPanel } from '@/components/EvaluationPanel';
import { GoalsPanel } from '@/components/GoalsPanel';
import { PersonGroupSessions } from '@/components/events/PersonGroupSessions';
import { FormAnswersPanel } from '@/components/forms/FormAnswersPanel';
import { PersonTodos } from '@/components/todos/PersonTodos';
import { MeetingSchedulerPanel } from '@/components/MeetingSchedulerPanel';
import { DocumentsManager } from '@/components/DocumentsManager';
import { CertificateGenerator } from '@/components/CertificateGenerator';
import { canIssueCertificate } from '@/lib/certificateEligibility';
import { UserActivityPanel } from '@/components/UserActivityPanel';
import { RecordAttributesCard } from '@/components/admin/RecordAttributesCard';
import { PersonNotesPanel } from '@/components/admin/PersonNotesPanel';
import { RecordHistoryPanel } from '@/components/admin/RecordHistoryPanel';
import { CandidateEraseDangerZone } from '@/components/CandidateEraseDangerZone';
import { AddInteractionForm } from '@/components/AddInteractionForm';
import { ContactActions } from '@/components/ContactActions';
import { SectionNav } from '@/components/ui/SectionNav';
import { useVertical } from '@/lib/verticalClient';
import { useCapabilities } from '@/lib/capabilitiesClient';
import { isDealValueEnabled } from '@/lib/dealValue';
import { MenteeActivationPanel } from '@/components/MenteeActivationPanel';
import { DropoffReasonDialog } from '@/components/DropoffReasonDialog';
import { EmploymentAttributionDialog, useIsHire, useNeedsAttribution } from '@/components/EmploymentAttributionDialog';
import { EMPLOYMENT_ATTRIBUTIONS, type EmploymentAttribution } from '@/lib/placementKind';
import { OfferManagementPanel } from '@/components/OfferManagementPanel';
import { CandidateHiringPanel } from '@/components/CandidateHiringPanel';
import { RelationTimeline } from '@/components/RelationTimeline';
import { MatchDecisionPanel } from '@/components/admin/MatchDecisionPanel';
import { ReferrerPicker } from '@/components/ReferrerPicker';
import { TagEditor } from '@/components/TagEditor';
import { encodeReferrer, referrerLabel } from '@/lib/referrer';
import { SavedDateInput } from '@/components/ui/SavedDateInput';
import { useT, useLocale } from '@/i18n/client';
import { useShortList } from '@/components/ui/ShortList';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/relativeTime';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { FollowUpPanel } from '@/components/FollowUpPanel';
import { useHasCapability } from '@/lib/capabilitiesClient';
import { RelationCadencePanel } from '@/components/RelationCadencePanel';
import { RelationHealthHistory } from '@/components/admin/RelationHealthHistory';
import { RelationHealthBadge, useRelationHealth } from '@/components/HealthBadge';
import { TrialEndPanel } from '@/components/TrialEndPanel';
import { ContractEndPanel } from '@/components/ContractEndPanel';
import { DealValuePanel } from '@/components/DealValuePanel';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { stageGateFrom, stageMovedMeanwhile, useStageGateDialog } from '@/components/StageGateDialog';
import { contentLang } from '@/lib/contentLanguage';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { OptionsError } from '@/components/ui/OptionsError';
import { RecordMissing } from '@/components/ui/RecordMissing';
import { useOptions } from '@/lib/useOptions';
import { useRefusal } from '@/hooks/useRefusal';
import { ShownError, shownMessage } from '@/lib/apiFailure';
import { recordChanged } from '@/lib/recordChange';

interface Interaction { id: string; date: string; notes: string; type: string; autoLogged?: boolean; callDirection?: string | null; callMinutes?: number | null }
interface StatusChange { id: string; fromStatus: string; toStatus: string; createdAt: string; changedBy: { fullName: string } | null }
interface Relation {
  id: string;
  status: string;
  pipelineStatus: string;
  /** PLACEMENT (in the hiring funnel) | COACHING (#1503); absent reads as PLACEMENT. */
  kind?: string | null;
  employmentAttribution?: string | null;
  startDate: string;
  completedAt: string | null;
  /** How the pairing ended, when COMPLETED is not the honest answer (#1801). */
  lifecycleState?: string | null;
  endReasonCode?: string | null;
  stageDeadline?: string | null;
  // The owner's follow-up (#2563), independent of the stage deadline above.
  nextActionAt?: string | null;
  nextActionNote?: string | null;
  nextActionTime?: string | null;
  // The trial window of a funnel record (#2551/#2553); null outside a trial.
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  contractEndsAt?: string | null;
  mentor: { id: string; fullName: string; email: string };
  company: { id: string; name: string; industry?: string } | null;
  project: { id: string; name: string } | null;
  cohort: { id: string; name: string } | null;
  interactions: Interaction[];
  // Newest contact of any kind — a logged interaction OR an in-app message
  // (lib/lastContact.ts). Server-computed: the messages are not in this payload.
  lastContactAt?: string | null;
  statusChanges: StatusChange[];
}
interface MenteeDetail {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  /** Server-computed (#3748): may the caller log an interaction here (POST /api/interactions' admin rule)? */
  canLogInteraction?: boolean;
  whatsapp?: string;
  city?: string;
  /** IANA zone, null when the candidate never saved one (#1210). */
  timezone?: string | null;
  birthDate?: string;
  role?: string;
  referralSource?: string;
  sourceId?: string | null;
  source?: { id: string; name: string } | null;
  referredById?: string | null;
  referredBy?: { id: string; fullName: string; role: string } | null;
  university?: string;
  department?: string;
  graduationYear?: number;
  skills: string[];
  cvUrl?: string;
  isActive: boolean;
  // No password set yet → the candidate cannot sign in (#1123).
  pendingActivation?: boolean;
  // A marketing lead record (never a login) and its real address (#lead-pool).
  leadRecord?: boolean;
  contactEmail?: string | null;
  tags?: { tag: { id: string; name: string; color?: string | null } }[];
  menteeRelations: Relation[];
}

// A section the row of links jumps to; the inner grid keeps the card as tall as its row.
const SECTION = 'grid min-w-0 scroll-mt-20 [&>*]:min-w-0';
/** Two short cards side by side; one alone takes the whole width, none takes no room. */
const PAIR = 'grid grid-cols-1 items-start gap-6 empty:hidden lg:grid-cols-2 lg:[&>*:only-child]:col-span-2';

// `personal` (#3938): the value is painted over in a feedback screenshot.
function Field({ label, value, personal = false }: { label: string; value?: ReactNode; personal?: boolean }) {
  if (value === undefined || value === null || value === '') return null;
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <div className="text-sm text-gray-900" data-private={personal || undefined}>{value}</div>
    </div>
  );
}

export default function AdminMenteeDetailPage() {
  const id = useParams().id as string;
  const t = useT();
  const refusal = useRefusal();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const vertical = useVertical();
  const dealValues = isDealValueEnabled(useCapabilities());
  const locale = useLocale();
  const label = useStageLabel();
  const stages = useResolvedStages();
  // Internship-only panels follow the shell's vertical (#2348): a MARKETING
  // admin's lead page shows no offers, evaluations, goals, meeting cadence,
  // certificate or CV. Presentation only — each API keeps its own capability gate.
  const hasMentorship = useHasCapability('mentorship');
  const mayWrite = useMay('relation.write');
  // These panels read routes that name no cohort, so a PROGRAM_ADMIN is refused them.
  const wholeOrg = useWholeOrg();
  const mayEditPerson = useMay('user.write');
  const hasPlacements = useHasCapability('placements');
  const hasEvaluations = useHasCapability('evaluations');
  const hasProjects = useHasCapability('projects');
  const toast = useToast();
  const { show: showGate, dialog: gateDialog } = useStageGateDialog();
  const [user, setUser] = useState<MenteeDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  // Whether the last reset attempt got its email out. The link itself is never
  // returned to the browser any more (#875).
  const [resetSent, setResetSent] = useState<boolean | null>(null);
  const projectOptions = useOptions<{ id: string; name: string }>(hasProjects ? '/api/projects' : null, 'projects');
  const projects = projectOptions.items;
  const cohortOptions = useOptions<{ id: string; name: string; archivedAt?: string | null }>(hasMentorship ? '/api/cohorts' : null, 'cohorts');
  const cohorts = cohortOptions.items;

  const load = useCallback(async () => {
    const got = await loadJson<{ user?: MenteeDetail }>(`/api/users/${id}`);
    setFailed(got.state === 'failed');
    // A refresh that fails after a save keeps the record on screen.
    if (got.state !== 'failed') setUser((got.state === 'ok' && got.data.user) || null);
    setLoading(false);
  }, [id]);

  // Change the pipeline stage. Any transition is allowed (incl. moving back,
  // e.g. 700 -> 220); the audit log only ever appends, so history is preserved.
  // reasonCode/reasonNote (#810) are required server-side when pipelineStatus
  // is a negative/off-path stage — the caller gates that via DropoffReasonDialog
  // before invoking this, see requestStageChange below.
  const changeStage = useCallback(
    async (relationId: string, pipelineStatus: string, reasonCode?: string, reasonNote?: string, employmentAttribution?: EmploymentAttribution) => {
      setSaving(true);
      try {
        const res = await sendRequest(`/api/mentorship/${relationId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pipelineStatus,
            expectedStage: user?.menteeRelations.find((r) => r.id === relationId)?.pipelineStatus,
            ...(reasonCode ? { reasonCode, reasonNote } : {}),
            // Whose hire it is (#1507), asked by EmploymentAttributionDialog.
            ...(employmentAttribution ? { employmentAttribution } : {}),
          }),
        });
        if (!res.ok) {
          const movedTo = await stageMovedMeanwhile(res);
          if (movedTo) {
            await load();
            recordChanged();
            throw new ShownError(interpolate(t.board.stageMovedMeanwhile, { stage: label(movedTo) }));
          }
          // A gated stage (#1590): say what is missing instead of "save failed".
          const gate = await stageGateFrom(res);
          if (gate) {
            showGate({ gate, stageLabel: label(pipelineStatus), documentsHref: `/admin/candidates/${id}#documents` });
            await load();
            recordChanged();
            return;
          }
          throw new Error();
        }
        await load();
        recordChanged();
        toast(t.candidateDetail.saved);
      } catch (err) {
        toast(shownMessage(err, t.candidateDetail.saveError), 'error');
      } finally {
        setSaving(false);
      }
    },
    [id, load, toast, t, showGate, label, user]
  );

  const changeProject = useCallback(
    async (relationId: string, projectId: string) => {
      setSaving(true);
      try {
        const res = await sendRequest(`/api/mentorship/${relationId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId: projectId || null }),
        });
        if (!res.ok) throw new ShownError(await refusal(res, t.candidateDetail.saveError));
        await load();
        recordChanged();
        toast(t.candidateDetail.saved);
      } catch (err) {
        toast(shownMessage(err, t.candidateDetail.saveError), 'error');
      } finally {
        setSaving(false);
      }
    },
    [load, refusal, toast, t]
  );

  const resetPassword = useCallback(async () => {
    setResetting(true);
    try {
      const res = await write(`/api/admin/users/${id}/reset-password`, { method: 'POST' });
      if (res.ok) setResetSent((await res.json()).emailSent !== false);
    } finally {
      setResetting(false);
    }
  }, [id, write]);

  // Manual stage-history corrections (S9.4): add or remove audit entries.
  const [histFrom, setHistFrom] = useState(stages[0]?.key ?? '');
  const [histTo, setHistTo] = useState(stages[0]?.key ?? '');
  const [histDate, setHistDate] = useState('');
  const [histBusy, setHistBusy] = useState(false);
  const [histOpen, setHistOpen] = useState(false);

  const addHistory = useCallback(
    async (relationId: string, reasonCode?: string, reasonNote?: string) => {
      setHistBusy(true);
      try {
        const res = await sendRequest('/api/status-changes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            relationId,
            fromStatus: histFrom,
            toStatus: histTo,
            ...(histDate ? { createdAt: new Date(histDate).toISOString() } : {}),
            ...(reasonCode ? { reasonCode, reasonNote } : {}),
          }),
        });
        if (!res.ok) {
          toast(t.candidateDetail.saveError, 'error');
          return;
        }
        setHistDate('');
        setHistOpen(false);
        await load();
        recordChanged();
      } finally {
        setHistBusy(false);
      }
    },
    [histFrom, histTo, histDate, load, toast, t]
  );

  // Gate for any move into a negative/off-path stage (#810): the live stage
  // select and the manual history-correction form both funnel through this
  // before calling their API, so neither can silently 400 with no way to
  // supply the reason the server now requires.
  const [pendingMove, setPendingMove] = useState<
    { kind: 'live'; relationId: string; toStatus: string } | { kind: 'history'; relationId: string; toStatus: string } | null
  >(null);
  const isNegativeStage = useCallback((key: string) => stages.find((s) => s.key === key)?.isOffPath ?? false, [stages]);

  // A move into a hire stage asks whose outcome it is first (#1507): the
  // answer decides whether it counts as a placement.
  const needsAttribution = useNeedsAttribution();
  const isHire = useIsHire();
  const attributionText = (stored?: string | null) => t.employmentAttribution.options[stored as EmploymentAttribution] ?? t.employmentAttribution.notStated;
  const [pendingHire, setPendingHire] = useState<{ relationId: string; toStatus: string } | null>(null);

  const requestStageChange = (relationId: string, toStatus: string, kind?: string | null) => {
    if (isNegativeStage(toStatus)) {
      setPendingMove({ kind: 'live', relationId, toStatus });
    } else if (needsAttribution(toStatus, kind, user?.menteeRelations.find((r) => r.id === relationId)?.pipelineStatus)) {
      setPendingHire({ relationId, toStatus });
    } else {
      changeStage(relationId, toStatus);
    }
  };

  const confirmPendingHire = (attribution: EmploymentAttribution) => {
    if (!pendingHire) return;
    changeStage(pendingHire.relationId, pendingHire.toStatus, undefined, undefined, attribution);
    setPendingHire(null);
  };

  // A coaching pair that starts looking for a job (#1507). The server refuses
  // a kind change from anyone but an ADMIN (kind_admin_only); this page is the
  // admin's.
  const moveToPlacement = useCallback(
    async (relationId: string) => {
      setSaving(true);
      try {
        const res = await sendRequest(`/api/mentorship/${relationId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'PLACEMENT' }),
        });
        if (!res.ok) throw new ShownError(await refusal(res, t.candidateDetail.saveError));
        await load();
        recordChanged();
        toast(t.relationKind.movedToPlacement);
      } catch (err) {
        toast(shownMessage(err, t.candidateDetail.saveError), 'error');
      } finally {
        setSaving(false);
      }
    },
    [load, refusal, toast, t]
  );

  const requestHistoryAdd = (relationId: string) => {
    if (isNegativeStage(histTo)) {
      setPendingMove({ kind: 'history', relationId, toStatus: histTo });
    } else {
      addHistory(relationId);
    }
  };

  const confirmPendingMove = (reasonCode: string, reasonNote: string) => {
    if (!pendingMove) return;
    if (pendingMove.kind === 'live') changeStage(pendingMove.relationId, pendingMove.toStatus, reasonCode, reasonNote);
    else addHistory(pendingMove.relationId, reasonCode, reasonNote);
    setPendingMove(null);
  };

  const deleteHistory = useCallback(
    async (changeId: string, message: string) => {
      if (!(await confirm({ message: message, confirmLabel: t.common.delete, danger: true }))) return;
      try {
        const res = await fetch(`/api/status-changes/${changeId}`, { method: 'DELETE' });
        if (!res.ok) {
          toast(t.common.error, 'error');
          return;
        }
        await load();
        recordChanged();
      } catch {
        toast(t.common.error, 'error');
      }
    },
    [load, toast, confirm, t.common.error, t.common.delete]
  );

  useEffect(() => {
    load();
  }, [load]);

  // /admin/health links here with #relation-stage (set a deadline, record a
  // drop-off). The card renders only after the fetch, so the browser's own
  // jump to the anchor has already missed it — scroll once it exists.
  useEffect(() => {
    if (!loading && window.location.hash === '#relation-stage') {
      document.getElementById('relation-stage')?.scrollIntoView({ block: 'start' });
    }
  }, [loading]);

  // One field, one write (#1296): whichever kind was picked is set and the other
  // is cleared, so a candidate never carries both a referring person and a
  // referral source.
  const changeReferrer = useCallback(
    async (fields: { referredById: string | null; sourceId: string | null }) => {
      setSaving(true);
      try {
        const res = await sendRequest(`/api/users/${id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
        });
        if (!res.ok) throw new ShownError(await refusal(res, t.candidateDetail.saveError));
        await load();
        recordChanged();
        toast(t.candidateDetail.saved);
      } catch (err) {
        toast(shownMessage(err, t.candidateDetail.saveError), 'error');
      } finally {
        setSaving(false);
      }
    },
    [id, load, refusal, toast, t]
  );

  const changeRelField = useCallback(
    async (relationId: string, body: Record<string, unknown>) => {
      setSaving(true);
      try {
        const res = await sendRequest(`/api/mentorship/${relationId}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        if (!res.ok) throw new ShownError(await refusal(res, t.candidateDetail.saveError));
        await load();
        recordChanged();
        toast(t.candidateDetail.saved);
      } catch (err) {
        toast(shownMessage(err, t.candidateDetail.saveError), 'error');
      } finally {
        setSaving(false);
      }
    },
    [load, refusal, toast, t]
  );

  // The active pair's health (#1904), next to its stage.
  const activeRelationId = user?.menteeRelations.find((r) => r.status === 'ACTIVE')?.id;
  const health = useRelationHealth(activeRelationId && hasMentorship ? [activeRelationId] : []);

  const stageHistory = useShortList(user?.menteeRelations[0]?.statusChanges ?? [], 5, 'stage-history-more');
  const interactionList = useShortList(user?.menteeRelations[0]?.interactions ?? [], 5, 'interactions-more');

  if (loading) return <div className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</div>;
  if (failed && !user) return <LoadErrorCard onRetry={() => void load()} />;
  if (!user) return <RecordMissing list="/admin/candidates" />;

  const rel = user.menteeRelations[0];

  return (
    <div>
      {gateDialog}
      <div className="mb-6">
        <RecordPager list="/admin/candidates" id={user.id} label={t.candidateDetail.back} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <RecordTitle name={user.fullName} />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words">{user.fullName}</h1>
            <p className="text-gray-500 break-words" data-testid="candidate-email" data-private>
              {/* A lead is written to from the rep's page, which logs it; here the address is only copied. */}
              {realEmail(user.email, user.contactEmail) && <ReachLink kind="email" value={realEmail(user.email, user.contactEmail)!} link={vertical !== 'MARKETING'} />}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {rel && rel.kind === 'COACHING' && (
              <Badge variant="default" data-testid="relation-kind-coaching">{t.relationKind.coachingBadge}</Badge>
            )}
            {rel && rel.kind !== 'COACHING' && <Badge variant="info">{label(rel.pipelineStatus)}</Badge>}
            {activeRelationId && hasMentorship && <RelationHealthBadge health={health[activeRelationId]} testId="relation-health" />}
            {/* Message / view-as shortcuts, right where the profile is read (#51). */}
            {/* A marketing lead is a record without a login: no inbox to message, no account to view as or to make a rep. */}
            {!user.leadRecord && (
              <UserQuickActions userId={user.id} role={user.role} account={{ email: user.email, isActive: user.isActive }}>
                <May permission="user.reset_password"><Button variant="ghost" size="sm" loading={resetting} onClick={resetPassword}>
                  <KeyRound className="h-4 w-4" aria-hidden />
                  {t.candidateDetail.resetPassword}
                </Button></May>
                {/* Convert right where the person is looked at (#1252). */}
                {user.role && <May permission="user.role_convert"><div data-keep-open><RoleConvertButton userId={user.id} fullName={user.fullName} role={user.role} onDone={load} /></div></May>}
              </UserQuickActions>
            )}
          </div>
        </div>
      </div>

      {/* A candidate typed in by a mentor (or imported) has no login yet — the
          reset-password button above can't help, its mail goes to a stand-in
          address. This is the way in (#1123). */}
      <MenteeActivationPanel
        menteeId={user.id}
        email={user.email}
        pending={mayEditPerson && user.role === 'MENTEE' && !!user.pendingActivation && !user.leadRecord}
        onUpdated={load}
      />

      {resetSent !== null && (
        <div
          className={`mb-6 rounded-lg border p-4 ${
            resetSent ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'
          }`}
        >
          <p className={`text-sm ${resetSent ? 'text-green-800' : 'text-amber-800'}`}>
            {resetSent ? t.candidateDetail.resetPwHint : t.candidateDetail.resetPwFailed}
          </p>
        </div>
      )}

      {/* Ten cards, eight phone screens: the same row of links the mentor's
          page has (#4175). */}
      <SectionNav
        testId="candidate-sections"
        label={t.common.onThisPage}
        sections={[
          { id: 'relation-stage', label: t.candidateDetail.mentorship },
          ...(rel ? [{ id: 'timeline', label: t.relationTimeline.title }] : []),
          ...(rel && hasPlacements && wholeOrg ? [{ id: 'offers', label: t.offers.title }] : []),
          ...(rel ? [{ id: 'meeting', label: t.meetings.schedule }] : []),
          ...(rel && hasEvaluations ? [{ id: 'evaluations', label: t.evaluation.title }] : []),
          ...(rel && hasMentorship ? [{ id: 'goals', label: t.goals.title }] : []),
          { id: 'notes', label: t.personNotes.title },
          { id: 'todos', label: t.todos.personTitle },
          { id: 'documents', label: t.documents.title },
        ]}
      />

      {/* Who it is on the left, the work on the right: from xl, where each column is wider than a phone. The two
          columns have their own heights: a long timeline used to stretch the cards beside it into empty boxes. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3 xl:grid-rows-[auto_1fr] xl:items-start">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>{t.candidateDetail.profile}</CardTitle>
          </CardHeader>
          <div className="space-y-3">
            <Field label={t.candidateDetail.university} value={user.university} />
            <Field label={t.candidateDetail.department} value={user.department} />
            <Field label={t.candidateDetail.graduationYear} value={user.graduationYear} />
            <Field label={t.candidateDetail.phone} value={user.phone && <ReachLink kind="phone" value={user.phone} link={vertical !== 'MARKETING'} />} />
            {/* Click-to-call on a MARKETING lead (#3748): the same buttons as the
                rep's lead page, for an admin the server says may log. */}
            {vertical === 'MARKETING' && user.phone && activeRelationId && user.canLogInteraction && (
              <div data-testid="candidate-contact-actions">
                <ContactActions relationId={activeRelationId} phone={user.phone} whatsapp={user.whatsapp} onLogged={load} />
              </div>
            )}
            <Field label={t.candidateDetail.whatsapp} value={user.whatsapp && <ReachLink kind="phone" value={user.whatsapp} link={false} />} />
            <Field label={t.candidateDetail.city} value={user.city} />
            <Field label={t.candidateDetail.birthDate} value={user.birthDate ? formatDate(user.birthDate, locale) : null} personal />
            {user.skills.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1">{t.candidateDetail.skills}</p>
                <div className="flex flex-wrap gap-1">
                  {user.skills.map((s) => (
                    <Badge key={s} variant="info" className="text-xs">{s}</Badge>
                  ))}
                </div>
              </div>
            )}
            {/* Who brought this candidate in — ONE field (#1296). A registered
                person (set automatically by invite/referral links) or a Source
                row; new sources can be added right here. */}
            {mayEditPerson ? <ReferrerPicker
              value={encodeReferrer(user)}
              valueLabel={referrerLabel(user)}
              excludeUserId={user.id}
              legacyText={user.referralSource}
              disabled={saving}
              onChange={changeReferrer}
            /> : <Field label={t.referrer.label} value={referrerLabel(user) || user.referralSource} />}
            {/* Free-form labels (#887) — a cohort is the one official period
                group this candidate belongs to; tags are as many free marks as
                the team needs. */}
            <TagEditor userId={user.id} initial={(user.tags ?? []).map((ut) => ut.tag)} />
            {/* A B2B lead has no CV (#2348): the CV section is an internship module. */}
            {hasMentorship && (
              <div className="pt-1" data-testid="candidate-cv-section">
                <CvManager targetUserId={user.id} initialCvUrl={user.cvUrl} />
              </div>
            )}
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2 xl:row-span-2" data-testid="record-work">
        <Card className="scroll-mt-20" id="relation-stage">
          <CardHeader>
            <CardTitle>{t.candidateDetail.mentorship}</CardTitle>
          </CardHeader>
          {!rel ? (
            <p className="text-sm text-gray-400 py-6 text-center">{t.candidateDetail.notAssigned}</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <div className="min-w-0"><span className="text-gray-500">{t.candidateDetail.mentor}:</span> <span className="font-medium" data-testid="mentorship-mentor"><PersonHoverCard personId={rel.mentor.id} name={rel.mentor.fullName} role="MENTOR" /></span></div>
                {rel.company && <div className="min-w-0"><span className="text-gray-500">{t.candidateDetail.company}:</span> <Link href={`/admin/companies/${rel.company.id}`} className="font-medium text-blue-600 hover:underline" data-testid="mentorship-company">{rel.company.name}</Link></div>}
                {/* Where the pairing stands (#1774), the end reason on hover. */}
                <div><RelationLifecycleBadge relation={rel} /></div>
              </div>

              {mayWrite ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
                {/* A coaching pair has no place in the hiring funnel (#1507): no
                    stage to pick, one way into the funnel instead. */}
                {rel.kind === 'COACHING' ? (
                  <div className="sm:col-span-2" data-testid="relation-coaching">
                    <p className="text-sm text-gray-600 dark:text-gray-300">{t.relationKind.coachingNote}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      loading={saving}
                      onClick={() => moveToPlacement(rel.id)}
                      data-testid="relation-to-placement"
                    >
                      {t.relationKind.toPlacement}
                    </Button>
                  </div>
                ) : (
                  <Select
                    label={t.candidateDetail.stage}
                    data-testid="stage-select"
                    options={stages.map((s) => ({ value: s.key, label: s.label }))}
                    value={rel.pipelineStatus}
                    disabled={saving}
                    onChange={(e) => requestStageChange(rel.id, e.target.value, rel.kind)}
                  />
                )}
                {/* Corrected here: a bulk move does not ask, and an answer can be wrong. */}
                {isHire(rel.pipelineStatus, rel.kind) && (
                  <Select
                    label={t.employmentAttribution.label}
                    data-testid="employment-attribution-select"
                    hint={rel.employmentAttribution ? undefined : t.employmentAttribution.notStatedHint}
                    options={[
                      ...(rel.employmentAttribution ? [] : [{ value: '', label: t.employmentAttribution.notStated }]),
                      ...EMPLOYMENT_ATTRIBUTIONS.map((value) => ({ value, label: t.employmentAttribution.options[value] })),
                    ]}
                    value={rel.employmentAttribution ?? ''}
                    disabled={saving}
                    onChange={(e) => changeRelField(rel.id, { employmentAttribution: e.target.value })}
                  />
                )}
                {hasProjects && <Select
                  label={t.candidateDetail.project}
                  options={[{ value: '', label: t.candidateDetail.noProject }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
                  value={rel.project?.id ?? ''}
                  disabled={saving}
                  onChange={(e) => changeProject(rel.id, e.target.value)}
                />}
                {hasMentorship && <Select
                  label={t.candidateDetail.cohort}
                  options={[{ value: '', label: t.candidateDetail.noCohort }, ...notArchived(cohorts, rel.cohort?.id).map((c) => ({ value: c.id, label: c.name }))]}
                  value={rel.cohort?.id ?? ''}
                  disabled={saving}
                  onChange={(e) => changeRelField(rel.id, { cohortId: e.target.value || null })}
                />}
                <OptionsError of={[projectOptions, cohortOptions]} />
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">{t.candidateDetail.stageDeadline}</label>
                  <SavedDateInput
                    aria-label={t.candidateDetail.stageDeadline}
                    value={rel.stageDeadline ? rel.stageDeadline.slice(0, 10) : ''}
                    disabled={saving}
                    onSave={(day) => changeRelField(rel.id, { stageDeadline: day || null })}
                    data-testid="stage-deadline"
                    className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm"
                  />
                  {isStageOverdue({ stageDeadline: rel.stageDeadline, pipelineStatus: rel.pipelineStatus }, stages) && (
                    <p className="text-xs text-red-600 mt-1">{t.candidateDetail.overdue}</p>
                  )}
                </div>
              </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg" data-testid="relation-facts">
                  {rel.kind !== 'COACHING' && <Field label={t.candidateDetail.stage} value={label(rel.pipelineStatus)} />}
                  {isHire(rel.pipelineStatus, rel.kind) && <Field label={t.employmentAttribution.label} value={attributionText(rel.employmentAttribution)} />}
                  {hasProjects && <Field label={t.candidateDetail.project} value={rel.project?.name} />}
                  {hasMentorship && <Field label={t.candidateDetail.cohort} value={rel.cohort?.name} />}
                  <Field label={t.candidateDetail.stageDeadline} value={rel.stageDeadline ? formatDate(rel.stageDeadline, locale, { timeZone: 'UTC' }) : null} />
                </div>
              )}

              <FollowUpPanel
                relationId={rel.id}
                nextActionAt={rel.nextActionAt}
                nextActionNote={rel.nextActionNote}
                nextActionTime={rel.nextActionTime}
                pipelineStatus={rel.pipelineStatus}
                onSaved={load}
              />

              {/* The pair's meeting rhythm (#2014). */}
              {hasMentorship && <RelationCadencePanel relationId={rel.id} />}

              {/* The badge's 30 days, and the months before them (#1901). */}
              {hasMentorship && <RelationHealthHistory key={rel.id} relationId={rel.id} />}

              {/* The trial end (#2553): shown for a record in a trial stage or
                  one that carries a trial date; renders nothing otherwise. */}
              <TrialEndPanel
                relationId={rel.id}
                pipelineStatus={rel.pipelineStatus}
                trialStartedAt={rel.trialStartedAt}
                trialEndsAt={rel.trialEndsAt}
                canEdit={rel.status === 'ACTIVE'}
                onSaved={load}
              />

              {/* A won customer's notice period (#2841); DEAL_WON only. */}
              <ContractEndPanel
                relationId={rel.id}
                pipelineStatus={rel.pipelineStatus}
                contractEndsAt={rel.contractEndsAt}
                canEdit={rel.status === 'ACTIVE'}
                onSaved={load}
              />

              {/* The estimated monthly value (#2422), in a vertical with deal values only. */}
              {dealValues && <DealValuePanel relationId={rel.id} />}

              {(() => {
                const na = nextAction({ pipelineStatus: rel.pipelineStatus, lastInteractionAt: rel.lastContactAt ?? rel.interactions[0]?.date }, t.nextActions);
                const color = na.level === 'urgent' ? 'text-red-700 bg-red-50 border-red-200' : na.level === 'warn' ? 'text-amber-700 bg-amber-50 border-amber-200' : 'text-green-700 bg-green-50 border-green-200';
                return (
                  <div className={`inline-flex items-center gap-2 text-sm rounded-lg border px-3 py-1.5 ${color}`}>
                    <span className="font-medium">{t.candidateDetail.nextAction}:</span> {na.text}
                  </div>
                );
              })()}

              <div>
                <p className="text-sm font-semibold text-gray-700 mb-2">{t.candidateDetail.stageHistory} ({rel.statusChanges.length})</p>
                {rel.statusChanges.length === 0 ? (
                  <p className="text-xs text-gray-400">{t.candidateDetail.noChanges}</p>
                ) : (
                  <ol className="space-y-2">
                    {stageHistory.shown.map((sc) => (
                      <li key={sc.id} className="group flex items-center gap-2 text-sm border-l-2 border-blue-100 pl-3">
                        <span className="flex-1 min-w-0">
                          <span className="text-gray-400">{label(sc.fromStatus)}</span>
                          {' → '}
                          <span className="font-medium">{label(sc.toStatus)}</span>
                          <span className="text-xs text-gray-400"> · {sc.changedBy?.fullName ?? t.common.systemActor} · <RelativeTime date={sc.createdAt} /></span>
                        </span>
                        <May permission="pipeline.transition"><button
                          onClick={() => deleteHistory(sc.id, interpolate(t.candidateDetail.deleteEntryConfirm, { from: label(sc.fromStatus), to: label(sc.toStatus) }))}
                          title={t.candidateDetail.deleteEntry}
                          className="-m-1 p-1.5 text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button></May>
                      </li>
                    ))}
                  </ol>
                )}
                {stageHistory.more}

                {/* Manually add a correcting history entry */}
                <May permission="pipeline.transition">{!histOpen ? (
                  <button type="button" onClick={() => setHistOpen(true)} data-testid="stage-history-open" className="mt-2 text-xs text-blue-600 hover:underline">
                    + {t.candidateDetail.addEntry}
                  </button>
                ) : (
                <div data-testid="stage-history-form" className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-gray-100 bg-gray-50 p-3">
                  <div className="w-40">
                    <Select label={t.candidateDetail.from} options={stages.map((s) => ({ value: s.key, label: s.label }))} value={histFrom} onChange={(e) => setHistFrom(e.target.value)} />
                  </div>
                  <div className="w-40">
                    <Select label={t.candidateDetail.to} options={stages.map((s) => ({ value: s.key, label: s.label }))} value={histTo} onChange={(e) => setHistTo(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="history-date" className="block text-xs text-gray-500 mb-1">{t.candidateDetail.date}</label>
                    <input id="history-date"
                      type="date"
                      value={histDate}
                      max={new Date().toISOString().slice(0, 10)}
                      aria-describedby="history-hint"
                      onChange={(e) => setHistDate(e.target.value)}
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                    />
                  </div>
                  <Button
                    size="sm"
                    loading={histBusy}
                    // The server drops a step that goes nowhere; without a date the step starts at the current stage.
                    disabled={histTo === (histDate ? histFrom : rel.pipelineStatus) || histDate > new Date().toISOString().slice(0, 10)}
                    onClick={() => requestHistoryAdd(rel.id)}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    {t.candidateDetail.addEntry}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={histBusy} onClick={() => setHistOpen(false)}>
                    {t.common.cancel}
                  </Button>
                  <p id="history-hint" className="basis-full text-xs text-gray-500">{t.candidateDetail.addEntryHint}</p>
                </div>)}</May>
              </div>

              <div>
                <p className="text-sm font-semibold text-gray-700 mb-2">{t.candidateDetail.interactions} ({rel.interactions.length})</p>
                {rel.interactions.length === 0 ? (
                  <p className="text-xs text-gray-400">{t.candidateDetail.noInteractions}</p>
                ) : (
                  <div className="space-y-2">
                    {interactionList.shown.map((i) => (
                      <div key={i.id} className="flex items-start gap-2 text-sm">
                        <InteractionTypeBadge type={i.type} className="text-xs flex-shrink-0" />
                        <div>
                          <CallDetailsLine row={i} />
                          <p lang={contentLang(i.notes)} className="text-gray-700">{i.notes}</p>
                          <AutoLoggedBadge autoLogged={i.autoLogged} className="text-xs mt-1" />
                          {/* Usually a day picked in a date input (AddInteractionForm), not an instant — it stays a date. */}
                          <p className="text-xs text-gray-400">{formatDate(i.date, locale)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {interactionList.more}
                <May permission="relation.write"><AddInteractionForm relationId={rel.id} onAdded={load} /></May>
              </div>
            </div>
          )}
        </Card>
        {/* The merged history (#1702) sits directly under the relation card: the
            stage-history list above stays, this adds everything around it. */}
        {rel && <div id="timeline" className={SECTION}><RelationTimeline relationId={rel.id} /></div>}
        <div className={PAIR}>
        {rel && hasPlacements && wholeOrg && (
          <div id="offers" className={SECTION}><OfferManagementPanel
            relationId={rel.id}
            menteeName={user.fullName}
            companyId={rel.company?.id ?? null}
            companyName={rel.company?.name}
            pipelineStatus={rel.pipelineStatus}
            stages={stages}
            onMoveToStage={(stageKey) => requestStageChange(rel.id, stageKey, rel.kind)}
          /></div>
        )}
        {/* The hiring side (#1398): companies, roles, applications and interview
            requests — independent of a relation, so a candidate without one shows it too. */}
        {hasPlacements && wholeOrg && <CandidateHiringPanel candidateId={id} />}
        </div>
        {rel && <div id="meeting" className={SECTION}><MeetingSchedulerPanel relationId={rel.id} menteeName={user.fullName} menteeTimezone={user.timezone ?? null} /></div>}
        <div className={PAIR}>
        {rel && hasEvaluations && <div id="evaluations" className={SECTION}><EvaluationPanel relationId={rel.id} /></div>}
        {rel && hasMentorship && <div id="goals" className={SECTION}><GoalsPanel relationId={rel.id} short /></div>}
        </div>
        {/* The pairing's audit record (#1789); draws nothing for a reader without audit.read. */}
        {rel && hasMentorship && wholeOrg && <MatchDecisionPanel relationId={rel.id} />}
        {/* Answers to the org's own questions (#1803); nothing when none is asked. */}
        {wholeOrg && <FormAnswersPanel userId={id} />}
        {hasMentorship && <PersonGroupSessions userId={id} board="/admin/events" />}
        {wholeOrg && <UserActivityPanel userId={id} />}
        </div>

        {/* Under the profile from xl: what is kept about the person. */}
        <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-2 xl:col-start-1 xl:flex xl:flex-col xl:items-stretch" data-testid="record-side">
        <RecordAttributesCard userId={id} />
        <div id="notes" className={SECTION}><PersonNotesPanel userId={id} relationId={hasMentorship ? activeRelationId : null} /></div>
        <div id="todos" className={SECTION}><PersonTodos userId={id} fullName={user?.fullName} /></div>
        {rel && hasMentorship && canIssueCertificate(rel, stages) && (
          <Card data-testid="certificate-card">
            <CardHeader><CardTitle>{t.certificate.title}</CardTitle></CardHeader>
            <CertificateGenerator
              relationId={rel.id}
              eligible
              mentee={{ fullName: user.fullName, skills: user.skills }}
              mentor={{ fullName: rel.mentor.fullName }}
              companyName={rel.company?.name ?? null}
              startDate={rel.startDate}
              completedAt={rel.completedAt}
              onGenerated={load}
            />
          </Card>
        )}
        {/* The anchor a blocked stage move links to (#1590). */}
        <div id="documents" className={SECTION}>
          <DocumentsManager targetUserId={id} />
        </div>
        <RecordHistoryPanel recordId={id} />
        {user?.role === 'MENTEE' && (
          <May permission="user.merge"><Link href={`/admin/duplicates?with=${id}`} data-testid="merge-candidate" className="text-sm text-blue-600 hover:underline dark:text-blue-300">
            {t.candidateDetail.mergeWith}
          </Link></May>
        )}
        {user && <May permission="user.erase"><CandidateEraseDangerZone userId={id} fullName={user.fullName} onAnonymized={load} /></May>}
        </div>
      </div>

      <DropoffReasonDialog
        open={!!pendingMove}
        stageLabel={pendingMove ? label(pendingMove.toStatus) : ''}
        loading={saving || histBusy}
        onConfirm={confirmPendingMove}
        onCancel={() => setPendingMove(null)}
      />
      <EmploymentAttributionDialog
        open={!!pendingHire}
        stageLabel={pendingHire ? label(pendingHire.toStatus) : ''}
        loading={saving}
        onConfirm={confirmPendingHire}
        onCancel={() => setPendingHire(null)}
      />
    </div>
  );
}
