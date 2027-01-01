import { resolveTimeZone, zoneLabel } from './timezone';

// Locale-aware relative time ("just now", "5 hours ago", "8 days ago"). Uses
// Intl.RelativeTimeFormat so it localizes for free. Past dates read as "… ago",
// future ones as "in …".
//
// No week rung: "8 days ago" says what "last week" only hints at, and days run
// on to the month rung the way most activity feeds read.
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536000],
  ['month', 2592000],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

export interface RelativeTimeOptions {
  /** `'short'` is the compact form: "5 dk. önce", "5 min. ago", "vor 5 Min.". */
  style?: Intl.RelativeTimeFormatStyle;
  /** The instant to measure from; the current time when absent. */
  now?: Date | number;
}

export function relativeTime(date: Date | string, locale: string, options: RelativeTimeOptions = {}): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const now = options.now === undefined ? Date.now() : +options.now;
  const sec = Math.round((now - d.getTime()) / 1000);
  // An unparseable date would reach Intl as NaN, which throws a RangeError
  // and takes the whole render down with it.
  if (!Number.isFinite(sec)) return '';
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: options.style ?? 'long' });
  const abs = Math.abs(sec);
  for (const [unit, s] of UNITS) {
    if (abs >= s) return rtf.format(-Math.round(sec / s), unit);
  }
  return rtf.format(-sec, 'second'); // < 1 minute → "just now"
}

/**
 * True when a stored value is a calendar day rather than an instant: exactly UTC
 * midnight, which is what a date-only field (`<input type="date">` sent as
 * "2026-11-15") becomes. An instant logged by the app at that very millisecond
 * is read as a day too — harmless at a day's resolution.
 */
export function isDayOnly(date: Date | string): boolean {
  const d = typeof date === 'string' ? new Date(date) : date;
  return Number.isFinite(d.getTime()) && d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

/**
 * A distance in CALENDAR DAYS: "today", "yesterday", "3 days ago", then months
 * and years — for a list whose entries are partly days ("logged for the 15th")
 * and partly instants ("called at 14:02"), where "15 hours ago" would invent a
 * time of day the person never gave (#3803). A day-only value counts as its own
 * UTC date; an instant as the date it fell on in `timeZone` (the viewer's zone
 * when absent). Never "in …" for a past list: a day after `now` reads as today.
 */
export function relativeDay(
  date: Date | string,
  locale: string,
  options: RelativeTimeOptions & { timeZone?: string } = {},
): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (!Number.isFinite(d.getTime())) return '';
  const now = new Date(options.now === undefined ? Date.now() : +options.now);
  const ymd = (x: Date, tz?: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
  const then = dayNumber(isDayOnly(d) ? d.toISOString().slice(0, 10) : ymd(d, options.timeZone));
  const days = Math.max(0, dayNumber(ymd(now, options.timeZone)) - then);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: options.style ?? 'long' });
  if (days < 30) return rtf.format(-days, 'day');
  if (days < 365) return rtf.format(-Math.round(days / 30), 'month');
  return rtf.format(-Math.round(days / 365), 'year');
}

// Locale-aware absolute date/date-time formatting, so displayed dates follow
// the app's selected language (TR/DE) instead of the browser's default.
// `options` overrides the defaults below (e.g. a caller needing a long
// weekday/month form) while still resolving against the app's locale.
//
// House rule for the whole family (formatDate / formatDateTime / formatTime /
// formatDateTimeWithZone): every time of day is written on a 24-hour clock,
// `hourCycle: 'h23'`, in every locale. TR and DE get that from the locale
// anyway; `en` does not, so without it the same admin would read "16:30" in the
// meeting list and "04:30 PM" in the e-mail log one screen later. The pickers,
// the meeting list and lib/timezone.ts § readingsByZone all write "16:30", and
// a lone "04:30 PM" is exactly the ambiguity this family exists to remove.
// A caller that genuinely wants the locale's own clock passes
// `{ hourCycle: undefined }`.
export function formatDate(date: Date | string, locale: string, options?: Intl.DateTimeFormatOptions): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', ...options }).format(d);
}

/** A calendar day the server names as "2026-08-01": the same day in every zone. */
export function formatDay(day: string, locale: string): string {
  return formatDate(`${day.slice(0, 10)}T00:00:00Z`, locale, { timeZone: 'UTC' });
}

/** A calendar month the server names as "2026-08": "Aug 2026", or "Aug 26" under a chart. */
export function formatMonth(month: string, locale: string, year: 'numeric' | '2-digit' = 'numeric'): string {
  const d = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: 'short', year, timeZone: 'UTC' }).format(d);
}

export function formatDateTime(date: Date | string, locale: string, options?: Intl.DateTimeFormatOptions): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...options,
  }).format(d);
}

// Time of day only ("14:32"), still on the app's locale rather than the
// browser's, and on the family's 24-hour clock (see the house rule above).
export function formatTime(date: Date | string, locale: string, options?: Intl.DateTimeFormatOptions): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...options }).format(d);
}

// Date + time that also NAMES its zone: "25.08.2026 16:30 (GMT+3)".
//
// A bare date-time is only unambiguous when everyone reading it shares a clock,
// and this audience does not — the mentors are in Turkey, several companies and
// mentees are in Germany. Emails already carry the zone for that reason (#1030,
// lib/timezone.ts); a proposed interview slot on screen is the same promise and
// needs the same label (#1422), otherwise an admin in Berlin books 16:30 against
// a company that meant 16:30 in Istanbul.
//
// `timeZone` is the zone to READ the instant in — pass the viewer's, resolved
// through `viewerTimeZone()` in a browser component. An absent zone resolves to
// the deployment default rather than to "whatever the runtime is set to", so the
// label is never a lie.
export function formatDateTimeWithZone(
  date: Date | string,
  locale: string,
  timeZone?: string | null,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const zone = resolveTimeZone(timeZone);
  const formatted = new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    ...options,
    timeZone: zone,
  }).format(d);
  const label = zoneLabel(d, zone);
  return label ? `${formatted} (${label})` : formatted;
}

// How long ago a date is, as a positive duration ("15 days", "3 months"), for
// membership/tenure labels like "member for 3 months". Unlike relativeTime this
// returns just the magnitude — the caller supplies the surrounding phrase.
// Returns { count, unit } where unit ∈ 'day' | 'month' | 'year' so callers can
// localize the noun (day/month/year) themselves; anything under a day is a
// single day so a brand-new member never reads as "0 days".
export function durationSince(date: Date | string): { count: number; unit: 'day' | 'month' | 'year' } {
  const d = typeof date === 'string' ? new Date(date) : date;
  const days = Math.max(1, Math.floor((Date.now() - d.getTime()) / 86400000));
  if (days >= 365) return { count: Math.floor(days / 365), unit: 'year' };
  if (days >= 30) return { count: Math.floor(days / 30), unit: 'month' };
  return { count: days, unit: 'day' };
}
