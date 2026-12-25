// An interaction is something that happened (#4193). The newest one is the "last
// contact", so a log dated next year by a typo would keep the record's reminders
// silent until then. Dependency-free: the routes, the last-contact read and the
// unit test share the rule.

/**
 * A day of slack: later today is fine (a rep fills in the afternoon at noon), and
 * where the person sits the calendar day may already be ahead of the server's.
 */
const SLACK_MS = 24 * 60 * 60_000;

/** The latest date a log can carry; a stored row beyond it is a typo, not a contact. */
export function latestLogDate(now = Date.now()): Date {
  return new Date(now + SLACK_MS);
}

/** True when the `date` of a log (a calendar day or an instant) lies in the future. */
export function isFutureLog(input: string, now = Date.now()): boolean {
  return new Date(input).getTime() > latestLogDate(now).getTime();
}
