// What the admin's overview of mentors' hours says about one mentor (#2005).
// Pure: the route reads the rows, this turns them into the two facts shown.
import { dateInZone } from '@/lib/availabilitySlots';
import { resolveTimeZone } from '@/lib/timezone';

export interface MentorHours {
  /** Offered every week, in minutes. */
  weeklyMinutes: number;
  /** A date of its own is offered, today or later. */
  dated: boolean;
  /** Away today: the last day of it (YYYY-MM-DD). */
  awayUntil: string | null;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const day = (at: Date) => at.toISOString().slice(0, 10);

export function mentorHours(
  rows: {
    timezone: string | null;
    availabilitySlots: { startTime: string; endTime: string; date: Date | null }[];
    availabilityExceptions: { startDate: Date; endDate: Date }[];
  },
  now = new Date(),
): MentorHours {
  const today = dateInZone(now, resolveTimeZone(rows.timezone));
  const away = rows.availabilityExceptions
    .filter((e) => day(e.startDate) <= today && day(e.endDate) >= today)
    .map((e) => day(e.endDate))
    .sort();
  return {
    weeklyMinutes: rows.availabilitySlots.filter((s) => !s.date).reduce((sum, s) => sum + minutes(s.endTime) - minutes(s.startTime), 0),
    dated: rows.availabilitySlots.some((s) => !!s.date && day(s.date) >= today),
    awayUntil: away.at(-1) ?? null,
  };
}

/** Offers nothing a mentee could book. */
export const withoutHours = (h: MentorHours) => h.weeklyMinutes === 0 && !h.dated;
