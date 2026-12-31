// The lead calculator (/lead-calculator): how many leads a revenue target needs.
// Pure and browser-safe; the page passes the copy in.

export const LEAD_FIELDS = ['target', 'value', 'meeting', 'offer', 'won'] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];
export type LeadFigures = Record<LeadField, number | null>;

/** Example figures, labelled as such on the page: not a benchmark. */
export const LEAD_EXAMPLE: Record<LeadField, number> = { target: 20000, value: 2000, meeting: 25, offer: 50, won: 30 };

export const WORKING_DAYS_PER_MONTH = 21;
/** What each "what if" line raises one rate by, in percentage points. */
export const LEVER_POINTS = 5;

const RATES = ['meeting', 'offer', 'won'] as const;
export type LeadRate = (typeof RATES)[number];

export interface LeadPlan {
  customers: number;
  offers: number;
  meetings: number;
  leads: number;
  leadsPerDay: number;
  /** Leads needed when this one rate is LEVER_POINTS higher, the fewest first. */
  levers: { rate: LeadRate; to: number; leads: number }[];
}

/** Whole people and whole offers: rounded up, once per step, without 0.1 + 0.2 turning 10 into 11. */
const up = (n: number) => Math.ceil(n - 1e-9);

function funnel(customers: number, rates: Record<LeadRate, number>) {
  const offers = up(customers / (rates.won / 100));
  const meetings = up(offers / (rates.offer / 100));
  return { offers, meetings, leads: up(meetings / (rates.meeting / 100)) };
}

/** The plan, or null while a figure is missing, zero, or a rate above 100 %. */
export function leadPlan(figures: LeadFigures): LeadPlan | null {
  const { target, value, meeting, offer, won } = figures;
  if (!target || !value || !meeting || !offer || !won) return null;
  const rates = { meeting, offer, won };
  if (RATES.some((r) => rates[r] > 100)) return null;
  const customers = up(target / value);
  const plan = funnel(customers, rates);
  if (!Number.isSafeInteger(plan.leads)) return null;
  const levers = RATES.filter((rate) => rates[rate] < 100)
    .map((rate) => {
      const to = Math.min(100, rates[rate] + LEVER_POINTS);
      return { rate, to, leads: funnel(customers, { ...rates, [rate]: to }).leads };
    })
    .sort((a, b) => a.leads - b.leads);
  return { customers, ...plan, leadsPerDay: plan.leads / WORKING_DAYS_PER_MONTH, levers };
}

/** The figures of a shared link (`?target=20000&won=30`), as plain text for the fields; the example where one is absent. */
export function leadFieldsFrom(params: Record<string, string | string[] | undefined>): Record<LeadField, string> {
  const shared = LEAD_FIELDS.some((f) => typeof params[f] === 'string');
  return Object.fromEntries(
    LEAD_FIELDS.map((f) => {
      const raw = params[f];
      if (typeof raw === 'string' && /^\d{1,12}([.,]\d{1,2})?$/.test(raw)) return [f, raw];
      return [f, shared ? '' : String(LEAD_EXAMPLE[f])];
    }),
  ) as Record<LeadField, string>;
}
