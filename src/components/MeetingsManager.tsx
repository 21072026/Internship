'use client';

import { fieldKeys } from '@/components/ui/fieldKeys';
import { StillMissing } from '@/components/ui/StillMissing';
import { useCallback, useEffect, useState } from 'react';
import { matchesSearch } from '@/lib/searchText';
import { useListState } from '@/lib/useListState';
import { NoMatches } from '@/components/ui/NoMatches';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Copy, Check, CalendarClock, XCircle } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useT, useLocale } from '@/i18n/client';
import { useMay } from '@/lib/adminTierClient';
import { formatDateTime } from '@/lib/relativeTime';
import { StartMeetingButton } from '@/components/meeting/StartMeetingButton';
import { browserTimeZone, viewerWallClock, wallClockToInstantISO } from '@/lib/timezone';
import { listedMeetingClosed, splitMeetings } from '@/lib/meetingClosed';
import { AttendeeTimes } from '@/components/meeting/AttendeeTimes';
import { useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { AsyncSection } from '@/components/ui/AsyncSection';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { GuestInviteField, guestBoxEmpty, type PendingGuest } from '@/components/meeting/GuestInviteField';
import { MeetingGuestList, type MeetingGuest } from '@/components/meeting/MeetingGuestList';
import { MAX_GUESTS_PER_MEETING } from '@/lib/meetingGuestLimits';
import { copyToClipboard } from '@/lib/clipboard';
import { MeetingReminderSelect } from '@/components/meeting/MeetingReminderSelect';
import { MeetingDurationSelect } from '@/components/meeting/MeetingDurationSelect';
import { ConflictNotice, PolicyNotice, readConflict, readPolicy, useConflictText, usePolicyText, type MeetingConflict, type MeetingPolicyRefusal } from '@/components/meeting/ConflictNotice';
import { DEFAULT_MEETING_MINUTES } from '@/lib/meetingDuration';
import { LinkRefusalNotice, MeetLinkHint, readLinkRefusal, type MeetingLinkRefusal } from '@/components/meeting/MeetLinkField';
import { PastTimeNotice } from '@/components/meeting/PastTimeNotice';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useLongList } from '@/components/ui/ShortList';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useLatestRequest } from '@/lib/useLatestRequest';

interface Relation {
  id: string;
  // `timezone` is null for anyone who never saved one; AttendeeTimes falls back
  // to the deployment default for those, same as the emails do.
  mentee: { id: string; fullName: string; timezone?: string | null };
  mentor?: { id: string; fullName: string } | null;
}
interface Meeting {
  id: string;
  title: string;
  scheduledAt: string | null;
  durationMinutes?: number | null;
  meetLink?: string | null;
  rsvp: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  /** `mentor`: an admin's list only, which holds everybody's meetings. */
  relation: { mentee: { id: string; fullName: string }; mentor?: { id: string; fullName: string } };
  // A called-off or held meeting is a record, not a plan: no controls (#1982).
  status?: 'SCHEDULED' | 'CANCELLED';
  cancelReason?: string | null;
  endedAt?: string | null;
  // Present only on the row a bulk schedule attached its guests to (#1446) —
  // every other row of the batch has an empty list, which is correct: the
  // outsider was invited once, to the shared room.
  guests?: MeetingGuest[];
}

// One array, so a row without guests is not "new" on every render.
const NO_GUESTS: MeetingGuest[] = [];

const RSVP_VARIANT = { PENDING: 'warning', ACCEPTED: 'success', DECLINED: 'danger' } as const;

/** From this many rows on, a list is searched rather than read. */
const INVITEE_SEARCH_FROM = 8;
const LIST_SEARCH_FROM = 8;

// Shared meeting scheduler + list, used by both /mentor/meetings and
// /admin/meetings. The APIs it calls are role-aware: /api/mentorship and
// /api/meetings return the caller's own relations/meetings for a MENTOR and
// everything for an ADMIN, so the same component gives an admin full reach
// without any role branching here (#661).
// `showMentor`: an admin reads everybody's, so each row says whose it is.
export function MeetingsManager({ showMentor = false }: { showMentor?: boolean }) {
  const t = useT();
  const locale = useLocale();
  // An OBSERVER admin reads the list and changes none of it.
  const mayChange = useMay('relation.write');
  const searchParams = useSearchParams();
  const interviewRelationId = searchParams.get('relationId');
  const interviewRequestId = searchParams.get('interviewRequestId');
  const interviewRequisitionId = searchParams.get('requisitionId');
  const interviewRequisitionTitle = searchParams.get('requisitionTitle');
  // The meeting an interview request was turned into (#1844): the queue links here with its id.
  const linkedMeetingId = searchParams.get('meetingId');
  const [relations, setRelations] = useState<Relation[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [inviteeQuery, setInviteeQuery] = useState('');
  const { values, set } = useListState({ search: '' });
  const query = values.search.trim();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [meetLink, setMeetLink] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<number>(DEFAULT_MEETING_MINUTES);
  // null = the programme's reminder leads (#1636).
  const [reminderLead, setReminderLead] = useState<number | null>(null);
  const [guests, setGuests] = useState<PendingGuest[]>([]);
  // Time is optional. With a date the meeting has a time (defaulting to
  // midnight if no clock time) and expects an RSVP; with no date it's a
  // no-time meeting (just a link, no RSVP).
  //
  // Sent as a zone-qualified instant, not the bare "2026-08-03T16:30" the inputs
  // produce: the server runs UTC and would have read that wall clock as UTC,
  // pushing the meeting forward by the organizer's offset (#1061).
  const scheduledAt = date ? wallClockToInstantISO(date, time || '00:00') : '';
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<MeetingConflict | null>(null);
  const conflictText = useConflictText();
  const [refusal, setRefusal] = useState<MeetingPolicyRefusal | null>(null);
  const policyText = usePolicyText();
  // A link refused as typed, or required by the tenant's policy (#2007).
  const [linkRefusal, setLinkRefusal] = useState<MeetingLinkRefusal | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Reschedule / cancel (#1982). The route decides who may (organiser, the
  // relation's mentor, admin — PATCH /api/meetings/[id]); this screen is only
  // ever rendered for a mentor or an admin, and a refusal reads as a failure.
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveAt, setMoveAt] = useState('');
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  // What stood in the way of a MOVE, kept apart from the scheduler's own
  // notices: "anyway" has to move this meeting, not book the form above (#4284).
  const [moveConflict, setMoveConflict] = useState<MeetingConflict | null>(null);
  const [moveRefusal, setMoveRefusal] = useState<MeetingPolicyRefusal | null>(null);
  const clearMoveNotices = () => { setMoveConflict(null); setMoveRefusal(null); setChangeError(null); };

  // The long-over ones come along when somebody looks for one: a search, a link to
  // one meeting, or the button under the past ones.
  const [wantOlder, setWantOlder] = useState(false);
  const everything = wantOlder || query !== '' || linkedMeetingId !== null;
  const [older, setOlder] = useState(0);
  const latest = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = latest();
    setLoadError(false);
    try {
      // Running pairs only: the list is who to invite, and "all" reached former mentees too.
      const [r1, r2] = await Promise.all([fetch('/api/mentorship?status=ACTIVE&view=invitees'), fetch(everything ? '/api/meetings' : '/api/meetings?recent=1')]);
      if (!r1.ok || !r2.ok) throw new Error('Failed to load meetings data');

      const [relationsData, meetingsData] = await Promise.all([r1.json(), r2.json()]);
      if (!isLatest()) return;
      setRelations(relationsData.relations ?? []);
      setMeetings(meetingsData.meetings ?? []);
      setOlder(meetingsData.older ?? 0);
    } catch {
      if (isLatest()) setLoadError(true);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [everything, latest]);

  useEffect(() => {
    load();
  }, [load]);

  const changeMeeting = async (id: string, body: Record<string, unknown>) => {
    setChanging(true);
    setChangeError(null);
    try {
      const res = await sendRequest(`/api/meetings/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      // A new time can collide (#1995) or break a booking rule (#2003): the
      // same notices the scheduler above shows.
      const payload = res.ok ? null : await res.json().catch(() => null);
      const taken = readConflict(payload);
      const ruled = readPolicy(payload);
      setMoveConflict(taken);
      setMoveRefusal(ruled);
      if (!res.ok) {
        if (!taken && !ruled) setChangeError(apiFailure(res, payload, t, { fallback: t.meetings.changeFailed }));
        return false;
      }
      await load();
      return true;
    } finally {
      setChanging(false);
    }
  };

  const saveMove = async (id: string, force = false) => {
    const [d = '', tm = ''] = moveAt.split('T');
    if (!d || !tm) return;
    // The wall clock read on the browser's clock, sent as an instant (#1061).
    if (await changeMeeting(id, { scheduledAt: wallClockToInstantISO(d, tm), timeZone: browserTimeZone() ?? undefined, ...(force ? { force: true } : {}) })) {
      setMovingId(null);
      setMoveAt('');
    }
  };

  const confirmCancel = async () => {
    if (!cancelId) return;
    if (await changeMeeting(cancelId, { status: 'CANCELLED', cancelReason: cancelReason.trim() || undefined })) {
      setCancelId(null);
      setCancelReason('');
    }
  };

  useEffect(() => {
    if (!interviewRelationId || !relations.some((relation) => relation.id === interviewRelationId)) return;
    setSelected((current) => ({ ...current, [interviewRelationId]: true }));
  }, [interviewRelationId, relations]);

  useEffect(() => {
    if (!interviewRequisitionTitle) return;
    setTitle((current) => current || `${t.interviewRequests.interviewRequest}: ${interviewRequisitionTitle}`);
  }, [interviewRequisitionTitle, t.interviewRequests.interviewRequest]);

  const chosen = relations.filter((r) => selected[r.id]).map((r) => r.id);
  // The organizer is on the list too: a reading of the invitees' clocks is only
  // a confirmation if it can be compared against the one the time was typed on.
  const attendees = [
    { name: t.meetings.you, timezone: browserTimeZone() },
    ...relations.filter((r) => selected[r.id]).map((r) => ({ name: r.mentee.fullName, timezone: r.mentee.timezone })),
  ];

  const copyLink = async (m: Meeting) => {
   if (!m.meetLink) return;

   const didCopy = await copyToClipboard(m.meetLink);

   if (!didCopy) return;

   setCopiedId(m.id);
   setTimeout(() => setCopiedId((cur) => (cur === m.id ? null : cur)), 1800);
  };

  const schedule = async (force = false) => {
    if (!guestBoxEmpty('guest')) return;
    setBusy(true);
    setResult(null);
    setScheduleError(null);
    setConflict(null);
    setRefusal(null);
    try {
      const res = await sendRequest('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `timeZone`: the clock the organizer typed the time on — their browser's,
        // which is what the date/time inputs are read in (#1210).
        body: JSON.stringify({
          relationIds: chosen,
          title,
          scheduledAt,
          meetLink,
          durationMinutes,
          ...(reminderLead != null ? { reminderLeadMinutes: reminderLead } : {}),
          timeZone: browserTimeZone() ?? undefined,
          guests: guests.length > 0 ? guests : undefined,
          ...(force ? { force: true } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      setLinkRefusal(readLinkRefusal(data));
      if (res.ok) {
        // Two counts, not one: "3 mentees" and "2 outsiders" are different
        // facts, and an organizer who typed an address needs to see it landed.
        const lines = [t.meetings.scheduledCount.replace('{n}', String(data.created))];
        if (data.guestsInvited > 0) {
          lines.push(t.meetings.guests.invited.replace('{n}', String(data.guestsInvited)));
        }
        // An address that turned out to belong to an account is not an error —
        // that person IS invited, just through the normal path. Say so, or the
        // organizer sees their guest silently vanish from the list.
        for (const email of (data.rejectedAsMembers ?? []) as string[]) {
          lines.push(t.meetings.guests.isMember.replace('{email}', email));
        }
        // A bulk schedule books the free pairs and names the ones it skipped (#1995).
        for (const c of (data.conflicts ?? []) as { menteeName: string; conflictsWith?: MeetingConflict; policy?: MeetingPolicyRefusal }[]) {
          if (c.conflictsWith) lines.push(conflictText(c.conflictsWith, c.menteeName));
          // A mentor's booking rule (#2003) skipped this pair.
          else if (c.policy) lines.push(`${c.menteeName}: ${policyText(c.policy)}`);
        }
        setResult(lines.join(' '));
        setTitle('');
        setDate('');
        setTime('');
        setMeetLink('');
        setGuests([]);
        setSelected({});
        await load();
      } else if (readConflict(data)) {
        setConflict(readConflict(data));
      } else if (readPolicy(data)) {
        setRefusal(readPolicy(data));
      } else if (!readLinkRefusal(data)) {
        setScheduleError(apiFailure(res, data, t));
      }
    } finally {
      setBusy(false);
    }
  };

  // Still to come first, what is over or called off apart (#4284).
  const found = query ? meetings.filter((m) => matchesSearch(query, [m.title, m.relation.mentee.fullName, m.relation.mentor?.fullName, ...(m.guests ?? []).flatMap((g) => [g.name, g.email])])) : meetings;
  const { open, past } = splitMeetings(found);
  const isLinked = (m: Meeting) => m.id === linkedMeetingId;
  const openList = useLongList(open, { step: 50, keep: isLinked, testId: 'meetings-open-more' });
  const pastList = useLongList(past, { step: 50, keep: isLinked, testId: 'meetings-past-more' });
  useFilterAnnouncement(!loading && query ? resultCountMessage(t.a11y, found.length) : null);

  // Whoever is ticked stays in sight, so nobody is invited unseen.
  const inviteeMatches = relations.filter((r) => matchesSearch(inviteeQuery.trim(), [r.mentee.fullName, showMentor ? r.mentor?.fullName : null]));
  const invitees = inviteeQuery.trim() ? relations.filter((r) => selected[r.id] || inviteeMatches.includes(r)) : relations;
  const inviteeList = useLongList(invitees, { keep: (r) => Boolean(selected[r.id]), testId: 'meetings-invitees-more' });

  const renderMeeting = (m: Meeting) => {
    const closed = listedMeetingClosed(m) !== null;
    return (
      <div key={m.id} id={`meeting-${m.id}`} className={`flex flex-wrap items-center justify-between gap-3 py-3${m.id === linkedMeetingId ? ' rounded-lg bg-blue-50 px-2 dark:bg-blue-950/40' : ''}`}>
        <div className="min-w-0">
          <p className={`text-sm font-medium truncate ${closed ? 'text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>{m.title}</p>
          <p className="text-xs text-gray-500 truncate">
            <PersonHoverCard personId={m.relation.mentee.id} name={m.relation.mentee.fullName} role="MENTEE" />
            {m.relation.mentor && <> · <PersonHoverCard personId={m.relation.mentor.id} name={m.relation.mentor.fullName} role="MENTOR" /></>}
            {m.scheduledAt ? ` · ${formatDateTime(m.scheduledAt, locale)}` : ` · ${t.meetings.noTime}`}
          </p>
          {m.status === 'CANCELLED' && m.cancelReason && (
            <p className="text-xs text-gray-500 dark:text-gray-400 break-words">{m.cancelReason}</p>
          )}
          {m.meetLink && !closed && (
            <a
              href={m.meetLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline truncate block max-w-[16rem]"
            >
              {m.meetLink}
            </a>
          )}
          <MeetingGuestList meetingId={m.id} guests={m.guests ?? NO_GUESTS} editable={!closed && mayChange} />
        </div>
        {/* Wraps: copy + RSVP + reschedule + cancel is ~410px in German,
            wider than a phone's card (#3059). */}
        <div className="flex flex-wrap items-center gap-2">
          {m.meetLink && !closed && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => copyLink(m)}
              aria-label={t.meetings.copyLink}
            >
              {copiedId === m.id ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedId === m.id ? t.meetings.linkCopied : t.meetings.copyLink}
            </Button>
          )}
          {m.status === 'CANCELLED'
            ? <Badge variant="danger" data-testid={`meeting-cancelled-${m.id}`}>{t.meetings.cancelledBadge}</Badge>
            : m.scheduledAt && <Badge variant={RSVP_VARIANT[m.rsvp]}>{t.meetings[m.rsvp.toLowerCase() as 'pending' | 'accepted' | 'declined']}</Badge>}
          {mayChange && m.scheduledAt && !closed && (
            <>
              <Button
                variant="outline"
                size="sm"
                data-testid={`meeting-reschedule-${m.id}`}
                onClick={() => { clearMoveNotices(); setMovingId(movingId === m.id ? null : m.id); setMoveAt(viewerWallClock(m.scheduledAt!)); }}
              >
                <CalendarClock className="h-3.5 w-3.5" /> {t.meetings.reschedule}
              </Button>
              <Button
                variant="outline"
                size="sm"
                data-testid={`meeting-cancel-${m.id}`}
                onClick={() => { clearMoveNotices(); setCancelId(m.id); setCancelReason(''); }}
              >
                <XCircle className="h-3.5 w-3.5" /> {t.meetings.cancelMeeting}
              </Button>
            </>
          )}
        </div>
        {movingId === m.id && (
          <div onKeyDown={fieldKeys} className="flex w-full flex-wrap items-end gap-2" data-testid={`meeting-move-form-${m.id}`}>
            <Input
              label={t.meetings.reschedule}
              type="datetime-local"
              value={moveAt}
              onChange={(e) => setMoveAt(e.target.value)}
              data-testid={`meeting-move-at-${m.id}`}
            />
            <Button size="sm" loading={changing} disabled={!moveAt || moveAt === viewerWallClock(m.scheduledAt!)} data-enter onClick={() => saveMove(m.id)} data-testid={`meeting-move-save-${m.id}`}>
              {t.meetings.rescheduleSave}
            </Button>
            <Button size="sm" variant="outline" data-escape onClick={() => { clearMoveNotices(); setMovingId(null); }}>{t.meetings.rescheduleCancel}</Button>
            <div className="w-full space-y-2">
              <PastTimeNotice at={moveAt} />
              {moveConflict && <ConflictNotice conflict={moveConflict} busy={changing} onForce={() => saveMove(m.id, true)} forceLabel={t.meetings.moveAnyway} />}
              {moveRefusal && <PolicyNotice refusal={moveRefusal} busy={changing} onForce={() => saveMove(m.id, true)} forceLabel={t.meetings.moveAnyway} />}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.meetings.title}</h1>
        <p className="text-gray-500 mt-1">{t.meetings.subtitle}</p>
      </div>

      {linkedMeetingId && (
        <Card className="mb-4" data-testid="interview-meeting-linked">
          <a href={`#meeting-${linkedMeetingId}`} className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline">
            {t.interviewRequests.meetingLinked}
          </a>
        </Card>
      )}
      {interviewRelationId && interviewRequestId && interviewRequisitionId && (
        <Card className="mb-4" data-testid="interview-meeting-context">
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {t.interviewRequests.meetingContext
              .replace('{requestId}', interviewRequestId)
              .replace('{requisition}', interviewRequisitionTitle || interviewRequisitionId)}
          </p>
        </Card>
      )}

      {conflict && (
        <div className="mb-4">
          <ConflictNotice conflict={conflict} busy={busy} onForce={() => schedule(true)} />
        </div>
      )}
      {refusal && (
        <div className="mb-4">
          <PolicyNotice refusal={refusal} busy={busy} onForce={() => schedule(true)} />
        </div>
      )}

      {result && (
        <div role="status" className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">{result}</div>
      )}

      {scheduleError && <p role="alert" data-testid="meetings-schedule-error" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{scheduleError}</p>}

      {loadError && (
        <Card className="mb-4" data-testid="meetings-load-error">
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-red-500">{t.meetings.loadError}</p>
            <Button variant="outline" size="sm" onClick={load}>{t.errorBoundary.retry}</Button>
          </div>
        </Card>
      )}

      <div className={mayChange ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-2' : ''}>
        {mayChange && <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>{t.meetings.schedule}{chosen.length > 0 ? ` (${chosen.length})` : ''}</CardTitle>
              {/* Same selection, the other intent: skip the date/time and open a
                  room for everyone ticked, right now (#1053). */}
              {chosen.length > 0 && (
                <StartMeetingButton
                  className="ml-auto"
                  target={{ relationIds: chosen }}
                  defaultTitle={title.trim() || undefined}
                  testId="start-meeting-bulk"
                />
              )}
            </div>
          </CardHeader>
          <div className="space-y-4">
            {relations.length > INVITEE_SEARCH_FROM && (
              <input
                type="search"
                value={inviteeQuery}
                onChange={(e) => setInviteeQuery(e.target.value)}
                aria-label={t.common.searchPerson}
                placeholder={t.common.searchPerson}
                data-testid="meetings-invitee-search"
                className="block w-full rounded-lg border border-gray-300 px-3.5 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
              />
            )}
            <div className="max-h-60 overflow-y-auto border border-gray-100 dark:border-gray-800 rounded-lg p-2">
              {/* One request feeds both sections, so the failure is reported once,
                  above them (meetings-load-error) — the sections only make sure
                  that neither says "nobody here" while it loads or after it
                  failed (#1450). */}
              <AsyncSection
                loading={loading}
                error={loadError ? t.meetings.loadError : null}
                errorDisplay="none"
                empty={relations.length === 0}
                emptyText={<p className="text-sm text-gray-400">{t.mentor.noMenteesAssigned}</p>}
                testIdPrefix="meetings-relations"
              >
                {inviteeMatches.length === 0 && <p className="py-1 text-sm text-gray-500">{t.common.noMatches}</p>}
                {inviteeMatches.length > 0 && <label className="flex items-center gap-2 text-sm py-1 mb-1 border-b border-gray-100 dark:border-gray-800 font-medium">
                  <input
                    type="checkbox"
                    // 24px, not the browser's 13px: WCAG 2.2 SC 2.5.8 wants a
                    // 24px target, and the spacing exception does not save these
                    // — they sit within 12px of the full-width date and filter
                    // fields on the same screen (#2403).
                    className="h-6 w-6 shrink-0 cursor-pointer accent-blue-600"
                    checked={inviteeMatches.every((r) => selected[r.id])}
                    onChange={(e) => setSelected((p) => ({ ...p, ...Object.fromEntries(inviteeMatches.map((r) => [r.id, e.target.checked])) }))}
                  />
                  <span>{t.meetings.selectAll}{inviteeQuery.trim() ? ` (${inviteeMatches.length})` : ''}</span>
                </label>}
                {inviteeList.shown.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 text-sm py-1">
                    <input
                      type="checkbox"
                      className="h-6 w-6 shrink-0 cursor-pointer accent-blue-600"
                      checked={!!selected[r.id]}
                      onChange={(e) => setSelected((p) => ({ ...p, [r.id]: e.target.checked }))}
                    />
                    {/* Inside a <label>: the card suppresses the click that
                        would otherwise tick this invitee's checkbox. */}
                    <PersonHoverCard personId={r.mentee.id} name={r.mentee.fullName} role="MENTEE" className="truncate" />
                    {showMentor && r.mentor && <span className="min-w-0 truncate text-xs text-gray-500">{r.mentor.fullName}</span>}
                  </label>
                ))}
                {inviteeList.more}
              </AsyncSection>
            </div>
            <div>
              <Input label={t.meetings.meetingTitle} maxLength={TEXT_LIMITS.meetingTopic} value={title} onChange={(e) => setTitle(e.target.value)} list="meeting-topics" />
              <datalist id="meeting-topics">
                {(t.meetings.topics as string[]).map((topic) => <option key={topic} value={topic} />)}
              </datalist>
            </div>
            {/* Separate date + time so entering a time doesn't pop a calendar. */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="meetings-manager-date" className="block text-sm font-medium text-gray-700 mb-1">{t.meetings.date}</label>
                <input id="meetings-manager-date"
                  type="date"
                  aria-label={t.meetings.date}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="meetings-manager-time" className="block text-sm font-medium text-gray-700 mb-1">{t.meetings.time}</label>
                <input id="meetings-manager-time"
                  type="time"
                  aria-label={t.meetings.time}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
            <PastTimeNotice at={scheduledAt} />
            <MeetingDurationSelect value={durationMinutes} onChange={setDurationMinutes} disabled={busy} />
            <MeetingReminderSelect value={reminderLead} onChange={setReminderLead} disabled={busy} />
            {scheduledAt && chosen.length > 0 && <AttendeeTimes instantISO={scheduledAt} people={attendees} />}
            <Input
              label={t.meetings.meetLink}
              placeholder="https://meet.google.com/abc-defg-hij"
              hint={t.meetings.meetLinkHint}
              value={meetLink}
              onChange={(e) => setMeetLink(e.target.value)}
            />
            <MeetLinkHint link={meetLink} className="-mt-2" />
            {linkRefusal && <LinkRefusalNotice refusal={linkRefusal} />}
            {/* Outsiders are additive to the selection above, never a
                replacement for it: this endpoint schedules against relations. */}
            <GuestInviteField guests={guests} onChange={setGuests} max={MAX_GUESTS_PER_MEETING} disabled={busy} testIdPrefix="guest" />
            <Button onClick={() => schedule()} loading={busy} disabled={chosen.length === 0 || !title}>
              {t.meetings.sendInvite}
            </Button>
            <StillMissing of={[[t.meetings.invitees, chosen.length === 0], [t.meetings.meetingTitle, !title]]} />
          </div>
        </Card>}

        {/* First on a phone, where the form alone is a screen and a half. */}
        <Card className="max-lg:order-first" data-testid="meetings-list-card">
          <CardHeader>
            <CardTitle>{t.meetings.upcoming}{!loading && !loadError ? ` (${open.length})` : ''}</CardTitle>
          </CardHeader>
          <AsyncSection
            loading={loading}
            error={loadError ? t.meetings.loadError : null}
            errorDisplay="none"
            empty={meetings.length === 0 && older === 0}
            emptyText={<EmptyState testId="meetings" size="sm" icon={CalendarClock} title={t.meetings.none} />}
            testIdPrefix="meetings-list"
          >
            {(meetings.length + older > LIST_SEARCH_FROM || query) && (
              <input
                type="search"
                value={values.search}
                onChange={(e) => set({ search: e.target.value })}
                aria-label={t.meetings.searchList}
                placeholder={t.meetings.searchList}
                data-testid="meetings-search"
                className="mb-2 block w-full rounded-lg border border-gray-300 px-3.5 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
              />
            )}
            {query && found.length === 0 && older === 0 && <NoMatches onClear={() => set({ search: '' })} />}
            {open.length === 0 && !(query && found.length === 0) && <p className="text-sm text-gray-500 dark:text-gray-400" data-testid="meetings-none-upcoming">{t.meetings.noneUpcoming}</p>}
            <div className="divide-y divide-gray-50 dark:divide-gray-800" data-testid="meetings-open">{openList.shown.map(renderMeeting)}</div>
            {openList.more}
            {(past.length > 0 || older > 0) && (
              // The one an interview request links to must be visible when it is over.
              <details className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800" data-testid="meetings-past" open={(query !== '' && open.length === 0) || past.some((m) => m.id === linkedMeetingId) || undefined}>
                <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300">{`${t.meetings.past} (${past.length + older})`}</summary>
                <div className="divide-y divide-gray-50 dark:divide-gray-800">{pastList.shown.map(renderMeeting)}</div>
                {pastList.more}
                {older > 0 && !pastList.more && (
                  <Button size="sm" variant="outline" className="mt-2" onClick={() => setWantOlder(true)} data-testid="meetings-older">{`${t.meetings.showOlder} (${older})`}</Button>
                )}
              </details>
            )}
          </AsyncSection>
        </Card>
      </div>
      {changeError && !cancelId && <p className="mt-3 text-sm text-red-600" role="alert">{changeError}</p>}
      <ConfirmDialog
        open={cancelId !== null}
        message={
          <>
            <span className="block">{t.meetings.cancelConfirm}</span>
            <label className="mt-3 block text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="meeting-cancel-reason">{t.meetings.cancelReason}</label>
            <textarea
              id="meeting-cancel-reason"
              value={cancelReason}
              maxLength={1000}
              onChange={(e) => setCancelReason(e.target.value)}
              data-testid="meeting-cancel-reason"
              className="mt-1 block w-full rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-900 px-3 py-2 text-sm"
              rows={3}
            />
            {changeError && <span className="mt-2 block text-sm text-red-600" role="alert">{changeError}</span>}
          </>
        }
        cancelLabel={t.meetings.keepMeeting}
        confirmLabel={t.meetings.cancelMeeting}
        variant="danger"
        loading={changing}
        onConfirm={confirmCancel}
        onCancel={() => setCancelId(null)}
      />
    </div>
  );
}
