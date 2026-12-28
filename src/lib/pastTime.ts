/** Minutes of slack: a form opened at 14:58 and sent at 15:01 still means 15:00. */
const PAST_GRACE_MS = 5 * 60_000;

/** True when a chosen time is over (#4186, #4188). Empty or unreadable input is not "past". */
export function isPastTime(at: Date | string | null | undefined, now = Date.now()): boolean {
  if (!at) return false;
  return new Date(at).getTime() < now - PAST_GRACE_MS;
}
