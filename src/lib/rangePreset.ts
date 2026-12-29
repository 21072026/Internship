/** The date-range choices on the analytics pages. */
export type RangePreset = '30' | '90' | '6m' | '12m' | 'all';

/**
 * A preset as a from/to query string. "All time" has to be asked for: with no
 * bounds the analytics API answers its default, the last six months (#4274).
 * The reads that do not know `from=all` treat it as "no lower bound given".
 */
export function rangeQuery(preset: RangePreset): string {
  if (preset === 'all') return '?from=all';
  const to = new Date();
  const from = new Date(to);
  if (preset === '30') from.setDate(from.getDate() - 30);
  else if (preset === '90') from.setDate(from.getDate() - 90);
  else if (preset === '6m') from.setMonth(from.getMonth() - 6);
  else if (preset === '12m') from.setMonth(from.getMonth() - 12);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return `?from=${iso(from)}&to=${iso(to)}`;
}
