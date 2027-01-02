// "1 hr 23 min" / "5 Min." / "0 dk." — compact time on site, in the reader's units.
export function formatDuration(totalSec: number, locale: string): string {
  const total = Math.round(totalSec / 60);
  const part = (n: number, unit: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(n);
  const h = Math.floor(total / 60);
  return h > 0 ? `${part(h, 'hour')} ${part(total % 60, 'minute')}` : part(total, 'minute');
}

/** The units a waiting time is set in, smallest first. */
export const DELAY_UNITS = { minute: 1, hour: 60, day: 1440 } as const;
export type DelayUnit = keyof typeof DELAY_UNITS;

/** 2880 → 2 days, 90 → 90 minutes: the largest unit that leaves no rest. */
export function splitDelay(minutes: number): { count: number; unit: DelayUnit } {
  const unit: DelayUnit = minutes > 0 && minutes % 1440 === 0 ? 'day' : minutes > 0 && minutes % 60 === 0 ? 'hour' : 'minute';
  return { count: minutes / DELAY_UNITS[unit], unit };
}

/** "2 days", "90 Minuten", "1 saat" — a stored number of minutes in words. */
export function delayText(minutes: number, locale: string): string {
  const { count, unit } = splitDelay(minutes);
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(count);
}
