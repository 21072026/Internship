import { meetingEnd } from '@/lib/meetingDuration';

export type MeetingClosed = 'cancelled' | 'ended';

/**
 * Why a meeting no longer takes an answer or a new guest, or null while it does
 * (#4280). A running meeting is still open: "I'm on my way" is an answer. One
 * without a time is open until it is ended or called off.
 */
export function meetingClosed(
  m: { status: string; endedAt: Date | null; scheduledAt: Date | null; durationMinutes?: number | null },
  now = Date.now(),
): MeetingClosed | null {
  if (m.status === 'CANCELLED') return 'cancelled';
  if (m.endedAt || (m.scheduledAt && meetingEnd(m.scheduledAt, m).getTime() <= now)) return 'ended';
  return null;
}

/** A meeting as a list reads it: dates as the API sends them, or as stored. */
type Listed = { status?: string; endedAt?: string | Date | null; scheduledAt: string | Date | null; durationMinutes?: number | null };

const at = (v: string | Date | null | undefined) => (v ? new Date(v) : null);

/** meetingClosed() for a row that came over the wire (#4284). */
export function listedMeetingClosed(m: Listed, now = Date.now()): MeetingClosed | null {
  return meetingClosed({ status: m.status ?? 'SCHEDULED', endedAt: at(m.endedAt), scheduledAt: at(m.scheduledAt), durationMinutes: m.durationMinutes }, now);
}

/**
 * A meeting list in the order it is worked: what is still to come, soonest first
 * (rooms without a time after it), and apart from it what is over or called off,
 * newest first (#4284).
 */
export function splitMeetings<M extends Listed>(meetings: M[], now = Date.now()): { open: M[]; past: M[] } {
  const time = (m: M) => at(m.scheduledAt)?.getTime();
  const open = meetings.filter((m) => !listedMeetingClosed(m, now)).sort((a, b) => (time(a) ?? Infinity) - (time(b) ?? Infinity) || 0);
  const past = meetings.filter((m) => listedMeetingClosed(m, now)).sort((a, b) => (time(b) ?? 0) - (time(a) ?? 0));
  return { open, past };
}
