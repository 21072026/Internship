// The everyday schedules of a roster feed, as choices instead of a cron
// expression. The expression stays what is stored and what the server judges
// (`rosterFeed.ts`): this module only reads one into a choice and back. An
// expression that is none of the choices is `custom` and is never rewritten.

export type FeedCadence = 'manual' | 'hourly' | 'daily' | 'weekly' | 'custom';
export const FEED_CADENCES: readonly FeedCadence[] = ['manual', 'hourly', 'daily', 'weekly', 'custom'];

export interface FeedSchedule {
  cadence: FeedCadence;
  /** `HH:MM`, UTC. */
  time: string;
  /** Cron's day of the week, 0 = Sunday. */
  weekday: number;
}

const DEFAULT: Omit<FeedSchedule, 'cadence'> = { time: '03:00', weekday: 1 };
const two = (n: string | number) => String(n).padStart(2, '0');

export function readFeedSchedule(cron: string | null | undefined): FeedSchedule {
  const text = (cron ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return { ...DEFAULT, cadence: 'manual' };
  const m = /^(\d{1,2}) (\d{1,2}|\*) \* \* ([0-7]|\*)$/.exec(text);
  if (!m || Number(m[1]) > 59 || (m[2] !== '*' && Number(m[2]) > 23)) return { ...DEFAULT, cadence: 'custom' };
  if (m[2] === '*') return { ...DEFAULT, cadence: m[3] === '*' && Number(m[1]) === 0 ? 'hourly' : 'custom' };
  const time = `${two(Number(m[2]))}:${two(Number(m[1]))}`;
  return m[3] === '*' ? { ...DEFAULT, cadence: 'daily', time } : { cadence: 'weekly', time, weekday: Number(m[3]) % 7 };
}

/** The expression of a choice; null for `custom`, whose text the reader writes. */
export function writeFeedSchedule({ cadence, time, weekday }: FeedSchedule): string | null {
  const [h, m] = (/^\d{2}:\d{2}/.test(time) ? time : DEFAULT.time).split(':').map(Number);
  switch (cadence) {
    case 'manual': return '';
    case 'hourly': return '0 * * * *';
    case 'daily': return `${m} ${h} * * *`;
    case 'weekly': return `${m} ${h} * * ${weekday}`;
    case 'custom': return null;
  }
}

/** Sunday-based weekday names in the reader's language. */
export function weekdayName(weekday: number, locale: string): string {
  // 2026-02-01 is a Sunday.
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 1, 1 + weekday)));
}
