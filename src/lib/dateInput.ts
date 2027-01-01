// A date a form sent: what a route accepts before `new Date()` and the database
// see it. PURE. A mistyped year ("20266", or "26" read as the year 26) otherwise
// reaches the column and comes back as a server error, or is stored as typed.

import { z } from 'zod';

/** The years a date field takes. The browser's `min`/`max` are the same two (DateFieldGuard). */
export const FIRST_YEAR = 1900;
export const LAST_YEAR = 9999;

/** A day (`YYYY-MM-DD`) or an instant that exists and lies in a year the field takes. */
export function isPlausibleDate(value: string): boolean {
  const date = new Date(value);
  const year = date.getUTCFullYear();
  if (!(year >= FIRST_YEAR && year <= LAST_YEAR)) return false;
  // 31 February does not fail, it rolls over into March.
  const day = /^(\d{4}-\d{2}-\d{2})$/.exec(value);
  return !day || date.toISOString().startsWith(day[1]);
}

/** A date field of a request body; the empty string (a cleared field) passes. */
export const dateText = z.string().max(40).refine((v) => v === '' || isPlausibleDate(v), 'invalid date');

/** A calendar day `YYYY-MM-DD` of a request body. */
export const dayText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isPlausibleDate, 'invalid date');
