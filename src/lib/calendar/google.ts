import { randomBytes } from 'crypto';
import { isGoogleCalendarEnabled } from '@/lib/googleCalendar';
import { accessTokenFor, calendarFetch, noteError } from '@/lib/googleCalendarClient';
import { meetingEnd } from '@/lib/meetingDuration';
import { weeklyRrule } from '@/lib/seriesRrule';
import type { CalendarAuth, CalendarSyncProvider, CalendarWriteResult, SeriesEvent } from '@/lib/calendar/provider';
import type { PushableMeeting } from '@/lib/calendar/pushable';

// Google's half of the meeting sync (#709, behind the interface since #1989).
// The only Google-shaped part of a push is the event body below; the loop that
// decides create-vs-patch and cleans up dead pointers lives in the sync module.

function eventBody(meeting: PushableMeeting, product: string) {
  const start = meeting.scheduledAt!;
  const end = meetingEnd(start, meeting);
  return {
    summary: meeting.title,
    description: meeting.meetLink ? `Join: ${meeting.meetLink}` : undefined,
    location: meeting.meetLink ?? undefined,
    start: { dateTime: start.toISOString(), ...(meeting.timeZone ? { timeZone: meeting.timeZone } : {}) },
    end: { dateTime: end.toISOString(), ...(meeting.timeZone ? { timeZone: meeting.timeZone } : {}) },
    source: { title: product, url: meeting.meetLink ?? undefined },
  };
}

// Google requires a zone on a recurring event: BYDAY and the wall clock are read
// in it, which is what keeps 09:00 at 09:00 across a DST change.
function seriesBody(series: SeriesEvent, product: string) {
  const { timeZone, link } = series;
  return {
    summary: series.title,
    description: link ? `Join: ${link}` : undefined,
    location: link ?? undefined,
    start: { dateTime: series.first.toISOString(), timeZone },
    end: { dateTime: meetingEnd(series.first, series).toISOString(), timeZone },
    recurrence: [weeklyRrule(series.days, series)],
    source: { title: product, url: link ?? undefined },
  };
}

async function write(auth: CalendarAuth, body: object, existingEventId: string | null): Promise<CalendarWriteResult> {
  const res = await calendarFetch(auth.token, eventPath(auth.calendarId, existingEventId), {
    method: existingEventId ? 'PATCH' : 'POST',
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res) return { ok: false, status: 0 };
  return { ok: res.ok, status: res.status, eventId: typeof res.body.id === 'string' ? res.body.id : undefined };
}

/** The join URL Google returned: `hangoutLink`, else the video entry point. */
export function meetJoinUrl(body: Record<string, unknown>): string | null {
  if (typeof body.hangoutLink === 'string' && body.hangoutLink.startsWith('https://')) return body.hangoutLink;
  const data = body.conferenceData as { entryPoints?: { entryPointType?: string; uri?: string }[] } | undefined;
  const video = data?.entryPoints?.find((e) => e.entryPointType === 'video' && typeof e.uri === 'string' && e.uri.startsWith('https://'));
  return video?.uri ?? null;
}

const eventPath = (calendarId: string, eventId?: string | null) =>
  `/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}`;

export const googleSyncProvider: CalendarSyncProvider = {
  kind: 'GOOGLE',
  isEnabled: isGoogleCalendarEnabled,
  accessTokenFor,
  noteError,
  writeEvent: (auth, meeting, product, existingEventId) => write(auth, eventBody(meeting, product), existingEventId),
  writeSeries: (auth, series, product, existingEventId) => write(auth, seriesBody(series, product), existingEventId),
  async createConference(auth, slot) {
    // A Meet room comes with the event only on conferenceDataVersion=1 and a
    // createRequest whose requestId is unique per attempt (#2009).
    const body = {
      summary: slot.title,
      start: { dateTime: slot.start.toISOString(), ...(slot.timeZone ? { timeZone: slot.timeZone } : {}) },
      end: { dateTime: slot.end.toISOString(), ...(slot.timeZone ? { timeZone: slot.timeZone } : {}) },
      conferenceData: { createRequest: { requestId: randomBytes(12).toString('hex'), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    };
    const res = await calendarFetch(auth.token, `${eventPath(auth.calendarId)}?conferenceDataVersion=1`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res) return { ok: false, status: 0 };
    return {
      ok: res.ok,
      status: res.status,
      eventId: typeof res.body.id === 'string' ? res.body.id : undefined,
      joinUrl: meetJoinUrl(res.body) ?? undefined,
    };
  },
  async deleteEvent(auth, calendarId, eventId) {
    await calendarFetch(auth.token, eventPath(calendarId, eventId), { method: 'DELETE' }).catch(() => null);
  },
};
