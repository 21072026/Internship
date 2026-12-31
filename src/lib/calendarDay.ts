// A calendar day typed as `YYYY-MM-DD` → its UTC midnight, or null. PURE.
//
// `new Date('2026-02-31T00:00:00Z')` does not fail: it rolls over to 3 March, so a
// regex alone lets an impossible day through and silently moves a payment (and
// its commission window and due date). The parts are checked to come back
// unchanged.

export function parseCalendarDay(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : null;
}

/**
 * Midnight UTC of `now`'s day. A typed deadline is stored as the midnight its day
 * STARTS with, so it has passed only once it lies before this: comparing it with
 * `now` itself ends a deadline on the morning of its last day.
 */
export function startOfUtcDay(now: Date | number): Date {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** How late a sweep may still tell people: a date that passed longer ago is closed without a message. */
export const LATE_NOTICE_DAYS = 7;

/** The oldest date a sweep running at `now` still writes to anyone about. */
export function lateNoticeSince(now: Date): Date {
  return new Date(startOfUtcDay(now).getTime() - LATE_NOTICE_DAYS * 86_400_000);
}
