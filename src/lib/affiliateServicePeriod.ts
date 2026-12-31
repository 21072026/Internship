// The billing (service) month of an affiliate payment (#4864) — PURE and
// dependency-free, shared by every door a payment comes in through: the data
// import, the monthly invoice CSV and the admin's manual entry. One spelling of
// what a "month" cell may say, one stored shape, one printed shape.
//
// Stored as the UTC midnight of the month's 1st (`AffiliatePayment.servicePeriod`,
// `@db.Date`). The commission engine reads it through `serviceInstant()`
// (src/lib/affiliateCommissionRule.ts).

/**
 * A month cell → its 1st at UTC midnight, or null when it is not a month.
 * Accepts `YYYY-MM`, `YYYY/MM`, `MM.YYYY`, `MM/YYYY`, and a full day
 * (`YYYY-MM-DD`, `DD.MM.YYYY`) — a spreadsheet date cell — of which only the
 * month is kept.
 */
export function parseServicePeriod(raw: string): Date | null {
  const t = raw.trim();
  let y: number | null = null;
  let m: number | null = null;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/.exec(t))) {
    y = Number(match[1]);
    m = Number(match[2]);
    if (match[3] !== undefined && !validDay(y, m, Number(match[3]))) return null;
  } else if ((match = /^(?:(\d{1,2})\.)?(\d{1,2})[./](\d{4})$/.exec(t))) {
    y = Number(match[3]);
    m = Number(match[2]);
    if (match[1] !== undefined && !validDay(y, m, Number(match[1]))) return null;
  }
  if (y === null || m === null || m < 1 || m > 12 || y < 2000 || y > 2999) return null;
  return new Date(Date.UTC(y, m - 1, 1));
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** `YYYY-MM`, the one printed shape (notes, lists, exports). */
export function formatServicePeriod(at: Date): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Whether a billing month lies after the month of `now` (UTC): a payment cannot
 * be for a month that has not begun. Prepaying the current month is allowed.
 */
export function servicePeriodInFuture(period: Date, now: Date): boolean {
  return period.getTime() > Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
}
