'use client';

import { StillMissing } from '@/components/ui/StillMissing';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Copy, Check, Video } from 'lucide-react';
import { useT, useLocale } from '@/i18n/client';
import { useShortList } from '@/components/ui/ShortList';
import { formatDateTime } from '@/lib/relativeTime';
import { StartMeetingButton } from '@/components/meeting/StartMeetingButton';
import { browserTimeZone, viewerWallClock, wallClockToInstantISO } from '@/lib/timezone';
import { listedMeetingClosed, splitMeetings } from '@/lib/meetingClosed';
import { PastTimeNotice } from '@/components/meeting/PastTimeNotice';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { apiFailure } from '@/lib/apiFailure';
import { AttendeeTimes } from '@/components/meeting/AttendeeTimes';
import { GuestInviteField, guestBoxEmpty, type PendingGuest } from '@/components/meeting/GuestInviteField';
import { MeetingGuestList, type MeetingGuest } from '@/components/meeting/MeetingGuestList';
import { MAX_GUESTS_PER_MEETING } from '@/lib/meetingGuestLimits';
import { copyToClipboard } from '@/lib/clipboard';
import { MeetingDurationSelect } from '@/components/meeting/MeetingDurationSelect';
import { DEFAULT_MEETING_MINUTES } from '@/lib/meetingDuration';
import { LinkRefusalNotice, MeetLinkHint, readLinkRefusal, type MeetingLinkRefusal } from '@/components/meeting/MeetLinkField';
import { SuggestedTimes } from '@/components/meeting/SuggestedTimes';
import { ConflictNotice, PolicyNotice, readConflict, readPolicy, type MeetingConflict, type MeetingPolicyRefusal } from '@/components/meeting/ConflictNotice';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useMay } from '@/lib/adminTierClient';
import { recordChanged } from '@/lib/recordChange';

interface Meeting {
  id: string;
  relationId: string;
  title: string;
  scheduledAt: string | null;
  durationMinutes?: number | null;
  status?: 'SCHEDULED' | 'CANCELLED';
  endedAt?: string | null;
  meetLink?: string | null;
  guests?: MeetingGuest[];
}

// Schedule a meeting for one mentorship relation, straight from the candidate
// detail screen (#661). Reuses the role-aware /api/meetings endpoint (admins may
// schedule for any relation; a video link auto-generates server-side) and lists
// this relation's meetings with a one-click copyable link.
// One array, so a row without guests is not "new" on every render.
const NO_GUESTS: MeetingGuest[] = [];

export function MeetingSchedulerPanel({
  relationId,
  menteeName,
  menteeTimezone,
}: {
  relationId: string;
  menteeName?: string;
  /** The mentee's saved IANA zone, so the picked time can be confirmed on their clock (#1210). */
  menteeTimezone?: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const mayWrite = useMay('relation.write');
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [meetLink, setMeetLink] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<number>(DEFAULT_MEETING_MINUTES);
  const [guests, setGuests] = useState<PendingGuest[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<MeetingConflict | null>(null);
  const [refusal, setRefusal] = useState<MeetingPolicyRefusal | null>(null);
  // A link refused as typed, or required by the tenant's policy (#2007).
  const [linkRefusal, setLinkRefusal] = useState<MeetingLinkRefusal | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Time optional: a date gives the meeting a time (+ RSVP); no date → no-time
  // meeting (just a link). Sent zone-qualified — see MeetingsManager (#1061).
  const scheduledAt = date ? wallClockToInstantISO(date, time || '00:00') : '';

  const load = useCallback(async () => {
    const got = await loadJson<{ meetings?: Meeting[] }>(`/api/meetings?relationId=${encodeURIComponent(relationId)}`);
    setFailed(got.state === 'failed');
    if (got.state === 'ok') setMeetings(got.data.meetings ?? []);
  }, [relationId]);

  useEffect(() => {
    load();
  }, [load]);

  const copyLink = async (m: Meeting) => {
    if (!m.meetLink) return;

    const didCopy = await copyToClipboard(m.meetLink);

    if (!didCopy) return;

    setCopiedId(m.id);
    setTimeout(() => setCopiedId((cur) => (cur === m.id ? null : cur)), 1800);
  };

  const schedule = async (force = false) => {
    if (!guestBoxEmpty('cand-guest')) return;
    setBusy(true);
    setError(null);
    setConflict(null);
    setRefusal(null);
    setLinkRefusal(null);
    try {
      const res = await sendRequest('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `timeZone`: the clock the date/time inputs were read on (#1210).
        body: JSON.stringify({
          relationIds: [relationId],
          title,
          scheduledAt,
          meetLink,
          durationMinutes,
          timeZone: browserTimeZone() ?? undefined,
          guests: guests.length > 0 ? guests : undefined,
          ...(force ? { force: true } : {}),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const [taken, ruled, badLink] = [readConflict(body), readPolicy(body), readLinkRefusal(body)];
        setConflict(taken);
        setRefusal(ruled);
        setLinkRefusal(badLink);
        // Anything else used to look like a click that did nothing (#4284).
        if (!taken && !ruled && !badLink) setError(apiFailure(res, body, t));
      } else {
        toast(t.meetings.scheduledCount.replace('{n}', '1'));
        setTitle('');
        setDate('');
        setTime('');
        setMeetLink('');
        setGuests([]);
        await load();
        recordChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  // Still to come first, soonest at the top; what is over below it (#4284).
  const { open, past } = splitMeetings(meetings);
  const earlier = useShortList(past, 4, 'pair-meetings-more');

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Video className="h-5 w-5 text-blue-600" />
          <CardTitle>{mayWrite ? t.meetings.schedule : t.meetings.title}</CardTitle>
          {/* Planning and calling are different intents: the form below books a
              time, this books nothing and opens a room now (#1053). */}
          {mayWrite && <StartMeetingButton
            className="ml-auto"
            target={{ relationIds: [relationId] }}
            defaultTitle={
              menteeName
                ? t.meetingRoom.instant.defaultWith.replace('{name}', menteeName)
                : t.meetingRoom.instant.panelTitle
            }
            testId="start-meeting-candidate"
          />}
        </div>
      </CardHeader>

      {mayWrite && <>
      {/* Times free for both, on both clocks (#1999): a pick fills the date and
          time below on this browser's clock — the one the inputs are read in. */}
      <SuggestedTimes
        relationId={relationId}
        onPick={(startISO) => {
          const [d, at] = viewerWallClock(startISO).split('T');
          setDate(d);
          setTime(at);
        }}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
        <div className="sm:col-span-2">
          <Input label={t.meetings.meetingTitle} maxLength={TEXT_LIMITS.meetingTopic} value={title} onChange={(e) => setTitle(e.target.value)} list="cand-meeting-topics" />
          <datalist id="cand-meeting-topics">
            {(t.meetings.topics as string[]).map((topic) => <option key={topic} value={topic} />)}
          </datalist>
        </div>
        <div>
          <label htmlFor="meeting-scheduler-panel-date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t.meetings.date}</label>
          <input id="meeting-scheduler-panel-date" type="date" aria-label={t.meetings.date} value={date} onChange={(e) => setDate(e.target.value)} className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm" />
        </div>
        <div>
          <label htmlFor="meeting-scheduler-panel-time" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{t.meetings.time}</label>
          <input id="meeting-scheduler-panel-time" type="time" aria-label={t.meetings.time} value={time} onChange={(e) => setTime(e.target.value)} className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm" />
        </div>
        <div>
          <MeetingDurationSelect value={durationMinutes} onChange={setDurationMinutes} disabled={busy} />
        </div>
        <div className="sm:col-span-2 empty:hidden"><PastTimeNotice at={scheduledAt} /></div>
        {scheduledAt && (
          <div className="sm:col-span-2">
            <AttendeeTimes
              instantISO={scheduledAt}
              people={[
                { name: t.meetings.you, timezone: browserTimeZone() },
                { name: menteeName ?? '', timezone: menteeTimezone },
              ].filter((p) => p.name)}
            />
          </div>
        )}
        <div className="sm:col-span-2">
          <Input label={t.meetings.meetLink} placeholder="https://meet.google.com/abc-defg-hij" hint={t.meetings.meetLinkHint} value={meetLink} onChange={(e) => setMeetLink(e.target.value)} />
          <MeetLinkHint link={meetLink} className="mt-1" />
        </div>
        {linkRefusal && (
          <div className="sm:col-span-2">
            <LinkRefusalNotice refusal={linkRefusal} />
          </div>
        )}
        <div className="sm:col-span-2">
          <GuestInviteField
            guests={guests}
            onChange={setGuests}
            max={MAX_GUESTS_PER_MEETING}
            disabled={busy}
            testIdPrefix="cand-guest"
          />
        </div>
        <div className="sm:col-span-2">
          <Button onClick={() => schedule()} loading={busy} disabled={!title}>
            {t.meetings.sendInvite}
          </Button>
          <StillMissing className="mt-1" of={[[t.meetings.meetingTitle, !title]]} />
        </div>
        {error && <p role="alert" data-testid="pair-meeting-error" className="sm:col-span-2 text-sm text-red-600">{error}</p>}
        {conflict && (
          <div className="sm:col-span-2">
            <ConflictNotice conflict={conflict} busy={busy} onForce={() => schedule(true)} />
          </div>
        )}
        {refusal && (
          <div className="sm:col-span-2">
            <PolicyNotice refusal={refusal} busy={busy} onForce={() => schedule(true)} />
          </div>
        )}
      </div>
      </>}

      {failed && <div className="mt-4"><LoadErrorLine onRetry={() => void load()} testId="pair-meetings-error" /></div>}
      {!mayWrite && !failed && meetings.length === 0 && <p className="text-sm text-gray-500">{t.meetings.none}</p>}
      {meetings.length > 0 && (
        <div className="mt-4 divide-y divide-gray-50 dark:divide-gray-800 border-t border-gray-100 dark:border-gray-800 pt-2">
          {[...open, ...earlier.shown].map((m) => {
            const closed = listedMeetingClosed(m) !== null;
            return (
            <div key={m.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className={`text-sm font-medium truncate ${closed ? 'text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>{m.title}</p>
                <p className="text-xs text-gray-500">{m.scheduledAt ? formatDateTime(m.scheduledAt, locale) : t.meetings.noTime}</p>
                {m.meetLink && !closed && (
                  <a href={m.meetLink} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 dark:text-blue-400 hover:underline truncate block max-w-[18rem]">
                    {m.meetLink}
                  </a>
                )}
                <MeetingGuestList meetingId={m.id} guests={m.guests ?? NO_GUESTS} editable={mayWrite && !closed} />
              </div>
              {m.status === 'CANCELLED' && <Badge variant="danger">{t.meetings.cancelledBadge}</Badge>}
              {m.meetLink && !closed && (
                <Button variant="outline" size="sm" onClick={() => copyLink(m)} aria-label={t.meetings.copyLink}>
                  {copiedId === m.id ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === m.id ? t.meetings.linkCopied : t.meetings.copyLink}
                </Button>
              )}
            </div>
            );
          })}
        </div>
      )}
      {earlier.more}
    </Card>
  );
}
