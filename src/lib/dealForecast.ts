// The weighted sales forecast (#4162): what the open records are expected to
// bring in, month by month. Pure and client-safe — the route validates with it,
// the team page sums with it.
//
// Two rules:
//   1. NOTHING IS GUESSED. A record without a close date is counted as
//      `undated`, one whose date has passed as `overdue`, one without a
//      probability as `unweighted`. None of them is moved into a month or given
//      a default chance, so a thin forecast looks thin.
//   2. MONEY STAYS INTEGER, PER CURRENCY. Weighting is `value × percent`, summed
//      first and divided once at the end; currencies are never added up.
//
// The value is the record's ESTIMATED MONTHLY value (src/lib/dealValue.ts), so
// a month's figure is the new monthly value expected from it, not an invoice.

export type DealForecastError = 'invalid_close_date' | 'invalid_probability';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' of a real calendar day in a plausible year → UTC midnight. */
export function parseCloseDay(value: unknown): Date | null {
  const m = typeof value === 'string' ? DAY.exec(value) : null;
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 2000 || year > 2100 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

/** The calendar day of a stored close date, as a date input holds it. */
export function closeDayText(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** Is the expected close day behind us? The forecast's own `overdue`, by UTC day. */
export function isCloseDatePassed(value: Date | null | undefined, now: Date): boolean {
  const day = closeDayText(value);
  return day !== null && day < now.toISOString().slice(0, 10);
}

/** A chance of winning in whole percent. */
export function isProbability(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}

export interface ForecastInput {
  valueMinor: number;
  currency: string;
  expectedCloseOn: Date | null;
  probability: number | null;
}

export interface ForecastTally {
  deals: number;
  totalMinor: number;
  /** Σ value × probability, over the deals that have one. */
  weightedMinor: number;
  /** Deals without a probability: in `totalMinor`, not in `weightedMinor`. */
  unweighted: number;
}

export interface CurrencyForecast {
  currency: string;
  /** From the current month on, oldest first; months without a deal are left out. */
  months: Array<ForecastTally & { month: string }>;
  /** The close date is before today and the record is still open. */
  overdue: ForecastTally | null;
  undated: ForecastTally | null;
}

/** Open records → one forecast per currency. `now` decides what is overdue, by UTC day. */
export function forecastByMonth(rows: readonly ForecastInput[], now: Date): CurrencyForecast[] {
  const today = now.toISOString().slice(0, 10);
  // percent-weighted sums are kept ×100 until the end, so nothing is rounded twice
  const byCurrency = new Map<string, Map<string, ForecastTally>>();
  for (const row of rows) {
    const day = closeDayText(row.expectedCloseOn);
    const bucket = day === null ? 'undated' : day < today ? 'overdue' : day.slice(0, 7);
    const buckets = byCurrency.get(row.currency) ?? new Map<string, ForecastTally>();
    byCurrency.set(row.currency, buckets);
    const tally = buckets.get(bucket) ?? { deals: 0, totalMinor: 0, weightedMinor: 0, unweighted: 0 };
    buckets.set(bucket, tally);
    tally.deals++;
    tally.totalMinor += row.valueMinor;
    if (row.probability === null) tally.unweighted++;
    else tally.weightedMinor += row.valueMinor * row.probability;
  }
  const settle = (tally: ForecastTally | undefined): ForecastTally | null =>
    tally ? { ...tally, weightedMinor: Math.round(tally.weightedMinor / 100) } : null;
  return [...byCurrency]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, buckets]) => ({
      currency,
      months: [...buckets.keys()]
        .filter((key) => key !== 'undated' && key !== 'overdue')
        .sort()
        .map((month) => ({ month, ...settle(buckets.get(month))! })),
      overdue: settle(buckets.get('overdue')),
      undated: settle(buckets.get('undated')),
    }));
}
