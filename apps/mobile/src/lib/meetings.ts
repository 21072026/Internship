// Upcoming meetings on the native home (#2775): GET /api/meetings and the web
// card's own rules (src/components/UpcomingMeetings.tsx). Dependency-free.

export type Rsvp = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface Meeting {
  id: string;
  title: string;
  scheduledAt: string | null;
  meetLink: string | null;
  rsvp: Rsvp;
  /** Only on a mentee's own rows: the credential their invite e-mail holds. */
  rsvpToken?: string;
  status: 'SCHEDULED' | 'CANCELLED';
  relation: { mentee: { id: string; fullName: string } } | null;
}

const HOUR_MS = 3_600_000;

/** The next meetings, soonest first. One that began within the hour still counts; a cancelled one never does. */
export function upcoming(meetings: readonly Meeting[], now: number, limit = 3): Meeting[] {
  return meetings
    .filter((m) => m.status !== 'CANCELLED' && m.scheduledAt !== null && Date.parse(m.scheduledAt) >= now - HOUR_MS)
    .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!))
    .slice(0, limit);
}

/** Whether an instant falls on the reader's own today. */
export function isToday(iso: string, now: Date): boolean {
  return new Date(iso).toDateString() === now.toDateString();
}
