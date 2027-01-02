'use client';

// Group sessions and office hours (#1856) — one board for the three shells.
// Everyone sees the sessions open to them and registers or leaves; a host (a
// mentor for their own sessions, an admin for the org's) also creates,
// publishes, cancels and records attendance. What a viewer may do is decided
// by the API (`canManage`, the join link it returns or withholds); this
// component only renders what it was given.

import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { notArchived } from '@/lib/notArchived';
import { tabKeys } from '@/components/ui/rovingKeys';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ExternalLink, MapPin, Users, Video } from 'lucide-react';
import { useLocale, useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { personHref } from '@/lib/personHref';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ExportCsvLink } from '@/components/admin/ExportCsvLink';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { PageLoading } from '@/components/ui/Skeleton';
import { LinkRefusalNotice, MeetLinkHint, readLinkRefusal, type MeetingLinkRefusal } from '@/components/meeting/MeetLinkField';
import { apiFailure } from '@/lib/apiFailure';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { formatDateTimeWithZone } from '@/lib/relativeTime';
import { parseWallClockInZone, timeZoneOptions, viewerTimeZone, wallClockAt } from '@/lib/timezone';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { EVENT_ATTENDANCE_STATES, EVENT_AUDIENCES, attendanceOpen, EVENT_LIST_SIZE, eventPhase } from '@/lib/groupEventRule';
import { sendRequest } from '@/lib/sendRequest';
import { useOptions, useStaffOptions } from '@/lib/useOptions';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { OptionsError } from '@/components/ui/OptionsError';
import { interpolate } from '@/lib/interpolate';
import { May } from '@/lib/adminTierClient';

interface MyRegistration {
  state: 'REGISTERED' | 'WAITLISTED' | 'CANCELLED';
  attendance: string | null;
}

interface EventItem {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  timeZone: string;
  durationMinutes: number;
  capacity: number | null;
  seatsTaken: number;
  location: string | null;
  joinUrl: string | null;
  audience: string;
  publishedAt: string | null;
  cancelledAt: string | null;
  host: { id: string; fullName: string };
  program: { id: string; name: string } | null;
  waitlisted: number;
  canManage: boolean;
  myRegistration: MyRegistration | null;
}

interface Participant {
  userId: string;
  state: string;
  attendance: string | null;
  user: { fullName: string; role: string };
}

/** The public Jitsi instance cuts embedded calls at five minutes; say so wherever its link shows. */
const isPublicJitsi = (url: string | null) => {
  try {
    return url ? new URL(url).hostname === 'meet.jit.si' : false;
  } catch {
    return false;
  }
};

export function GroupEventsBoard({ canCreate = false, isAdmin = false }: { canCreate?: boolean; isAdmin?: boolean }) {
  const t = useT();
  const g = t.groupEvents;
  const locale = useLocale();
  const confirm = useConfirm();
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [limit, setLimit] = useState(EVENT_LIST_SIZE);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<{ id: string; text: string; error: boolean } | null>(null);
  // The form for a new session; `from` is the one it starts as a copy of.
  const [creating, setCreating] = useState<{ from?: EventItem } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const latest = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = latest();
    setFailed(false);
    const res = await loadJson<{ events: EventItem[]; hasMore?: boolean }>(`/api/events?limit=${limit}${when === 'past' ? '&when=past' : ''}`);
    if (!isLatest()) return;
    if (res.state === 'ok') {
      setEvents(res.data.events);
      setHasMore(!!res.data.hasMore);
    } else setFailed(true);
  }, [when, limit, latest]);

  useEffect(() => {
    void load();
  }, [load]);

  const show = (w: 'upcoming' | 'past') => {
    if (w === when) return;
    setEvents(null);
    setEditing(null);
    setNotice(null);
    setLimit(EVENT_LIST_SIZE);
    setHasMore(false);
    setWhen(w);
  };

  // Deep link from a notification: `?event=<id>` brings that card into view, on
  // whichever tab it is by now — the session may be over when the link is opened.
  const linked = useSearchParams().get('event');
  const search = useRef<{ id: string; tried: number } | null>(null);
  useEffect(() => {
    search.current = linked ? { id: linked, tried: 0 } : null;
    if (linked) setOpen(linked);
  }, [linked]);
  useEffect(() => {
    const target = search.current;
    if (!target || !events) return;
    if (events.some((e) => e.id === target.id)) {
      search.current = null;
      document.getElementById(`event-${target.id}`)?.scrollIntoView({ block: 'center' });
      return;
    }
    // The other tab once, then back to where the reader started.
    target.tried += 1;
    if (target.tried >= 2) search.current = null;
    setEvents(null);
    setWhen((w) => (w === 'past' ? 'upcoming' : 'past'));
  }, [events, linked]);

  async function act(id: string, url: string, init: RequestInit, done?: (body: { state?: string }) => string) {
    setBusy(id);
    setNotice(null);
    try {
      const res = await sendRequest(url, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setNotice({ id, text: apiFailure(res, body, t, { codes: g.codes, fallback: g.actionError }), error: true });
      else if (done) setNotice({ id, text: done(body), error: false });
      await load();
    } finally {
      setBusy(null);
    }
  }

  const register = (e: EventItem) =>
    act(e.id, `/api/events/${e.id}/register`, { method: 'POST' }, (b) => (b.state === 'WAITLISTED' ? g.waitlisted : g.registered));
  const unregister = async (e: EventItem) => {
    // A seat of a capped session goes to the waitlist in the same request.
    const holdsSeat = e.capacity != null && e.myRegistration?.state === 'REGISTERED';
    if (holdsSeat && !(await confirm({ message: interpolate(g.leaveConfirm, { title: e.title }), confirmLabel: g.cancelRegistration, danger: true }))) return;
    await act(e.id, `/api/events/${e.id}/register`, { method: 'DELETE' }, () => g.left);
  };
  const publish = (e: EventItem) =>
    act(e.id, `/api/events/${e.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ publish: true }) });

  const when_ = (iso: string) => formatDateTimeWithZone(iso, locale, viewerTimeZone());

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{g.title}</h1>
          <p className="mt-1 text-gray-500">{canCreate ? g.subtitleHost : g.subtitle}</p>
        </div>
        {canCreate && !creating && <May permission="program.write"><Button onClick={() => setCreating({})} data-testid="event-create-open">{g.create}</Button></May>}
      </div>

      {creating && (
        <EventForm
          key={creating.from?.id ?? 'new'}
          from={creating.from}
          isAdmin={isAdmin}
          onClose={() => setCreating(null)}
          onSaved={() => {
            setCreating(null);
            void load();
          }}
        />
      )}

      <div className="mb-4 flex gap-2" role="tablist" onKeyDown={tabKeys}>
        {(['upcoming', 'past'] as const).map((w) => (
          <Button key={w} size="sm" role="tab" aria-selected={when === w} tabIndex={when === w ? 0 : -1} variant={when === w ? 'primary' : 'outline'} onClick={() => show(w)} data-testid={`event-tab-${w}`}>
            {w === 'upcoming' ? g.upcoming : g.past}
          </Button>
        ))}
      </div>

      {failed && <LoadErrorLine onRetry={() => void load()} testId="events-load-error" />}
      {!events && !failed && <PageLoading label={t.common.loading} />}
      {events && events.length === 0 && <p className="text-gray-500">{when === 'past' ? g.emptyPast : g.empty}</p>}

      <div className="space-y-4">
        {events?.map((e) => {
          const shape = { startsAt: new Date(e.startsAt), durationMinutes: e.durationMinutes, publishedAt: e.publishedAt ? new Date(e.publishedAt) : null, cancelledAt: e.cancelledAt ? new Date(e.cancelledAt) : null };
          const phase = eventPhase(shape, new Date());
          const mine = e.myRegistration?.state === 'CANCELLED' ? null : e.myRegistration;
          const isHost = e.canManage;
          const started = new Date(e.startsAt).getTime() <= Date.now();
          return (
            <Card key={e.id} id={`event-${e.id}`} className={`p-4 ${linked === e.id ? 'ring-2 ring-blue-400' : ''}`} data-testid={`event-card-${e.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{e.title}</h2>
                  <p className="text-sm text-gray-600 dark:text-gray-300">
                    {when_(e.startsAt)} · {interpolate(g.minutes, { n: e.durationMinutes })} · {interpolate(g.hostedBy, { name: e.host.fullName })}
                  </p>
                  <p className="text-sm text-gray-500">
                    {g.audience[e.audience as keyof typeof g.audience] ?? e.audience}
                    {e.program ? ` · ${e.program.name}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {phase === 'draft' && <Badge variant="warning">{g.draft}</Badge>}
                  {phase === 'cancelled' && <Badge variant="danger">{g.cancelled}</Badge>}
                  {phase === 'live' && <Badge variant="success">{g.live}</Badge>}
                  {mine && (
                    <Badge variant={mine.state === 'REGISTERED' ? 'success' : 'info'} data-testid={`event-my-state-${e.id}`}>
                      {g.state[mine.state]}
                    </Badge>
                  )}
                </div>
              </div>

              {e.description && <p className="mt-2 whitespace-pre-line text-sm text-gray-700 dark:text-gray-300">{e.description}</p>}

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
                <span className="inline-flex items-center gap-1" data-testid={`event-seats-${e.id}`}>
                  <Users className="h-4 w-4" aria-hidden />
                  {e.capacity != null ? interpolate(g.seats, { taken: e.seatsTaken, capacity: e.capacity }) : interpolate(g.seatsOpen, { taken: e.seatsTaken })}
                  {e.waitlisted > 0 && ` · ${interpolate(g.waiting, { count: e.waitlisted })}`}
                </span>
                {e.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-4 w-4" aria-hidden />
                    {interpolate(g.inPerson, { location: e.location })}
                  </span>
                )}
              </div>

              {e.joinUrl && (phase === 'upcoming' || phase === 'live' || phase === 'draft') && (
                <div className="mt-3">
                  <a href={e.joinUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">
                    <Video className="h-4 w-4" aria-hidden />
                    {g.join}
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                  {isPublicJitsi(e.joinUrl) && (
                    <p className="mt-1 text-xs text-gray-500" data-testid={`event-video-note-${e.id}`}>
                      {g.videoNote}
                    </p>
                  )}
                </div>
              )}

              {mine?.attendance && (
                <p className="mt-2 text-sm text-gray-700 dark:text-gray-300" data-testid={`event-my-attendance-${e.id}`}>
                  {interpolate(g.yourAttendance, { state: g.attendance[mine.attendance as keyof typeof g.attendance] ?? mine.attendance })}
                </p>
              )}

              {notice?.id === e.id && (
                <p
                  role={notice.error ? 'alert' : 'status'}
                  className={`mt-3 rounded-md p-3 text-sm ${notice.error ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}
                  data-testid="event-notice"
                >
                  {notice.text}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                {!isHost && phase === 'upcoming' && !mine && (
                  <Button size="sm" loading={busy === e.id} onClick={() => register(e)} data-testid={`event-register-${e.id}`}>
                    {e.capacity != null && e.seatsTaken >= e.capacity ? g.joinWaitlist : g.register}
                  </Button>
                )}
                {!isHost && phase === 'upcoming' && mine && (
                  <Button size="sm" variant="outline" loading={busy === e.id} onClick={() => unregister(e)} data-testid={`event-unregister-${e.id}`}>
                    {mine.state === 'WAITLISTED' ? g.leaveWaitlist : g.cancelRegistration}
                  </Button>
                )}
                {isHost && phase === 'draft' && !started && (
                  <May permission="program.write"><Button size="sm" loading={busy === e.id} onClick={() => publish(e)} data-testid={`event-publish-${e.id}`}>
                    {g.publish}
                  </Button></May>
                )}
                {isHost && (
                  <Button size="sm" variant="outline" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id} data-testid={`event-participants-${e.id}`}>
                    {g.participants}
                  </Button>
                )}
                {isHost && (phase === 'draft' || phase === 'upcoming') && editing !== e.id && (
                  <May permission="program.write"><Button size="sm" variant="outline" onClick={() => setEditing(e.id)} data-testid={`event-edit-${e.id}`}>
                    {t.common.edit}
                  </Button></May>
                )}
                {isHost && canCreate && (
                  <May permission="program.write"><Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCreating({ from: e });
                      window.scrollTo({ top: 0 });
                    }}
                    data-testid={`event-copy-${e.id}`}
                  >
                    {g.copy}
                  </Button></May>
                )}
                {isHost && (phase === 'draft' || phase === 'upcoming') && (
                  <May permission="program.write"><Button size="sm" variant="ghost" onClick={() => setCancelId(e.id)} data-testid={`event-cancel-${e.id}`}>
                    {g.cancelEvent}
                  </Button></May>
                )}
              </div>

              {isHost && phase === 'draft' && started && <p className="mt-2 text-xs text-gray-500">{g.draftStarted}</p>}

              {isHost && editing === e.id && (
                <EventForm
                  event={e}
                  isAdmin={isAdmin}
                  onClose={() => setEditing(null)}
                  onSaved={() => {
                    setEditing(null);
                    void load();
                  }}
                />
              )}

              {isHost && open === e.id && <ParticipantsPanel event={e} isAdmin={isAdmin} attendanceOpen={attendanceOpen(shape, new Date())} />}
            </Card>
          );
        })}
      </div>
      <ListCapNote hasMore={!failed && !!events && hasMore} limit={limit} step={EVENT_LIST_SIZE} onLimit={setLimit} />

      <ConfirmDialog
        open={cancelId !== null}
        message={g.cancelConfirm}
        confirmLabel={g.cancelEvent}
        cancelLabel={g.form.close}
        variant="danger"
        loading={busy === cancelId}
        onCancel={() => setCancelId(null)}
        onConfirm={() => {
          const id = cancelId;
          if (!id) return;
          void act(id, `/api/events/${id}/cancel`, { method: 'POST' }).then(() => setCancelId(null));
        }}
      />
    </div>
  );
}

function ParticipantsPanel({ event, isAdmin, attendanceOpen }: { event: EventItem; isAdmin: boolean; attendanceOpen: boolean }) {
  const t = useT();
  const g = t.groupEvents;
  const [rows, setRows] = useState<Participant[] | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await loadJson<{ participants?: Participant[] }>(`/api/events/${event.id}`);
    if (res.state !== 'ok') {
      setState('failed');
      return;
    }
    setRows(res.data.participants ?? []);
    setState('ready');
  }, [event.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function mark(userId: string, attendance: string) {
    setMarking(userId);
    setError(null);
    try {
      const res = await sendRequest(`/api/events/${event.id}/attendance`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId, attendance: attendance || null }),
      });
      if (!res.ok) {
        setError(apiFailure(res, await res.json().catch(() => null), t, { codes: g.codes, fallback: g.actionError }));
        return;
      }
      setRows((list) => list?.map((p) => (p.userId === userId ? { ...p, attendance: attendance || null } : p)) ?? list);
    } finally {
      setMarking(null);
    }
  }

  const unmarked = rows?.filter((p) => p.state === 'REGISTERED' && !p.attendance).length ?? 0;
  async function markRest() {
    setMarking('rest');
    setError(null);
    try {
      const res = await sendRequest(`/api/events/${event.id}/attendance`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ unmarked: 'ATTENDED' }),
      });
      if (!res.ok) setError(apiFailure(res, await res.json().catch(() => null), t, { codes: g.codes, fallback: g.actionError }));
      else await load();
    } finally {
      setMarking(null);
    }
  }

  const options = [{ value: '', label: g.attendance.none }, ...EVENT_ATTENDANCE_STATES.map((s) => ({ value: s, label: g.attendance[s] }))];
  return (
    <div className="mt-4 border-t border-gray-200 pt-3 dark:border-gray-700" data-testid={`event-participant-list-${event.id}`}>
      {state === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="event-participants-error" />}
      {error && (
        <p role="alert" className="mb-2 text-sm text-red-600 dark:text-red-400" data-testid="event-attendance-error">
          {error}
        </p>
      )}
      {!attendanceOpen && <p className="mb-2 text-xs text-gray-500">{g.attendanceOpensLater}</p>}
      {rows && rows.length === 0 && <p className="text-sm text-gray-500">{g.noParticipants}</p>}
      {isAdmin && rows && rows.length > 0 && <div className="mb-2"><ExportCsvLink dataset="group-session" qs={`event=${event.id}`} /></div>}
      {attendanceOpen && unmarked > 1 && (
        <May permission="program.write"><Button size="sm" variant="outline" loading={marking === 'rest'} onClick={() => void markRest()} data-testid={`event-attended-rest-${event.id}`}>
          {interpolate(g.attendedRest, { n: unmarked })}
        </Button></May>
      )}
      {attendanceOpen && <May permission="program.write"><WalkIn eventId={event.id} onAdded={load} /></May>}
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {rows?.map((p) => (
          <li key={p.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-sm text-gray-800 dark:text-gray-200">
              {isAdmin && (p.user.role === 'MENTEE' || p.user.role === 'MENTOR') ? (
                <PersonHoverCard personId={p.userId} role={p.user.role}>
                  <Link href={personHref('ADMIN', { id: p.userId, role: p.user.role })!} className="text-blue-600 hover:underline">{p.user.fullName}</Link>
                </PersonHoverCard>
              ) : p.user.fullName} <span className="text-gray-500">· {g.state[p.state as keyof typeof g.state] ?? p.state}</span>
            </span>
            {attendanceOpen && p.state !== 'WAITLISTED' && (
              <select
                aria-label={g.attendanceLabel.replace('{name}', p.user.fullName)}
                className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-800"
                value={p.attendance ?? ''}
                disabled={marking === p.userId || marking === 'rest'}
                onChange={(ev) => void mark(p.userId, ev.target.value)}
                data-testid={`event-attendance-${p.userId}`}
              >
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Somebody who came without signing up. The people are only read once the host asks for them. */
function WalkIn({ eventId, onAdded }: { eventId: string; onAdded: () => Promise<void> }) {
  const t = useT();
  const g = t.groupEvents;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const people = useOptions<{ id: string; fullName: string }>(open ? `/api/events/${eventId}/walk-ins` : null, 'people');

  async function add(userId: string) {
    if (!userId) return;
    setSaving(true);
    try {
      const res = await sendRequest(`/api/events/${eventId}/walk-ins`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId }) });
      if (!res.ok) return toast(apiFailure(res, await res.json().catch(() => null), t, { codes: g.codes, fallback: g.actionError }), 'error');
      setOpen(false);
      await onAdded();
    } finally {
      setSaving(false);
    }
  }

  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid={`event-walk-in-${eventId}`}>{g.walkIn}</Button>;
  return (
    <div className="my-2 flex max-w-sm items-end gap-2">
      <div className="min-w-0 flex-1">
        <SearchSelect testId="event-walk-in" label={g.walkInWho} value="" onChange={(id) => void add(id)} disabled={saving} placeholder={t.common.searchPerson} options={people.items.map((p) => ({ value: p.id, label: p.fullName }))} />
        <OptionsError of={[people]} />
      </div>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t.common.cancel}</Button>
    </div>
  );
}

/** Create (`from`: as a copy, without its date), or — with `event` — change a session that has not started. Audience and programme are fixed once it exists; an admin also names the host. */
function EventForm({ event, from, isAdmin, onClose, onSaved }: { event?: EventItem; from?: EventItem; isAdmin: boolean; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const g = t.groupEvents;
  const f = g.form;
  const base = event ?? from;
  const [title, setTitle] = useState(base?.title ?? '');
  const [description, setDescription] = useState(base?.description ?? '');
  const [storedStart] = useState(() => (event ? wallClockAt(event.startsAt, event.timeZone) : ''));
  const [startsAt, setStartsAt] = useState(storedStart);
  const [timeZone, setTimeZone] = useState(() => base?.timeZone ?? viewerTimeZone());
  const [duration, setDuration] = useState(String(base?.durationMinutes ?? 60));
  const [capacity, setCapacity] = useState(base?.capacity != null ? String(base.capacity) : '');
  const [audience, setAudience] = useState<string>(from?.audience ?? 'MENTEES');
  const [programId, setProgramId] = useState(from?.program?.id ?? '');
  const programs = useOptions<{ id: string; name: string; archivedAt?: string | null }>(isAdmin && !event ? '/api/cohorts' : null, 'cohorts');
  const staff = useStaffOptions(isAdmin);
  const [hostId, setHostId] = useState(base?.host.id ?? '');
  const [location, setLocation] = useState(base?.location ?? '');
  const [joinUrl, setJoinUrl] = useState(event?.joinUrl ?? '');
  const [publishNow, setPublishNow] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<MeetingLinkRefusal | null>(null);
  useUnsavedChanges({ title, description, startsAt, location, joinUrl });

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    setRefusal(null);
    const instant = parseWallClockInZone(startsAt, timeZone);
    if (!title.trim() || !instant) {
      setError(t.apiErrors.invalid);
      return;
    }
    // An untouched start is not sent: the server only takes one in the future.
    const moved = !event || startsAt !== storedStart || timeZone !== event.timeZone;
    if (moved && instant.getTime() <= Date.now()) {
      setError(g.codes.starts_in_past);
      return;
    }
    const fields = {
      title: title.trim(),
      description: description.trim() || null,
      ...(moved ? { startsAt: instant.toISOString(), timeZone } : {}),
      durationMinutes: Number(duration) || 60,
      capacity: capacity ? Number(capacity) : null,
      location: location.trim() || null,
      ...(hostId && hostId !== event?.host.id ? { hostId } : {}),
    };
    const link = joinUrl.trim() || null;
    setSaving(true);
    try {
      const res = await sendRequest(event ? `/api/events/${event.id}` : '/api/events', {
        method: event ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          event
            ? { ...fields, ...(link !== event.joinUrl ? { joinUrl: link } : {}) }
            : { ...fields, joinUrl: link, audience, programId: programId || null, publish: publishNow },
        ),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const link = readLinkRefusal(body);
        if (link) setRefusal(link);
        else setError(apiFailure(res, body, t, { codes: g.codes, fallback: g.actionError }));
        return;
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className={event ? 'mt-4 p-4' : 'mb-6 p-4'}>
      <form onSubmit={submit} className="space-y-3" data-testid={event ? 'event-edit-form' : 'event-create-form'}>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{event ? f.editHeading : f.heading}</h2>
        <Input label={f.title} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={191} required data-testid="event-title" />
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
          {f.description}
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} rows={3} className="mt-1" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={f.startsAt} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required data-testid="event-starts-at" />
          <Select label={f.timeZone} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} options={timeZoneOptions(timeZone)} />
          <Input label={f.duration} type="number" min={5} max={480} value={duration} onChange={(e) => setDuration(e.target.value)} />
          <Input label={f.capacity} type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(e.target.value)} hint={f.capacityHint} data-testid="event-capacity" />
          {!event && (
            <Select
              label={f.audience}
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              options={EVENT_AUDIENCES.map((a) => ({ value: a, label: g.audience[a] }))}
            />
          )}
          {isAdmin && !event && (
            <Select
              label={f.program}
              value={programId}
              onChange={(e) => setProgramId(e.target.value)}
              options={[{ value: '', label: f.wholeOrg }, ...notArchived(programs.items).map((p) => ({ value: p.id, label: p.name }))]}
            />
          )}
          {isAdmin && (
            <div>
              <SearchSelect
                testId="event-host"
                label={f.host}
                value={hostId}
                onChange={setHostId}
                options={[
                  ...(event ? (staff.items.some((p) => p.id === event.host.id) ? [] : [{ value: event.host.id, label: event.host.fullName }]) : [{ value: '', label: f.hostMe }]),
                  ...staff.items.map((p) => ({ value: p.id, label: p.fullName })),
                ]}
              />
              {event?.joinUrl && hostId !== event.host.id && joinUrl === event.joinUrl && <p className="mt-1 text-xs text-gray-500">{f.hostLink}</p>}
            </div>
          )}
          <Input label={f.location} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={191} data-testid="event-location" />
          <div>
            <Input label={f.joinUrl} type="url" value={joinUrl} onChange={(e) => setJoinUrl(e.target.value)} hint={f.joinUrlHint} data-testid="event-join-url" />
            <MeetLinkHint link={joinUrl} className="mt-1" />
          </div>
        </div>
        <OptionsError of={[programs, staff]} testId="event-programs-load-error" />
        <p className="text-xs text-gray-500">{g.videoNote}</p>
        {event ? (
          event.publishedAt && <p className="text-xs text-gray-500">{f.editTells}</p>
        ) : (
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
            {f.publishNow}
          </label>
        )}
        {refusal && <LinkRefusalNotice refusal={refusal} />}
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400" data-testid="event-form-error">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" loading={saving} data-testid={event ? 'event-edit-submit' : 'event-create-submit'}>
            {f.save}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            {f.close}
          </Button>
        </div>
      </form>
    </Card>
  );
}
