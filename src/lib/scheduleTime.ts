// When something may be planned to go out (an announcement, a newsletter issue).
// One rule for creating and for moving: a time that has passed used to mean
// "now", so a wrong month in the picker sent to everybody at once.

/** What the minute-precise picker and a slow click may be behind by. */
const PAST_TOLERANCE_MS = 5 * 60_000;
/** A forgotten schedule a year out is a surprise, not a plan. */
const MAX_LEAD_MS = 366 * 24 * 60 * 60 * 1000;

export type ScheduleRefusal = 'schedule_time_required' | 'schedule_in_past' | 'schedule_too_far';

export function scheduleRefusal(at: Date, now: number = Date.now()): ScheduleRefusal | null {
  const lead = at.getTime() - now;
  if (Number.isNaN(lead)) return 'schedule_time_required';
  if (lead < -PAST_TOLERANCE_MS) return 'schedule_in_past';
  return lead > MAX_LEAD_MS ? 'schedule_too_far' : null;
}
