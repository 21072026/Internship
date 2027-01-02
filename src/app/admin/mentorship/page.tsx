'use client';
import { useRangePick, withRows } from '@/lib/rangePick';
import { notArchived } from '@/lib/notArchived';
import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { NoMatches } from '@/components/ui/NoMatches';
import { EmptyState } from '@/components/ui/EmptyState';
import { WaitingInvitations } from '@/components/WaitingInvitations';
import { MeetingsToComeField, useMeetingsToCome } from '@/components/MeetingsToComeField';
import { useT, useLocale } from "@/i18n/client";
import { UNASSIGNED_PROGRAM } from '@/lib/programFilterRule';
import { mentorshipAssignmentError } from "@/lib/mentorshipAssignmentError";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { parseGateBody, type GateInfo } from "@/lib/upgradePrompt";
import Link from "next/link";
import { RelationHealthBadge, useRelationHealth } from "@/components/HealthBadge";

import { useState, useEffect, useCallback } from 'react';
import { AGREEMENT_STATUSES, type AgreementStatus } from '@/lib/mentoringAgreementRule';
import { Card } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MentorshipRequestQueue } from '@/components/admin/MentorshipRequestQueue';
import { GroupRelationDialog } from '@/components/admin/GroupRelationDialog';
import { RelationParticipantsPanel } from '@/components/admin/RelationParticipantsPanel';
import { PersonPicker, type PickedPerson } from '@/components/ui/PersonPicker';
import { PICKER_ROLES } from '@/lib/userPickerQuery';
import { Select } from '@/components/ui/Select';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { ListSortSelect } from '@/components/ListSortSelect';
import { SelectMatching } from '@/components/admin/SelectMatching';
import { LIST_SORTS } from '@/lib/listSort';
import { dueOrderBy, dueSort } from '@/lib/dueOrder';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { DoubledMentors } from '@/components/admin/DoubledMentors';
import { SavedViews } from '@/components/SavedViews';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { BookOpen, Plus } from 'lucide-react';
import { formatDate } from '@/lib/relativeTime';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { formatMentorAvailability } from '@/lib/mentorAvailabilityLabel';
import type { MentorAvailability } from '@/lib/mentorAvailability';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { RelationLifecycleControls } from '@/components/RelationLifecycleControls';
import { effectiveLifecycleState } from '@/lib/relationLifecycle';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';

const STATUS_FILTERS = ['ALL', 'ACTIVE', 'PAUSED', 'COMPLETED', 'ENDED'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
import { CADENCE_PRESETS_WEEKS, DURATION_PRESETS_MONTHS, cadenceLabel, monthsLabel } from '@/lib/relationSchedule';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { FollowUpChip } from '@/components/FollowUpChip';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { FOLLOW_UP_LATE_FILTER, NO_FOLLOW_UP_FILTER, OWNER_OFF_FILTER, QUIET_FILTER } from '@/lib/unassignedCandidates';
import { BULK_EXTEND_MAX, ENDING_FILTER, daysUntilEnd, originalDurationMonths } from '@/lib/relationEnding';
import { useSave } from '@/lib/useSave';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { CertificatesBar } from '@/components/admin/CertificatesBar';
import { CERTIFICATE_MISSING_FILTER } from '@/lib/certificateTemplates';
import { ExtendPairsBar } from '@/components/admin/ExtendPairsBar';
import { useListState, useListScroll } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { loadJson } from '@/lib/loadJson';
import { useOptions } from '@/lib/useOptions';
import { OptionsError } from '@/components/ui/OptionsError';
import { May, useMay, useWholeOrg } from '@/lib/adminTierClient';
import { useHasCapability } from '@/lib/capabilitiesClient';
import { EVALUATION_DUE_FILTER } from '@/lib/evaluationDueRule';

// The assign dropdowns show a name plus capacity/availability (#942), so this
// asks the API for the `mentorAvailability` field set — still no email/phone/
// university in the response (#855).
interface User {
  id: string;
  fullName: string;
  role: string;
  mentorCapacity: number | null;
  activeMenteeCount: number;
  availability: MentorAvailability;
}

interface Company {
  id: string;
  name: string;
  archivedAt?: string | null;
}

interface MentorshipRelation {
  id: string;
  status: string;
  startDate: string;
  expectedEndDate?: string | null;
  // How the pairing ended, when COMPLETED does not say it (#1801/#2289). The
  // list shows it, because a pairing the mentee left is not a pairing that
  // finished and a row that renders both as "Completed" is the falsehood these
  // workflows exist to remove.
  lifecycleState?: string | null;
  // ONE_TO_ONE | GROUP | … (#1804); a GROUP shows its members below the card.
  relationType?: string;
  // Why it ended (#1774): the badge's tooltip.
  endReasonCode?: string | null;
  mentor: { id: string; fullName: string; email: string };
  mentee: { id: string; fullName: string; email: string };
  company: { id: string; name: string } | null;
  _count: { interactions: number };
  // Absent for a reader the follow-up is not shown to.
  nextActionAt?: string | null;
  lastContactAt?: string | null;
  // Only under `attention=evaluation-due`.
  openEvaluations?: { type: string; dueAt: string }[];
  // The mentoring agreement against the version in force (#1792) — a report
  // column; absent for a vertical without pairs.
  agreementStatus?: AgreementStatus | null;
}

/**
 * The pairing whose mentor is being changed (#2289). A minimal shape, not a
 * MentorshipRelation: the same dialog is opened from the assign form's
 * `already_mentored` refusal, where all the server gives us is the relation id
 * and the current mentor's name — the mentor's own id is unknown there, and the
 * server refuses `same_mentor` anyway.
 */
interface TransferTarget {
  relationId: string;
  menteeId: string | null;
  menteeName: string;
  mentorId: string | null;
  mentorName: string | null;
}

/** The expected role for a picker first, everyone else after, names sorted. */
function sortForPicker(users: User[], expected: string): User[] {
  return [...users].sort((a, b) => {
    if ((a.role === expected) !== (b.role === expected)) return a.role === expected ? -1 : 1;
    return a.fullName.localeCompare(b.fullName);
  });
}

/** What `?transfer=<relationId>` needs of a pairing to open its dialog. */
interface TransferLink {
  id: string;
  status: string;
  mentee?: { id: string; fullName: string } | null;
  mentor?: { id: string; fullName: string } | null;
}

const ATTENTION_FILTERS = ['', FOLLOW_UP_LATE_FILTER, NO_FOLLOW_UP_FILTER, QUIET_FILTER, OWNER_OFF_FILTER, ENDING_FILTER, EVALUATION_DUE_FILTER, CERTIFICATE_MISSING_FILTER] as const;

/** The agreed end of a live pair and, once it is due, the extension by its original length. */
function PairEnd({ id, start, end, ask, onExtended }: { id: string; start: string; end: string; ask: boolean; onExtended: () => void }) {
  const t = useT();
  const s = t.relationSchedule;
  const locale = useLocale();
  const toast = useToast();
  const send = useSave();
  const [busy, setBusy] = useState(false);
  const day = (value: string) => formatDate(value, locale, { timeZone: 'UTC' });
  const passed = daysUntilEnd(new Date(end), new Date()) < 0;
  const extend = async () => {
    setBusy(true);
    const res = await send(`/api/mentorship/${id}/extend`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    setBusy(false);
    if (!res.ok) return;
    const { expectedEndDate } = (await res.json()) as { expectedEndDate: string };
    toast(s.endsOn.replace('{date}', day(expectedEndDate)));
    onExtended();
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid={`mentorship-end-${id}`}>
      {s.endsOn.replace('{date}', day(end))}
      {passed && <Badge variant="warning">{s.endPassed}</Badge>}
      {(passed || ask) && (
        <May permission="relation.write">
          <Button size="sm" variant="outline" loading={busy} onClick={() => void extend()} data-testid={`mentorship-extend-${id}`}>
            {s.extendBy.replace('{n}', String(originalDurationMonths(new Date(start), new Date(end))))}
          </Button>
        </May>
      )}
    </span>
  );
}

export default function MentorshipPage() {
  const t = useT();
  const toast = useToast();
  const hasEvaluations = useHasCapability('evaluations');
  const write = useAdminWrite();
  const locale = useLocale();
  const [relations, setRelations] = useState<MentorshipRelation[]>([]);
  const [total, setTotal] = useState(0);
  const [mentors, setMentors] = useState<User[]>([]);
  // The mentee field searches the server (#1437); this is the one it picked.
  const [pickedMentee, setPickedMentee] = useState<PickedPerson | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  // The org's programmes (#1626): the list filter and the assignment field.
  // Empty when the caller may not list them (a PROGRAM_ADMIN today) — then
  // neither control renders, and the server scope still decides what is seen.
  const programOptions = useOptions<{ id: string; name: string; archivedAt?: string | null }>('/api/cohorts', 'cohorts');
  const programs = programOptions.items;
  const openPrograms = notArchived(programs);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const openAssign = () => {
    // A stale refusal from the last attempt must not greet the next one.
    setFormError('');
    setFormGate(null);
    setAssignBlocked(null);
    setShowForm(true);
  };
  const assignDialogRef = useModalFocus<HTMLDivElement>(showForm, () => setShowForm(false));
  const [formData, setFormData] = useState({ mentorId: '', menteeId: '', companyId: '', cohortId: '', durationMonths: '', cadenceWeeks: '' });
  // An admin of a few programmes may only match inside one of them.
  const wholeOrg = useWholeOrg();
  const programNeeded = !wholeOrg;
  const assignProgram = formData.cohortId || (programNeeded && openPrograms.length === 1 ? openPrograms[0].id : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  // The plan's active-mentorship cap renders the upgrade prompt (#1745).
  const [formGate, setFormGate] = useState<GateInfo | null>(null);
  // Filters and page live in the address (docs/lists.md).
  const { values, set, page, setPage } = useListState({ status: 'ALL', attention: '', agreement: '', program: '', search: '', sort: '', page: '1' });
  const { search, program: programFilter } = values;
  const sort = dueSort(values.sort, values.attention);
  // ACTIVE is the coarse live status (paused included); COMPLETED, PAUSED and
  // ENDED are lifecycle states (#1774) — a completion is never an early end.
  const statusFilter = knownValue<StatusFilter>(values.status, STATUS_FILTERS, 'ALL');
  const agreementFilter = knownValue<AgreementStatus | ''>(values.agreement, AGREEMENT_STATUSES, '');
  const attentionFilter = knownValue(values.attention, ATTENTION_FILTERS, '');
  const PAGE_SIZE = 20;
  // The pairs waiting for somebody, or those of one programme, can be written to, extended or completed together; a pick that left the page is none.
  const [toExtend, setToExtend] = useState<string[]>([]);
  const extending = useMay('relation.write') && wholeOrg && (attentionFilter !== '' || programFilter !== '');
  const certifying = attentionFilter === CERTIFICATE_MISSING_FILTER;
  const endingIds = relations.filter((r) => certifying || r.status === 'ACTIVE').map((r) => r.id);
  const pick = useRangePick(endingIds, (rows, on) => setToExtend(withRows(toExtend, rows, on)));
  useLastPage(loading || failed ? null : relations, total, PAGE_SIZE, page, setPage);
  // Confirmation held for a picked mentor whose server-reported
  // availability.status is at_capacity/not_accepting (#942) — read straight
  // off the `mentors` list already fetched from /api/users?view=mentorAvailability,
  // never recomputed here.
  const [pendingConfirm, setPendingConfirm] = useState<'at_capacity' | 'not_accepting' | null>(null);
  // Change mentor (#2289): the target pairing, the form, and the outcome line.
  const [transferTarget, setTransferTarget] = useState<TransferTarget | null>(null);
  const [transferData, setTransferData] = useState({ toMentorId: '', reasonCode: '', reasonNote: '' });
  const [transferError, setTransferError] = useState('');
  const [transferring, setTransferring] = useState(false);
  // Which of the two things the server did — 'corrected' or 'transferred' — is
  // its answer, not a guess here: the admin needs to know whether a record was
  // closed behind them.
  const transferMeetings = useMeetingsToCome(transferTarget?.relationId ?? null);
  const transferDialogRef = useModalFocus<HTMLDivElement>(transferTarget !== null, () =>
    setTransferTarget(null)
  );
  // The mentor named by an `already_mentored` refusal, so the assign dialog can
  // offer the change instead of only reporting the wall (#2289).
  const [assignBlocked, setAssignBlocked] = useState<{ relationId: string; mentorName: string | null } | null>(null);

  // Who waits for a mentor stands above the list. The list is shown once that is
  // read, or the queue would push it down under the pointer.
  const [queueRead, setQueueRead] = useState(false);
  const markQueueRead = useCallback(() => setQueueRead(true), []);
  const mayReadQueue = useMay('program.read');
  const listReady = queueRead || !mayReadQueue || !wholeOrg;
  useListScroll(!loading && listReady);

  // Health of the active pairs on this page (#1904) — one batched read.
  const health = useRelationHealth(relations.filter((r) => r.status === 'ACTIVE').map((r) => r.id));

  // What the list asks for, page aside; the CSV file asks for the same.
  const listQuery = new URLSearchParams({
    ...(statusFilter === 'ACTIVE' ? { status: 'ACTIVE' } : statusFilter !== 'ALL' ? { lifecycle: statusFilter } : {}),
    ...(search ? { search } : {}),
    ...(attentionFilter ? { attention: attentionFilter } : {}),
    ...(agreementFilter ? { agreement: agreementFilter } : {}),
    ...(programFilter ? { program: programFilter } : {}),
    sort,
  }).toString();

  // What was ticked under one filter is not acted on under another.
  useEffect(() => setToExtend([]), [listQuery]);
  // Only live pairs are extended, so the whole list is offered where it holds no others; every
  // `attention` filter names one kind of pair.
  const onlyLive = statusFilter === 'ACTIVE' || attentionFilter !== '';

  const beginRequest = useLatestRequest();
  const fetchRelations = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    try {
      const params = new URLSearchParams(listQuery);
      params.set('lastContact', '1');
      params.set('page', String(page));
      params.set('pageSize', String(PAGE_SIZE));
      const res = await fetch(`/api/mentorship?${params}`);
      if (!isLatest()) return;
      // A programme from an old link (deleted since): every programme, not an error.
      if (res.status === 404 && programFilter) { set({ program: '' }); return; }
      if (!res.ok) throw new Error('load');
      const data = await res.json();
      if (!isLatest()) return;
      setFailed(false);
      setRelations(data.relations || []);
      setTotal(typeof data.total === 'number' ? data.total : (data.relations?.length ?? 0));
    } catch {
      if (isLatest()) setFailed(true);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [beginRequest, listQuery, programFilter, page, set]);

  const fetchPickers = async () => {
    try {
      const [usersRes, companiesRes] = await Promise.all([
        // The mentor pickers only (#1437): admins and mentors, a handful of
        // rows. The mentee side is a server-side search — this used to download
        // every user in the tenant, COMPANY/SOURCE included, to fill both lists.
        fetch('/api/users?view=mentorAvailability&roles=ADMIN,MENTOR'),
        // `all=1`: the company picker offers every company, not one page (#2437).
        fetch('/api/companies?all=1&view=names'),
      ]);
      if (!usersRes.ok || !companiesRes.ok) throw new Error('pickers');
      const [usersData, companiesData] = await Promise.all([usersRes.json(), companiesRes.json()]);
      // Admins mentor too (#1141); `sortForPicker` keeps mentors first. The
      // mentee picker offers admins and mentors as well (a mentor can be
      // mentored in turn), with mentees first — see the PersonPicker below.
      setMentors(sortForPicker(usersData.users || [], 'MENTOR'));
      setCompanies(companiesData.companies || []);
    } catch {
      setError(t.mentorships.loadFailed);
    }
  };

  useEffect(() => {
    fetchPickers();
  }, []);

  // /admin/health links here with ?transfer=<relationId> when a pair's mentor
  // account is deactivated (#1902): open the change-mentor dialog for that
  // pairing straight away, whatever page of the list it would sit on.
  useEffect(() => {
    const relationId = new URLSearchParams(window.location.search).get('transfer');
    if (!relationId) return;
    void loadJson<{ relation?: TransferLink }>(`/api/mentorship/${encodeURIComponent(relationId)}`)
      .then((got) => {
        // The link promised a dialog: without the pairing, say that it did not come.
        if (got.state === 'failed') { setError(t.mentorships.loadFailed); return; }
        const rel = got.state === 'ok' ? got.data.relation : null;
        if (!rel || rel.status !== 'ACTIVE') return;
        openTransfer({
          relationId: rel.id,
          menteeId: rel.mentee?.id ?? null,
          menteeName: rel.mentee?.fullName ?? '',
          mentorId: rel.mentor?.id ?? null,
          mentorName: rel.mentor?.fullName ?? null,
        });
      });
    // Once, on arrival.
  }, [t.mentorships.loadFailed]);

  useEffect(() => {
    const timeout = setTimeout(fetchRelations, 300);
    return () => clearTimeout(timeout);
  }, [fetchRelations]);

  const handleCreate = async () => {
    if (!formData.mentorId || !formData.menteeId) {
      setFormError(t.mentorships.mentorMenteeRequired);
      return;
    }
    setSubmitting(true);
    setFormError('');
    setFormGate(null);
    setAssignBlocked(null);
    try {
      const res = await fetch('/api/mentorship', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mentorId: formData.mentorId,
          menteeId: formData.menteeId,
          companyId: formData.companyId || undefined,
          cohortId: assignProgram || undefined,
          // The agreed duration and rhythm (#1784); left out → the org's defaults.
          ...(formData.durationMonths ? { durationMonths: Number(formData.durationMonths) } : {}),
          ...(formData.cadenceWeeks ? { expectedMeetingIntervalWeeks: Number(formData.cadenceWeeks) } : {}),
        }),
      });
      if (!res.ok) {
        // Switch on the body's `code`, never on the status: 409 is
        // already_mentored (#419) today but the route also answers 403 for the
        // plan gate, and a future 409 may mean something else. The server's
        // `error` string is English literal text and is never rendered — the
        // shared resolver translates every code this route can answer,
        // including the plan gate's quota sentence (#2283 follow-up).
        const body = await res.json().catch(() => ({}));
        const wall = parseGateBody(body);
        setFormGate(wall);
        setFormError(wall ? '' : mentorshipAssignmentError(t, body, t.mentorships.assignFailed));
        // A correct refusal the admin could not act on is how people learn to
        // fake a completion (#2289): the route names the current mentor and
        // their relation, so offer the change right here instead of leaving
        // them to work out the close-then-assign sequence.
        if (body?.code === 'already_mentored' && body.activeRelationId) {
          setAssignBlocked({ relationId: body.activeRelationId, mentorName: body.activeMentorName ?? null });
        }
        return;
      }
      await fetchRelations();
      toast(t.mentorships.createdNote);
      setShowForm(false);
      setFormData({ mentorId: '', menteeId: '', companyId: '', cohortId: '', durationMonths: '', cadenceWeeks: '' });
      setPickedMentee(null);
    } catch {
      setFormError(t.mentorships.assignFailed);
    } finally {
      setSubmitting(false);
    }
  };

  // Gate before handleCreate (#942): interrupts with a confirmation dialog
  // only when the picked mentor's own availability.status is at_capacity/
  // not_accepting. An available mentor — or a picker that failed to load
  // availability at all — goes straight through, same as before #942.
  const submitCreate = () => {
    if (!formData.mentorId || !formData.menteeId) {
      setFormError(t.mentorships.mentorMenteeRequired);
      return;
    }
    if (programNeeded && !assignProgram) {
      setFormError(t.mentorships.programMissing);
      return;
    }
    const status = mentors.find((m) => m.id === formData.mentorId)?.availability?.status;
    if (status === 'at_capacity' || status === 'not_accepting') {
      setPendingConfirm(status);
      return;
    }
    handleCreate();
  };

  const confirmCreate = () => {
    setPendingConfirm(null);
    handleCreate();
  };

  // Reassign (or clear) the company on an existing mentorship. The backend PUT
  // already accepts companyId; this just exposes it in the UI.
  const handleChangeCompany = async (id: string, companyId: string) => {
    const res = await write(`/api/mentorship/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId: companyId || null }),
    });
    if (res.ok) toast(t.mentorships.companySavedNote);
    await fetchRelations();
  };

  const openTransfer = (target: TransferTarget, presetMentorId = '') => {
    setTransferError('');
    setTransferData({ toMentorId: presetMentorId, reasonCode: '', reasonNote: '' });
    setTransferTarget(target);
  };

  const submitTransfer = async () => {
    if (!transferTarget) return;
    // Client-side mirrors of the server's own refusals, so the common mistakes
    // cost no round trip. The server re-checks all three — this is convenience,
    // not the rule (src/app/api/mentorship/[id]/transfer/route.ts).
    if (!transferData.toMentorId) {
      setTransferError(t.changeMentor.selectNewMentor);
      return;
    }
    if (!transferData.reasonCode) {
      setTransferError(t.changeMentor.reasonRequired);
      return;
    }
    if (transferData.reasonCode === 'other' && !transferData.reasonNote.trim()) {
      setTransferError(t.changeMentor.noteRequired);
      return;
    }
    setTransferring(true);
    setTransferError('');
    try {
      const res = await fetch(`/api/mentorship/${transferTarget.relationId}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toMentorId: transferData.toMentorId,
          reasonCode: transferData.reasonCode,
          reasonNote: transferData.reasonNote.trim() || undefined,
          cancelMeetings: transferMeetings.cancel || undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Same shared resolver as the assign dialog: switch on `code`, never on
        // the status, and never render the server's English `error` literal.
        setTransferError(mentorshipAssignmentError(t, body, t.changeMentor.failed));
        return;
      }
      // Say which of the two things happened. An admin who is not told whether
      // a pairing was closed behind them has to go and look.
      const template =
        body.mode === 'corrected' ? t.changeMentor.correctedResult : t.changeMentor.transferredResult;
      toast(
        template
          .replace('{mentee}', transferTarget.menteeName)
          .replace('{mentor}', String(body.mentorName ?? ''))
      );
      setTransferTarget(null);
      setAssignBlocked(null);
      setShowForm(false);
      await fetchRelations();
    } catch {
      setTransferError(t.changeMentor.failed);
    } finally {
      setTransferring(false);
    }
  };

  // Someone whose role isn't the one this picker is for carries a role suffix, so
  // "assign a mentor's mentor" is a deliberate choice rather than a surprise. The
  // person already picked on the other side drops out — nobody mentors themselves.
  const roleSuffix = (role: string, expected: string) =>
    role === expected
      ? ''
      : ` · ${role === 'ADMIN' ? t.modeSwitch.admin : role === 'MENTOR' ? t.modeSwitch.mentor : t.modeSwitch.mentee}`;
  // Full or paused mentors stay in the list and stay selectable (#942) — the
  // capacity/status suffix is advisory only, never a filter or a disable.
  const mentorOptions = mentors
    .filter((m) => m.id !== formData.menteeId)
    .map((m) => ({
      value: m.id,
      label: `${m.fullName}${roleSuffix(m.role, 'MENTOR')} · ${formatMentorAvailability(m, t.mentorAvailability)}`,
    }));
  const companyOptions = (current?: string) => [
    { value: '', label: t.mentorships.noCompany },
    ...notArchived(companies, current).map((c) => ({ value: c.id, label: c.name })),
  ];
  // The change-mentor picker drops the two people it cannot be: the mentee, and
  // the mentor they already have. Full or paused mentors stay selectable here
  // for the same reason as above, and one more: an admin moving a mentee off a
  // mentor who left has to be able to put them somewhere.
  const transferMentorOptions = mentors
    .filter((m) => m.id !== transferTarget?.mentorId && m.id !== transferTarget?.menteeId)
    .map((m) => ({
      value: m.id,
      label: `${m.fullName}${roleSuffix(m.role, 'MENTOR')} · ${formatMentorAvailability(m, t.mentorAvailability)}`,
    }));
  // Order fixed here, not by iterating the reason dictionary: the two admin-only
  // codes belong at the end, and `wrong_assignment` is the one an admin reaches
  // for most (they just picked the wrong name), so it leads them.
  const END_REASON_ORDER = [
    'wrong_assignment',
    'mentor_unavailable',
    'no_fit',
    'changed_goals',
    'mentee_request',
    'other',
  ] as const;
  const reasonOptions = END_REASON_ORDER.map((code) => ({
    value: code,
    label: t.changeMentor.reasons[code],
  }));

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && (search !== '' || statusFilter !== 'ALL' || agreementFilter !== '') ? resultCountMessage(t.a11y, total) : null);

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.mentorships.title}</h1>
          <p className="text-gray-500 mt-1">{t.mentorships.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <ExportCsvLink dataset="mentorships" qs={listQuery} />
        <GroupRelationDialog mentors={mentors} onCreated={fetchRelations} />
        <May permission="relation.write" wholeOrg={programs.length === 0}><Button
          onClick={openAssign}
        >
          <Plus className="h-4 w-4" />
          {t.mentorships.assign}
        </Button></May>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>
      )}

      <May permission="program.read" wholeOrg><MentorshipRequestQueue mentors={mentors} onApproved={() => fetchRelations()} onRead={markQueueRead} /></May>

      {/* Create Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div
            ref={assignDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mentorship-assign-title"
            tabIndex={-1}
            className="bg-white rounded-2xl p-6 w-full max-w-md"
          >
            <h2 id="mentorship-assign-title" className="text-xl font-bold text-gray-900 mb-6">{t.mentorships.assign}</h2>
            {formError && (
              <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{formError}</div>
            )}
            {formGate && <UpgradePrompt gate={formGate} viewer="admin" className="mb-4" />}
            {assignBlocked && (
              <div
                data-testid="assign-blocked-offer"
                className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-sm"
              >
                {assignBlocked.mentorName && (
                  <p className="mb-2">
                    {t.changeMentor.alreadyMentoredOffer.replace('{mentor}', assignBlocked.mentorName)}
                  </p>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="change-mentor-instead"
                  onClick={() => {
                    // The assign dialog steps aside — two stacked modals would
                    // both be aria-modal and trap focus against each other.
                    setShowForm(false);
                    openTransfer(
                      {
                        relationId: assignBlocked.relationId,
                        menteeId: formData.menteeId || null,
                        menteeName: pickedMentee?.fullName ?? t.mentorships.mentee,
                        // Unknown from a 409 body — see TransferTarget. The
                        // picker therefore cannot pre-drop the current mentor,
                        // and the server answers `same_mentor` if they are picked.
                        mentorId: null,
                        mentorName: assignBlocked.mentorName,
                      },
                      // The mentor the admin had already chosen carries over —
                      // that is the assignment they were trying to make.
                      formData.mentorId
                    );
                  }}
                >
                  {t.changeMentor.changeInstead}
                </Button>
              </div>
            )}
            <div className="space-y-4">
              <SearchSelect
                label={t.mentorships.mentor}
                testId="assign-mentor"
                required
                options={mentorOptions}
                placeholder={t.mentorships.selectMentor}
                value={formData.mentorId}
                onChange={(mentorId) => setFormData((p) => ({ ...p, mentorId }))}
              />
              <PersonPicker
                label={t.mentorships.mentee}
                testId="assign-mentee"
                required
                roles={PICKER_ROLES}
                preferRole="MENTEE"
                placeholder={t.mentorships.selectMentee}
                value={formData.menteeId}
                selectedName={pickedMentee?.fullName}
                excludeIds={formData.mentorId ? [formData.mentorId] : []}
                describe={(m) => roleSuffix(m.role, 'MENTEE')}
                onChange={(m) => {
                  setPickedMentee(m);
                  setFormData((p) => ({ ...p, menteeId: m?.id ?? '' }));
                }}
              />
              <SearchSelect
                label={t.mentorships.companyOptional}
                testId="assign-company"
                options={companyOptions()}
                value={formData.companyId}
                onChange={(companyId) => setFormData((p) => ({ ...p, companyId }))}
              />
              <OptionsError of={[programOptions]} testId="assign-program-error" />
              {openPrograms.length > 0 && (
                <Select
                  label={programNeeded ? t.mentorships.programNeeded : t.mentorships.programOptional}
                  required={programNeeded}
                  options={[{ value: '', label: programNeeded ? '—' : t.mentorships.noProgram }, ...openPrograms.map((c) => ({ value: c.id, label: c.name }))]}
                  value={assignProgram}
                  onChange={(e) => setFormData((p) => ({ ...p, cohortId: e.target.value }))}
                  data-testid="assign-program"
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  label={t.relationSchedule.duration}
                  options={[
                    { value: '', label: t.relationSchedule.useDefault },
                    ...DURATION_PRESETS_MONTHS.map((n) => ({ value: String(n), label: monthsLabel(t.relationSchedule, n) })),
                  ]}
                  value={formData.durationMonths}
                  onChange={(e) => setFormData((p) => ({ ...p, durationMonths: e.target.value }))}
                  data-testid="assign-duration"
                />
                <Select
                  label={t.relationSchedule.cadence}
                  options={[
                    { value: '', label: t.relationSchedule.useDefault },
                    ...CADENCE_PRESETS_WEEKS.map((n) => ({ value: String(n), label: cadenceLabel(t.relationSchedule, n) })),
                  ]}
                  value={formData.cadenceWeeks}
                  onChange={(e) => setFormData((p) => ({ ...p, cadenceWeeks: e.target.value }))}
                  data-testid="assign-cadence"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <Button variant="outline" onClick={() => setShowForm(false)}>{t.common.cancel}</Button>
              <Button onClick={submitCreate} loading={submitting}>{t.mentorships.assignSubmit}</Button>
            </div>
          </div>
        </div>
      )}

      {/* Change mentor (#2289) — one dialog for both outcomes; which one applies
          is the server's call, decided from the pairing's own history. */}
      {transferTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div
            ref={transferDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-mentor-title"
            tabIndex={-1}
            data-testid="change-mentor-dialog"
            className="bg-white rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto"
          >
            <h2 id="change-mentor-title" className="text-xl font-bold text-gray-900 mb-2">
              {t.changeMentor.title}
            </h2>
            <p className="text-sm text-gray-500 mb-4">
              {t.changeMentor.context
                .replace('{mentee}', transferTarget.menteeName)
                .replace('{mentor}', transferTarget.mentorName ?? t.common.none)}
            </p>
            <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg p-3 mb-4">
              {t.changeMentor.hint}
            </p>
            {transferError && (
              <div role="alert"
                data-testid="change-mentor-error"
                className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm"
              >
                {transferError}
              </div>
            )}
            <div className="space-y-4">
              <SearchSelect
                label={t.changeMentor.newMentor}
                required
                testId="change-mentor-select"
                options={transferMentorOptions}
                placeholder={t.changeMentor.selectNewMentor}
                value={transferData.toMentorId}
                onChange={(toMentorId) => setTransferData((p) => ({ ...p, toMentorId }))}
              />
              <Select
                label={t.changeMentor.reason}
                required
                data-testid="change-mentor-reason"
                options={reasonOptions}
                placeholder={t.changeMentor.selectReason}
                value={transferData.reasonCode}
                onChange={(e) => setTransferData((p) => ({ ...p, reasonCode: e.target.value }))}
              />
              <div>
                <label htmlFor="change-mentor-note" className="block text-sm font-medium text-gray-700 mb-1">
                  {t.changeMentor.note}
                </label>
                <textarea
                  id="change-mentor-note"
                  data-testid="change-mentor-note"
                  rows={3}
                  value={transferData.reasonNote}
                  onChange={(e) => setTransferData((p) => ({ ...p, reasonNote: e.target.value }))}
                  placeholder={t.changeMentor.notePlaceholder}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              <MeetingsToComeField {...transferMeetings} />
              <p className="text-xs text-gray-500">{t.changeMentor.privacy}</p>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <Button variant="outline" onClick={() => setTransferTarget(null)}>
                {t.common.cancel}
              </Button>
              <Button onClick={submitTransfer} loading={transferring} data-testid="change-mentor-submit">
                {t.changeMentor.submit}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingConfirm !== null}
        message={pendingConfirm === 'at_capacity' ? t.assignMentor.confirmAtCapacity : t.assignMentor.confirmNotAccepting}
        cancelLabel={t.common.cancel}
        confirmLabel={t.assignMentor.confirmAnyway}
        loading={submitting}
        onConfirm={confirmCreate}
        onCancel={() => setPendingConfirm(null)}
      />

      {!listReady && <Card><SkeletonRows rows={6} /></Card>}
      <div hidden={!listReady}>
      {/* Search + status filter */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {STATUS_FILTERS.map((sf) => (
          <button
            key={sf}
            data-testid={`mentorship-filter-${sf.toLowerCase()}`}
            onClick={() => set({ status: sf })}
            className={`min-h-11 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              statusFilter === sf ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
            }`}
          >
            {sf === 'ALL'
              ? t.common.all
              : sf === 'ACTIVE'
                ? t.mentorships.active
                : sf === 'COMPLETED'
                  ? t.mentorships.completed
                  : sf === 'PAUSED'
                    ? t.relationLifecycle.states.PAUSED
                    : t.relationLifecycle.endedFilter}
          </button>
        ))}
        <PhoneFilters label={t.candidates.filters} active={[attentionFilter, agreementFilter, programFilter].filter(Boolean).length} onClear={() => set({ search: '', status: 'ALL', attention: '', agreement: '', program: '' })}>
        {/* The pairs waiting for somebody, named as on the candidates list. */}
        <select
          aria-label={t.listView.needsAttention}
          data-testid="mentorship-attention-filter"
          value={attentionFilter}
          onChange={(e) => set({ attention: e.target.value })}
          className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">{t.listView.needsAttention}: {t.agreementCard.filterAll}</option>
          <option value={FOLLOW_UP_LATE_FILTER}>{t.listView.followUpLate}</option>
          <option value={NO_FOLLOW_UP_FILTER}>{t.listView.noFollowUp}</option>
          <option value={QUIET_FILTER}>{t.listView.noRecentContact}</option>
          <option value={OWNER_OFF_FILTER}>{t.candidates.ownerOff}</option>
          <option value={ENDING_FILTER}>{t.relationSchedule.endingFilter}</option>
          {hasEvaluations && <option value={EVALUATION_DUE_FILTER}>{t.relationSchedule.evaluationFilter}</option>}
          <option value={CERTIFICATE_MISSING_FILTER}>{t.certificatesBulk.filter}</option>
        </select>
        {/* Filter by agreement status (#1792). A report, not a gate. */}
        <select
          aria-label={t.agreementCard.column}
          data-testid="mentorship-agreement-filter"
          value={agreementFilter}
          onChange={(e) => set({ agreement: e.target.value })}
          className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">{t.agreementCard.column}: {t.agreementCard.filterAll}</option>
          {AGREEMENT_STATUSES.map((a) => <option key={a} value={a}>{t.agreementCard.status[a]}</option>)}
        </select>
        {/* Filter by programme (#1626). Only the org's own programmes are offered;
            the server ANDs it with the caller's scope, so it can only narrow. */}
        <OptionsError of={[programOptions]} testId="program-filter-error" />
        {programs.length > 0 && (
          <select
            aria-label={t.mentorships.programFilter}
            data-testid="program-filter"
            value={programFilter}
            onChange={(e) => set({ program: e.target.value })}
            className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">{t.mentorships.programFilter}: {t.mentorships.allPrograms}</option>
            {programs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value={UNASSIGNED_PROGRAM}>{t.mentorships.noProgram}</option>
          </select>
        )}
        </PhoneFilters>
        <input
          type="search"
          data-testid="mentorship-search"
          value={search}
          onChange={(e) => set({ search: e.target.value })}
          aria-label={t.mentorships.searchPlaceholder}
          placeholder={t.mentorships.searchPlaceholder}
          className="ml-auto min-h-11 w-full sm:w-64 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
        />
        <ListSortSelect value={sort} due={dueOrderBy(attentionFilter) !== null} onChange={(v) => set({ sort: v === 'due' ? '' : v })} testId="mentorship-sort" />
      </div>
      <div className="mb-4">
        <SavedViews
          storageKey="mentorship-views"
          surface="mentorship"
          current={{ search, statusFilter, attentionFilter, agreementFilter, programFilter, sort }}
          onApply={(f) =>
            set({
              search: f.search || '',
              status: knownValue(f.statusFilter, STATUS_FILTERS, 'ALL'),
              attention: f.attentionFilter || '',
              agreement: f.agreementFilter || '',
              program: f.programFilter || '',
              sort: LIST_SORTS.find((s) => s === f.sort) ?? '',
            })
          }
        />
      </div>

      <May permission="analytics.read" wholeOrg><DoubledMentors rows={relations} /></May>

      {/* Relations */}
      {loading ? (
        <Card><SkeletonRows rows={6} /></Card>
      ) : failed ? (
        <LoadErrorCard onRetry={() => void fetchRelations()} />
      ) : relations.length === 0 ? (
        <Card>
          {/* The explanation is for an empty programme; a filter that matches
              nothing only says so. */}
          {search || statusFilter !== 'ALL' || attentionFilter || agreementFilter || programFilter ? (
            <NoMatches onClear={() => set({ search: '', status: 'ALL', attention: '', agreement: '', program: '' })} />
          ) : (
            <>
            <EmptyState
              testId="admin-mentorship"
              icon={BookOpen}
              role="ADMIN"
              title={t.mentorships.none}
              byRole={{ ADMIN: { body: t.emptyStates.mentorship.adminBody, action: { label: t.mentorships.assign, onClick: openAssign } } }}
            />
            <WaitingInvitations />
            </>
          )}
        </Card>
      ) : (() => {
        return (
        <div className="space-y-4">
          {extending && endingIds.length > 0 && (() => {
            const Bar = certifying ? CertificatesBar : ExtendPairsBar;
            return <Bar ids={endingIds} selected={toExtend} onSelect={setToExtend} onDone={fetchRelations}
              rest={onlyLive && <SelectMatching path="/api/mentorship" query={() => new URLSearchParams(listQuery)} rows="relations" ids={endingIds} selected={toExtend} total={total} max={BULK_EXTEND_MAX} onSelect={setToExtend} />} />;
          })()}
          {relations.map((rel) => (
            <Card key={rel.id} data-testid={`mentorship-row-${rel.id}`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
                    {extending && endingIds.includes(rel.id) && (
                      <input
                        type="checkbox"
                        aria-label={rel.mentee.fullName}
                        checked={toExtend.includes(rel.id)}
                        onChange={pick(rel.id)}
                        data-testid={`extend-pick-${rel.id}`}
                      />
                    )}
                    <Link href={`/admin/candidates/${rel.mentee.id}`} className="min-w-0 font-semibold text-gray-900 hover:text-blue-700 hover:underline">{rel.mentee.fullName}</Link>
                    <span className="text-gray-400">→</span>
                    <span className="min-w-0 font-semibold text-gray-900">
                      <PersonHoverCard personId={rel.mentor.id} name={rel.mentor.fullName} role="MENTOR" />
                    </span>
                    <StatusBadge status={rel.status} />
                    {rel.relationType === 'GROUP' && (
                      <Badge variant="info" data-testid={`relation-type-${rel.id}`}>{t.relationGroups.chip}</Badge>
                    )}
                    <RelationHealthBadge health={health[rel.id]} testId={`relation-health-${rel.id}`} />
                    {/* A pairing the mentee left did not finish. Rendering both
                        as plain "Completed" is the record #1801/#2289 exist to
                        stop being written. */}
                    {/* Where the pairing stands (#1774): paused, completed or
                        ended early / re-matched / reassigned / won back — the
                        end reason on hover. A live pair already says "Active". */}
                    <RelationLifecycleBadge relation={rel} hideLive />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-500">
                    {rel.company && (
                      <span className="min-w-0">🏢 <Link href={`/admin/companies/${rel.company.id}`} className="text-blue-600 hover:underline dark:text-blue-400">{rel.company.name}</Link></span>
                    )}
                    <span>📅 {t.mentorships.started} {formatDate(rel.startDate, locale)}</span>
                    {rel.status === 'ACTIVE' && rel.expectedEndDate && (
                      <PairEnd
                        id={rel.id}
                        start={rel.startDate}
                        end={rel.expectedEndDate}
                        ask={attentionFilter === ENDING_FILTER}
                        onExtended={fetchRelations}
                      />
                    )}
                    <Badge variant="default">{rel._count.interactions} {t.mentorships.interactions}</Badge>
                    {rel.status === 'ACTIVE' && (
                      <span data-testid={`mentorship-last-contact-${rel.id}`}>
                        {t.listView.lastContact}: {rel.lastContactAt ? <RelativeTime date={rel.lastContactAt} /> : t.listView.neverContacted}
                      </span>
                    )}
                    {rel.status === 'ACTIVE' && rel.nextActionAt && <FollowUpChip at={rel.nextActionAt} />}
                    {rel.openEvaluations?.map((e) => (
                      <Link
                        key={e.type}
                        href={`/admin/candidates/${rel.mentee.id}#evaluations`}
                        className="text-blue-600 hover:underline dark:text-blue-400"
                        data-testid={`mentorship-evaluation-${rel.id}`}
                      >
                        {(e.type === 'FINAL' ? t.relationSchedule.finalDue : t.relationSchedule.interimDue).replace('{date}', formatDate(e.dueAt, locale))}
                      </Link>
                    ))}
                    {rel.agreementStatus && (
                      <Badge variant={rel.agreementStatus === 'SIGNED' ? 'success' : rel.agreementStatus === 'UNSIGNED' ? 'default' : 'warning'} data-testid={`mentorship-agreement-${rel.id}`} data-status={rel.agreementStatus}>
                        {t.agreementCard.column}: {t.agreementCard.status[rel.agreementStatus]}
                      </Badge>
                    )}
                  </div>
                  {rel.relationType === 'GROUP' && (
                    <RelationParticipantsPanel
                      relationId={rel.id}
                      active={rel.status === 'ACTIVE'}
                    />
                  )}
                </div>
                {/* The company is the everyday edit; changing the mentor and the
                    lifecycle moves (#1770) are rare and sit in the menu. */}
                <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
                  <div className="min-w-0 flex-1">
                    <SearchSelect
                      label={t.mentorships.changeCompany}
                      hideLabel
                      testId={`relation-company-${rel.id}`}
                      options={companyOptions(rel.company?.id)}
                      value={rel.company?.id ?? ''}
                      onChange={(companyId) => handleChangeCompany(rel.id, companyId)}
                      className="w-full sm:w-44"
                    />
                  </div>
                  <RelationLifecycleControls
                    relationId={rel.id}
                    state={effectiveLifecycleState(rel)}
                    isAdmin
                    menteeName={rel.mentee.fullName}
                    mentorName={rel.mentor.fullName}
                    onChanged={fetchRelations}
                    menu={{
                      label: t.usersAdmin.moreActions.replace('{name}', rel.mentee.fullName),
                      testId: `mentorship-actions-${rel.id}`,
                      extra: rel.status === 'ACTIVE' && (
                        <May permission="relation.write"><Button
                          variant="ghost"
                          size="sm"
                          data-testid={`change-mentor-${rel.id}`}
                          onClick={() =>
                            openTransfer({
                              relationId: rel.id,
                              menteeId: rel.mentee.id,
                              menteeName: rel.mentee.fullName,
                              mentorId: rel.mentor.id,
                              mentorName: rel.mentor.fullName,
                            })
                          }
                        >
                          {t.changeMentor.action}
                        </Button></May>
                      ),
                    }}
                  />
                </div>
              </div>
            </Card>
          ))}
          <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </div>
        );
      })()}
      </div>
    </div>
  );
}
