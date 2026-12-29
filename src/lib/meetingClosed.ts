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
