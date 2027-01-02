// "1 hr 23 min" / "5 Min." / "0 dk." — compact time on site, in the reader's units.
export function formatDuration(totalSec: number, locale: string): string {
  const total = Math.round(totalSec / 60);
  const part = (n: number, unit: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(n);
  const h = Math.floor(total / 60);
  return h > 0 ? `${part(h, 'hour')} ${part(total % 60, 'minute')}` : part(total, 'minute');
}
