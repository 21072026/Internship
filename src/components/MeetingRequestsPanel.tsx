'use client';

import { StillMissing } from '@/components/ui/StillMissing';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useT, useLocale } from '@/i18n/client';
import { formatDateTime } from '@/lib/relativeTime';
import { AttendeeTimes } from '@/components/meeting/AttendeeTimes';
import { browserTimeZone, wallClockToInstantISO } from '@/lib/timezone';
import { ConflictNotice, PolicyNotice, readConflict, readPolicy, type MeetingConflict, type MeetingPolicyRefusal } from '@/components/meeting/ConflictNotice';
import { LinkRefusalNotice, readLinkRefusal, type MeetingLinkRefusal } from '@/components/meeting/MeetLinkField';
import { filterBookedOccurrences } from '@/lib/busyWindowsRule';
import { DEFAULT_MEETING_MINUTES } from '@/lib/meetingDuration';
import { isPastTime } from '@/lib/pastTime';
import { SuggestedTimes } from '@/components/meeting/SuggestedTimes';
import { expandSlots, matchesSlot, type AvailabilityExceptionRange, type SlotOccurrence, type WeeklySlot } from '@/lib/availabilitySlots';
import { apiFailure } from '@/lib/apiFailure';
import { useToast } from '@/components/ui/Toast';
import { sendRequest } from '@/lib/sendRequest';
import { recordChanged } from '@/lib/recordChange';

interface MReq {
  id: string;
  topic: string;
  proposedAt: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  // Set when this is a counter-proposal (#1982): the invitee declined that
  // meeting from the RSVP page and suggested `proposedAt` instead.
  counterOfMeeting?: { id: string; title: string; scheduledAt: string | null; status: string } | null;
}

// mode='request' → the mentee proposes meetings + sees status.
// mode='manage'  → the mentor accepts/declines pending requests.
// `readOnly` keeps the list of past requests visible but closes the form — an
// archived mentorship (#1408) takes no new meeting requests, and /api/meeting-
// requests rejects them too.
export function MeetingRequestsPanel({
  relationId,
  mode,
  counterpart,
  readOnly = false,
}: {
  relationId: string;
  mode: 'request' | 'manage';
  readOnly?: boolean;
  /**
   * The other side of the relation. A mentee proposing a slot is proposing it
   * on their own clock to somebody who may be on another one, so the proposal
   * form previews both before it is sent (#1210).
   *
   * `id` (#1361) lets the mentee side read the mentor's posted availability and
   * offer those hours as concrete choices instead of an empty datetime field.
   */
  counterpart?: { id?: string; name: string; timezone?: string | null };
}) {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const [reqs, setReqs] = useState<MReq[]>([]);
  const [topic, setTopic] = useState('');
  const [when, setWhen] = useState('');
  const [conflict, setConflict] = useState<MeetingConflict | null>(null);
  // The mentor's booking rules (#2003): which one a request ran into.
  const [refusal, setRefusal] = useState<MeetingPolicyRefusal | null>(null);
  // Accepting needs an external room under the tenant's policy, and the
  // mentor has none saved (#2007).
  const [linkRefusal, setLinkRefusal] = useState<MeetingLinkRefusal | null>(null);
  const [booking, setBooking] = useState<{ slotMinutes: number | null; minNoticeMinutes: number | null } | null>(null);
  const [busyHours, setBusyHours] = useState<{ start: string; end: string }[]>([]);
  const [busy, setBusy] = useState(false);
  // The mentor's posted weekly hours, and the zone they are written in (#1361).
  // Empty is the normal, supported state: a mentor who has posted nothing still
  // gets free-text requests, which is how this worked before.
  const [slots, setSlots] = useState<WeeklySlot[] | null>(null);
  const [slotZone, setSlotZone] = useState<string | null>(null);
  // The mentor's away windows (#2001): no hour on those dates is offered.
  const [awayDates, setAwayDates] = useState<AvailabilityExceptionRange[]>([]);
  // A picked occurrence is kept as an exact instant, NOT as a datetime-local
  // string. The slot's wall clock belongs to the mentor's zone; round-tripping
  // it through the date field would re-read it on the mentee's clock and move
  // the meeting by the offset between them.
  const [picked, setPicked] = useState<SlotOccurrence | null>(null);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const load = useCallback(async () => {
    const got = await loadJson<{ requests?: MReq[] }>(`/api/meeting-requests?relationId=${relationId}`);
    if (got.state === 'ok') setReqs(got.data.requests ?? []);
    setLoadState(got.state === 'failed' ? 'failed' : 'ready');
  }, [relationId]);
  useEffect(() => { load(); }, [load]);

  // Both sides read availability, for opposite reasons: the mentee to be
  // offered the hours, the mentor to see which of their own hours a request
  // landed on. The mentor reads their own (no query parameter); the mentee
  // reads their mentor's, which the endpoint allows precisely because they are
  // paired (#1358).
  const availabilityUrl =
    mode === 'manage' ? '/api/availability' : counterpart?.id ? `/api/availability?mentorId=${counterpart.id}` : null;
  useEffect(() => {
    if (!availabilityUrl) { setSlots([]); return; }
    let cancelled = false;
    fetch(availabilityUrl)
      .then((r) => (r.ok ? r.json() : { slots: [] }))
      .then((d) => {
        if (cancelled) return;
        setSlots(d.slots ?? []);
        setSlotZone(d.timezone ?? null);
        setAwayDates(d.exceptions ?? []);
        setBusyHours(d.busy ?? []);
        setBooking(d.booking ?? null);
      })
      // A failed read must not strand the form: fall back to free text rather
      // than leaving the picker in a permanent loading state (#1374's shape).
      .catch(() => { if (!cancelled) setSlots([]); });
    return () => { cancelled = true; };
  }, [availabilityUrl]);

  // The reason shows next to the form when the answer names one; any other
  // refusal, or a dropped connection, is a toast (#4191).
  const sayWhy = (res: Response, body: unknown) => {
    const taken = readConflict(body);
    const policy = readPolicy(body);
    const link = readLinkRefusal(body);
    setConflict(taken);
    setRefusal(policy);
    setLinkRefusal(link);
    if (!res.ok && !taken && !policy && !link) toast(apiFailure(res, body, t), 'error');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const proposedAt = picked ? picked.startISO : when ? new Date(when).toISOString() : '';
    if (!topic.trim() || !proposedAt) return;
    setBusy(true);
    try {
      const res = await sendRequest('/api/meeting-requests', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relationId, topic, proposedAt }),
      });
      // The hour is already taken (#1995), or a booking rule says no (#2003):
      // say which instead of a silent no-op.
      const body = await res.json().catch(() => null);
      sayWhy(res, body);
      if (res.ok) { setTopic(''); setWhen(''); setPicked(null); await load(); recordChanged(); }
    } finally {
      setBusy(false);
    }
  };

  const handle = async (id: string, action: 'accept' | 'decline') => {
    setBusy(true);
    try {
      // Accepting a counter-proposal MOVES the meeting it counters, through the
      // one reschedule route (#1980) — conflicts and booking rules included —
      // and only then records the answer. Never a second meeting.
      const counter = reqs.find((r) => r.id === id)?.counterOfMeeting;
      if (action === 'accept' && counter) {
        const proposedAt = reqs.find((r) => r.id === id)!.proposedAt;
        const moved = await sendRequest(`/api/meetings/${encodeURIComponent(counter.id)}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scheduledAt: proposedAt }),
        });
        if (!moved.ok) {
          sayWhy(moved, await moved.json().catch(() => null));
          return;
        }
      }
      const res = await sendRequest(`/api/meeting-requests/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
      });
      // Taken since it was asked for, or against the rules: the request stays
      // pending, the reason shows.
      sayWhy(res, await res.json().catch(() => null));
      await load();
      recordChanged();
    } finally {
      setBusy(false);
    }
  };

  // `datetime-local` yields "2026-08-03T16:30" with no zone; read it on the
  // browser's clock, which is the one the mentee picked it on (#1061).
  const [proposedDate = '', proposedTime = ''] = when.split('T');
  const proposedInstantISO = when ? wallClockToInstantISO(proposedDate, proposedTime) : '';

  // Concrete date-times from the mentor's weekly hours.
  // An hour already booked for either of the pair is not offered (#1995); the
  // request would only be refused. Every block of the three weeks is expanded
  // before the booked ones go, so a full first week cannot hide the free second
  // one (#4278); what is left is trimmed to what is shown.
  const booked = busyHours.map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
  const offers =
    slots && slots.length > 0
      ? filterBookedOccurrences(
          // Sliced into the mentor's session length and cut at their notice
          // horizon (#2003); `busy` already carries their buffer.
          expandSlots(slots, slotZone, { from: new Date(), weeks: 3, limit: 2000, exceptions: awayDates, slotMinutes: booking?.slotMinutes, minNoticeMinutes: booking?.minNoticeMinutes }).map((o) => {
            const start = new Date(o.startISO);
            return { ...o, start, end: new Date(start.getTime() + (o.minutes ?? DEFAULT_MEETING_MINUTES) * 60_000) };
          }),
          booked,
        ).slice(0, 12)
      : [];
  const hasOffers = offers.length > 0;

  // A request for a time that is over is refused by the server too (#4188).
  const whenPassed = isPastTime(proposedInstantISO);

  const statusLabel = (s: string) => (t.portal.meetingRequests.status as Record<string, string>)[s] ?? s;
  const variant = (s: string) => (s === 'ACCEPTED' ? 'success' : s === 'DECLINED' ? 'danger' : 'warning');
  const pending = reqs.filter((r) => r.status === 'PENDING');
  const list = mode === 'manage' ? pending : reqs;

  return (
    <Card>
      <CardHeader><CardTitle>{mode === 'manage' ? t.portal.meetingRequests.titleManage : t.portal.meetingRequests.title}</CardTitle></CardHeader>

      {conflict && <div className="mb-4"><ConflictNotice conflict={conflict} /></div>}
      {refusal && <div className="mb-4"><PolicyNotice refusal={refusal} name={mode === 'request' ? counterpart?.name : undefined} /></div>}
      {linkRefusal && <div className="mb-4"><LinkRefusalNotice refusal={linkRefusal} /></div>}

      {/* Times free for both, on both clocks (#1999). Picking one fills the
          request below exactly like picking an offered slot does. */}
      {mode === 'request' && !readOnly && (
        <SuggestedTimes
          relationId={relationId}
          onPick={(startISO) => {
            setWhen('');
            setPicked({ slotId: 'suggested', startISO, date: startISO.slice(0, 10), weekday: new Date(startISO).getUTCDay(), startTime: '', endTime: '' });
          }}
        />
      )}

      {/* Picking one of the mentor's offered slots is a write action like the
          form below, so an archived mentorship closes both (#1408). */}
      {mode === 'request' && !readOnly && hasOffers && (
        <div className="mb-4" data-testid="slot-offers">
          <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
            {t.portal.meetingRequests.pickSlot}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {offers.map((o) => {
              const isPicked = picked?.startISO === o.startISO;
              return (
                <button
                  key={o.startISO}
                  type="button"
                  aria-pressed={isPicked}
                  data-testid={`slot-offer-${o.startISO}`}
                  onClick={() => {
                    // Picking a slot and typing a time are two ways to say the
                    // same thing, so choosing one clears the other — otherwise
                    // the form would hold two answers and silently prefer one.
                    setPicked(isPicked ? null : o);
                    setWhen('');
                  }}
                  className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    isPicked
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 font-medium'
                      : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:border-gray-400'
                  }`}
                >
                  {formatDateTime(o.startISO, locale)}
                </button>
              );
            })}
          </div>
          {slotZone && (
            <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
              {t.portal.meetingRequests.slotZone
                .replace('{name}', counterpart?.name ?? '')
                .replace('{zone}', slotZone)}
            </p>
          )}
        </div>
      )}

      {mode === 'request' && !readOnly && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2 mb-4">
          <div className="flex-1 min-w-[160px]"><Input label={t.portal.meetingRequests.topic} value={topic} onChange={(e) => setTopic(e.target.value)} /></div>
          <div className="min-w-[180px]">
            <Input
              label={hasOffers ? t.portal.meetingRequests.whenOther : t.portal.meetingRequests.when}
              type="datetime-local"
              value={when}
              onChange={(e) => { setWhen(e.target.value); setPicked(null); }}
            />
          </div>
          <Button type="submit" size="sm" loading={busy} disabled={!topic.trim() || (!when && !picked) || whenPassed}>{t.portal.meetingRequests.request}</Button>
          <StillMissing className="w-full" of={[[t.portal.meetingRequests.topic, !topic.trim()], [t.portal.meetingRequests.when, !when && !picked]]} />
          {whenPassed && <p role="status" data-testid="meeting-request-past" className="w-full text-sm text-amber-700 dark:text-amber-300">{t.apiErrors.codes.slot_in_past}</p>}
          {(when || picked) && !whenPassed && counterpart && (
            <div className="w-full">
              <AttendeeTimes
                instantISO={picked ? picked.startISO : proposedInstantISO}
                people={[
                  { name: t.meetings.you, timezone: browserTimeZone() },
                  { name: counterpart.name, timezone: counterpart.timezone },
                ]}
              />
            </div>
          )}
        </form>
      )}

      {loadState === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="meeting-requests-load-error" />}
      {list.length === 0 ? (
        loadState === 'ready' && <p className="text-sm text-gray-400">{mode === 'manage' ? t.portal.meetingRequests.noneManage : t.portal.meetingRequests.none}</p>
      ) : (
        <div className="space-y-2">
          {list.map((r) => (
            <div key={r.id} data-testid={`mreq-${r.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">{r.topic}</p>
                {r.counterOfMeeting?.scheduledAt && (
                  <p className="text-xs text-gray-500 dark:text-gray-400" data-testid={`mreq-counter-${r.id}`}>
                    {t.portal.meetingRequests.counterOf.replace('{when}', formatDateTime(r.counterOfMeeting.scheduledAt, locale))}
                  </p>
                )}
                <p className="text-xs text-gray-400">
                  {formatDateTime(r.proposedAt, locale)}
                  {/* Derived, never stored: the request keeps only an instant,
                      and hours the mentor has since deleted should stop being
                      claimed as theirs (#1361). */}
                  {mode === 'manage' && slots && matchesSlot(new Date(r.proposedAt), slots, slotZone) && (
                    <span data-testid={`mreq-from-slot-${r.id}`} className="ml-2 text-green-700 dark:text-green-400">
                      {t.portal.meetingRequests.fromYourHours}
                    </span>
                  )}
                </p>
                {/* The hour went by unanswered: only a decline is left (#4280). */}
                {mode === 'manage' && !readOnly && isPastTime(r.proposedAt) && (
                  <p className="text-xs text-amber-700 dark:text-amber-300" data-testid={`mreq-past-${r.id}`}>{t.apiErrors.codes.date_passed}</p>
                )}
              </div>
              {mode === 'manage' && !readOnly ? (
                <div className="flex gap-2 flex-shrink-0">
                  <Button size="sm" loading={busy} disabled={isPastTime(r.proposedAt)} onClick={() => handle(r.id, 'accept')}>{t.portal.meetingRequests.accept}</Button>
                  <Button size="sm" variant="outline" loading={busy} onClick={() => handle(r.id, 'decline')}>{t.portal.meetingRequests.decline}</Button>
                </div>
              ) : (
                <Badge variant={variant(r.status)}>{statusLabel(r.status)}</Badge>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
