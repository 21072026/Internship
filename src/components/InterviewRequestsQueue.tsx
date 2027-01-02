'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { EmptyState } from '@/components/ui/EmptyState';
import { CalendarClock } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useT, useLocale } from '@/i18n/client';
import { formatDateTimeWithZone } from '@/lib/relativeTime';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { parseWallClockInZone, timeZoneOptions, viewerTimeZone } from '@/lib/timezone';
import { Select } from '@/components/ui/Select';
import { ColleagueChecklist } from '@/components/ColleagueChecklist';
import { LinkRefusalNotice, MeetLinkHint, readLinkRefusal, type MeetingLinkRefusal } from '@/components/meeting/MeetLinkField';
import { GuestInviteField, guestBoxEmpty, type PendingGuest } from '@/components/meeting/GuestInviteField';
import { MeetingDurationSelect } from '@/components/meeting/MeetingDurationSelect';
import { MAX_INTERVIEW_GUESTS } from '@/lib/meetingGuestLimits';
import { DEFAULT_MEETING_MINUTES } from '@/lib/meetingDuration';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { InterviewDeclineDialog } from '@/components/InterviewDeclineDialog';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { PageLoading } from '@/components/ui/Skeleton';
import { May } from '@/lib/adminTierClient';
import { recordChanged } from '@/lib/recordChange';
import { FilterChips } from '@/components/ui/FilterChips';
import { NoMatches } from '@/components/ui/NoMatches';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { useListState } from '@/lib/useListState';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { knownValue } from '@/lib/listUrlState';

type Item = {
  id: string;
  status: string;
  note: string | null;
  proposedSlots: unknown;
  createdAt: string;
  meetingId: string | null;
  panelId: string | null;
  scheduledAt: string | null;
  cancelReason: string | null;
  declineReasonCode: string | null;
  declineNote: string | null;
  company: { name: string };
  requisition: { id: string; title: string };
  mentee: { id: string; fullName: string; menteeRelations: { id: string }[] };
};

function proposedSlots(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((slot): slot is string => typeof slot === 'string') : [];
}

type Text = ReturnType<typeof useT>['interviewRequests'];

// The approver picks one of the company's slots — or another time, saying so —
// on a named clock, optionally names the company's interviewers, and the
// server creates the Meeting (#1844). Every time shown here carries its zone.
function ScheduleForm({ item, slots, zone, locale, text, onDone, only }: {
  /** The one request waiting for a time: its form is open. Among several each opens on its button, so the list stays a list. */
  only: boolean;
  item: Item; slots: string[]; zone: string; locale: string; text: Text; onDone: () => Promise<void>;
}) {
  const t = useT();
  // The server refuses a time that has passed (#4186); do not offer it either.
  const passed = (slot: string) => new Date(slot).getTime() < Date.now();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string>(() => slots.find((slot) => !passed(slot)) ?? 'other');
  const [other, setOther] = useState('');
  const [timeZone, setTimeZone] = useState(zone);
  const [guests, setGuests] = useState<PendingGuest[]>([]);
  const [minutes, setMinutes] = useState(DEFAULT_MEETING_MINUTES);
  const [link, setLink] = useState('');
  const [linkRefusal, setLinkRefusal] = useState<MeetingLinkRefusal | null>(null);
  // Who scores it (#1846): a panel is convened with the meeting. Nobody is a fine answer too.
  const [scored, setScored] = useState(false);
  const [interviewers, setInterviewers] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const guestBox = `interview-guests-${item.id}`;
  const submit = async () => {
    setError('');
    setLinkRefusal(null);
    const slot = choice === 'other' ? parseWallClockInZone(other, timeZone)?.toISOString() : choice;
    if (!slot) { setError(text.errors.saveFailed); return; }
    if (!guestBoxEmpty(guestBox)) return;
    const guestEmails = guests.map((g) => g.email);
    if (scored && interviewers.size === 0) { setError(text.scorersMissing); return; }
    setBusy(true);
    try {
      const res = await sendRequest(`/api/interview-requests/${item.id}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slot, timeZone, durationMinutes: minutes,
          ...(link.trim() ? { meetLink: link.trim() } : {}),
          ...(guestEmails.length ? { guestEmails } : {}),
          ...(choice === 'other' ? { override: true } : {}),
          ...(scored ? { createPanel: true, interviewerIds: [...interviewers] } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const refusal = res.ok ? null : readLinkRefusal(data);
      if (refusal) { setLinkRefusal(refusal); return; }
      if (!res.ok) { setError(data.code === 'slot_in_past' ? text.errors.slotInPast : apiFailure(res, data, t, { fallback: text.errors.saveFailed })); return; }
      if (Array.isArray(data.rejectedGuests) && data.rejectedGuests.length > 0) {
        // The form closes with the reload below, so the answer has to outlive it.
        toast(text.rejectedGuests.replace('{emails}', data.rejectedGuests.join(', ')), 'error');
      }
      await onDone();
      recordChanged();
    } finally {
      setBusy(false);
    }
  };
  if (!only && !open) {
    return <May permission="company.write"><div className="mt-3"><Button size="sm" variant="outline" aria-expanded={false} onClick={() => setOpen(true)} data-testid="interview-schedule-open">{text.schedulePick}</Button></div></May>;
  }
  return (
    <div className="mt-3 w-full space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="interview-schedule-form">
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{text.schedulePick}</p>
      <div className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
        {slots.map((slot) => (
          <label key={slot} className={`flex items-center gap-2 ${passed(slot) ? 'text-gray-500 dark:text-gray-400' : ''}`}>
            <input type="radio" name={`slot-${item.id}`} value={slot} checked={choice === slot} disabled={passed(slot)} onChange={() => setChoice(slot)} data-testid="interview-slot-option" />
            <span>{formatDateTimeWithZone(slot, locale, timeZone)}</span>
            {passed(slot) && <Badge>{text.slotPassed}</Badge>}
          </label>
        ))}
        <label className="flex items-center gap-2">
          <input type="radio" name={`slot-${item.id}`} value="other" checked={choice === 'other'} onChange={() => setChoice('other')} data-testid="interview-slot-other" />
          <span>{text.scheduleOther}</span>
        </label>
        {choice === 'other' && (
          <div className="pl-6">
            <Input aria-label={text.scheduleOther} type="datetime-local" value={other} onChange={(e) => setOther(e.target.value)} data-testid="interview-slot-other-input" />
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{text.scheduleOtherHint}</p>
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Select label={text.scheduleTimeZone} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} options={timeZoneOptions(timeZone)} data-testid="interview-timezone" />
        <MeetingDurationSelect value={minutes} onChange={setMinutes} disabled={busy} />
        <GuestInviteField guests={guests} onChange={setGuests} max={MAX_INTERVIEW_GUESTS} disabled={busy} testIdPrefix={guestBox} label={text.scheduleGuests} hint={text.scheduleGuestsHint} />
        <div>
          <Input label={t.meetings.meetLink} hint={t.meetings.meetLinkHint} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/abc-defg-hij" data-testid="interview-meet-link" />
          <MeetLinkHint link={link} className="mt-1" />
        </div>
      </div>
      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={scored} onChange={(e) => setScored(e.target.checked)} data-testid="interview-scored" />
        <span>{text.scoreIt}</span>
      </label>
      {scored && <ColleagueChecklist legend={t.interviewPanel.interviewers} hint={text.scoreItHint} chosen={interviewers} onChange={setInterviewers} testId="interview-scorers" />}
      {linkRefusal && <LinkRefusalNotice refusal={linkRefusal} />}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <May permission="company.write"><Button size="sm" loading={busy} onClick={() => void submit()} data-testid="interview-schedule">{text.scheduleConfirm}</Button></May>
    </div>
  );
}

function CancelForm({ item, text, onDone }: { item: Item; text: Text; onDone: () => Promise<void> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await sendRequest(`/api/interview-requests/${item.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reason.trim() ? { reason: reason.trim() } : {}),
      });
      if (!res.ok) { setError(apiFailure(res, await res.json().catch(() => ({})), t, { fallback: text.errors.saveFailed })); return; }
      setOpen(false);
      await onDone();
      recordChanged();
    } finally {
      setBusy(false);
    }
  };
  if (!open) {
    return <May permission="company.write"><Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="interview-cancel">{text.cancelRequest}</Button></May>;
  }
  return (
    <div className="mt-2 w-full space-y-2" data-testid="interview-cancel-form">
      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} aria-label={text.cancelReason} placeholder={text.cancelReason} data-testid="interview-cancel-reason" />
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant="danger" loading={busy} onClick={() => void submit()} data-testid="interview-cancel-confirm">{text.cancelConfirm}</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{text.declineCancel}</Button>
      </div>
    </div>
  );
}

const QUEUE_STEP = 100;
// In the order the work goes: to decide, to give a time, done.
const STATUS_CHIPS = ['', 'PENDING', 'APPROVED', 'SCHEDULED', 'DECLINED', 'CANCELLED'] as const;

export function InterviewRequestsQueue({ mentor = false }: { mentor?: boolean }) {
  const t = useT();
  const toast = useToast();
  const locale = useLocale();
  const text = t.interviewRequests;
  // In the address (docs/lists.md).
  const { values, set } = useListState({ status: '', search: '' });
  const status = knownValue(values.status, STATUS_CHIPS, '');
  const search = values.search.trim();
  const filtered = status !== '' || search !== '';
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [items, setItems] = useState<Item[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [limit, setLimit] = useState(QUEUE_STEP);
  const [hasMore, setHasMore] = useState(false);
  // Which clock the proposed slots are printed on. The endpoint hands back the
  // viewer's saved `User.timezone`; `viewerTimeZone` falls back to the browser's
  // own zone and then to the deployment default, so the "(GMT+3)" label always
  // names a real zone. Null until the first load resolves, which is harmless:
  // the list is fetched in an effect, so no date exists in the server-rendered
  // HTML for a client re-render to disagree with.
  const [timezone, setTimezone] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const qs = new URLSearchParams({ limit: String(limit) });
    if (status) qs.set('status', status);
    if (search) qs.set('search', search);
    const got = await loadJson<{ requests?: Item[]; counts?: Record<string, number>; viewerTimezone?: string | null; hasMore?: boolean }>(`/api/interview-requests?${qs}`);
    if (!isLatest()) return;
    setLoadFailed(got.state !== 'ok');
    if (got.state !== 'ok') return;
    setItems(got.data.requests ?? []);
    setCounts(got.data.counts ?? {});
    setHasMore(!!got.data.hasMore);
    setTimezone(got.data.viewerTimezone ?? null);
  }, [limit, status, search, beginRequest]);

  // A typed search waits for a pause, everything else loads at once.
  useEffect(() => {
    if (!search) { void load(); return; }
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load, search]);
  // WCAG 4.1.3 (#2864): the new result count is spoken while a filter is active.
  useFilterAnnouncement(items && filtered ? resultCountMessage(t.a11y, items.length) : null);
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  const decide = async (id: string, action: 'approve' | 'decline', declineReasonCode?: string, declineNote?: string) => {
    setSavingId(id);
    try {
      const res = await sendRequest(`/api/interview-requests/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'decline' ? { declineReasonCode, declineNote: declineNote || undefined } : {}),
        }),
      });
      if (!res.ok) {
        toast(apiFailure(res, await res.json().catch(() => null), t, { fallback: text.errors.saveFailed }), 'error');
        return;
      }
      setDecliningId(null);
      await load();
      recordChanged();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div data-testid={mentor ? 'mentor-interview-requests' : 'admin-interview-requests'}>
      <h1 className="mb-1 text-2xl font-bold text-gray-900 dark:text-gray-100">{text.title}</h1>
      <p className="mb-6 text-gray-500 dark:text-gray-400">{text.subtitle}</p>
      {(filtered || total > 0) && (
        <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="interview-requests-filters">
          <FilterChips
            testId="interview-requests-status"
            value={status}
            onChange={(next) => set({ status: next })}
            options={STATUS_CHIPS.map((s) => ({ value: s, label: s ? text.statuses[s] : text.filterAll, count: s ? counts[s] ?? 0 : total }))}
          />
          <input
            type="search"
            data-testid="interview-requests-search"
            value={values.search}
            onChange={(e) => set({ search: e.target.value })}
            aria-label={text.searchPlaceholder}
            placeholder={text.searchPlaceholder}
            className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-900 sm:ml-auto sm:w-72"
          />
        </div>
      )}
      {loadFailed && <LoadErrorCard onRetry={() => void load()} title={text.errors.loadFailed} testId="interview-requests-error" />}
      {items === null ? (
        !loadFailed && <PageLoading label={t.common.loading} />
      ) : items.length === 0 && filtered ? (
        <Card><NoMatches onClear={() => set({ status: '', search: '' })} /></Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            testId="interview-requests"
            icon={CalendarClock}
            role={mentor ? 'MENTOR' : 'ADMIN'}
            title={t.emptyStates.interviewRequests.title}
            byRole={{
              ADMIN: {
                body: t.emptyStates.interviewRequests.adminBody,
                action: { label: t.emptyStates.interviewRequests.adminCta, href: '/admin/requisitions' },
              },
              // A mentor cannot open a requisition, so they get the explanation
              // and nothing that would walk into a 403.
              MENTOR: { body: t.emptyStates.interviewRequests.mentorBody },
            }}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const slots = proposedSlots(item.proposedSlots);
            const zone = viewerTimeZone(timezone);
            const meetingHref = item.meetingId ? `${mentor ? '/mentor/meetings' : '/admin/meetings'}?meetingId=${item.meetingId}` : null;
            return (
              <Card key={item.id} data-testid={`interview-request-${item.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words font-semibold text-gray-900 dark:text-gray-100">{item.requisition.title}</h2>
                    <p className="break-words text-sm text-gray-600 dark:text-gray-300">
                      {item.company.name} · <PersonHoverCard personId={item.mentee.id} name={item.mentee.fullName} role="MENTEE" />
                    </p>
                    {/* When it was asked reads as a distance; the hover is on the
                        same named clock as the slots below, not the browser's. */}
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      <RelativeTime
                        date={item.createdAt}
                        title={formatDateTimeWithZone(item.createdAt, locale, viewerTimeZone(timezone))}
                        data-testid="interview-request-requested-at"
                      />
                    </p>
                    {item.note && <p className="mt-2 break-words text-sm text-gray-700 dark:text-gray-300">{item.note}</p>}
                    {slots.length > 0 && (
                      <div className="mt-2 text-sm text-gray-700 dark:text-gray-300">
                        <p className="font-medium">{text.proposedSlots}</p>
                        <ul className="list-inside list-disc">
                          {/* A proposed slot is an appointment someone will be
                              held to, and this queue is read from Turkey and
                              from Germany — so it names its zone (#1422). */}
                          {slots.map((slot) => (
                            <li key={slot}>{formatDateTimeWithZone(slot, locale, viewerTimeZone(timezone))}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <Badge>{text.statuses[item.status as keyof typeof text.statuses] ?? item.status}</Badge>
                </div>
                {item.status === 'PENDING' && (
                  <div className="mt-3 flex gap-2">
                    <May permission="company.write"><Button size="sm" loading={savingId === item.id} onClick={() => void decide(item.id, 'approve')}>{text.approve}</Button>
                    <Button size="sm" variant="outline" disabled={savingId === item.id} onClick={() => setDecliningId(item.id)}>{text.decline}</Button></May>
                  </div>
                )}
                {item.status === 'APPROVED' && (
                  <>
                    <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">{text.pipelineRecommendation}</p>
                    <div className="flex flex-wrap items-start gap-x-2">
                    <ScheduleForm only={items.filter((i) => i.status === 'APPROVED').length === 1} item={item} slots={slots} zone={zone} locale={locale} text={text} onDone={load} />
                    <div className="mt-3 has-[[data-testid=interview-cancel-form]]:w-full"><CancelForm item={item} text={text} onDone={load} /></div>
                    </div>
                  </>
                )}
                {item.status === 'SCHEDULED' && item.scheduledAt && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {/* The confirmed time, on the viewer's named clock (#1422). */}
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100" data-testid="interview-scheduled-at">
                      {text.scheduledAt.replace('{when}', formatDateTimeWithZone(item.scheduledAt, locale, zone))}
                    </p>
                    {meetingHref && (
                      <Link href={meetingHref} className="text-sm font-medium text-blue-600 dark:text-blue-400" data-testid="interview-open-meeting">
                        {text.openMeeting}
                      </Link>
                    )}
                    {item.panelId && (
                      <Link href={`/interviews/${item.panelId}`} className="text-sm font-medium text-blue-600 dark:text-blue-400" data-testid="interview-open-panel">
                        {text.openPanel}
                      </Link>
                    )}
                    <CancelForm item={item} text={text} onDone={load} />
                  </div>
                )}
                {item.status === 'DECLINED' && (item.declineReasonCode || item.declineNote) && (
                  <p className="mt-3 break-words text-sm text-gray-600 dark:text-gray-300" data-testid="interview-declined">
                    {[
                      t.interviewDeclineReasons[item.declineReasonCode as keyof typeof t.interviewDeclineReasons],
                      item.declineNote,
                    ].filter(Boolean).join(' · ')}
                  </p>
                )}
                {item.status === 'CANCELLED' && (
                  <p className="mt-3 text-sm text-gray-600 dark:text-gray-300" data-testid="interview-cancelled">
                    {item.cancelReason ? text.cancelledWithReason.replace('{reason}', item.cancelReason) : text.cancelledNoReason}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <ListCapNote hasMore={hasMore} limit={limit} step={QUEUE_STEP} onLimit={setLimit} />
      <InterviewDeclineDialog
        open={decliningId !== null}
        loading={decliningId !== null && savingId === decliningId}
        onCancel={() => setDecliningId(null)}
        onConfirm={(reasonCode, note) => {
          if (decliningId) void decide(decliningId, 'decline', reasonCode, note);
        }}
      />
    </div>
  );
}
