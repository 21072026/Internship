// The periods a date range can be set to in one step (docs/lists.md, "Periods").
// Days are UTC calendar days, `YYYY-MM-DD`, both ends included, as the routes read them.

export const PERIOD_PRESETS = [
  'last7', 'last30', 'last90', 'last365', 'thisMonth', 'lastMonth', 'thisQuarter', 'lastQuarter', 'thisYear', 'lastYear',
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];
export interface Period { from: string; to: string }

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** The days of a preset; a running month, quarter or year ends today. */
export function periodOf(preset: PeriodPreset, now: Date = new Date()): Period {
  const [y, m, d] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
  const today = iso(y, m, d);
  const quarter = m - (m % 3);
  switch (preset) {
    case 'last7': return { from: iso(y, m, d - 6), to: today };
    case 'last30': return { from: iso(y, m, d - 29), to: today };
    case 'last90': return { from: iso(y, m, d - 89), to: today };
    case 'last365': return { from: iso(y, m, d - 364), to: today };
    case 'thisMonth': return { from: iso(y, m, 1), to: today };
    case 'lastMonth': return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
    case 'thisQuarter': return { from: iso(y, quarter, 1), to: today };
    case 'lastQuarter': return { from: iso(y, quarter - 3, 1), to: iso(y, quarter, 0) };
    case 'thisYear': return { from: iso(y, 0, 1), to: today };
    case 'lastYear': return { from: iso(y - 1, 0, 1), to: iso(y, 0, 0) };
  }
}

/** The preset these two days are, `''` for none set, `custom` for any other range. */
export function presetOf(from: string, to: string, now: Date = new Date()): PeriodPreset | 'custom' | '' {
  if (!from && !to) return '';
  return PERIOD_PRESETS.find((p) => {
    const period = periodOf(p, now);
    return period.from === from && period.to === to;
  }) ?? 'custom';
}
