// The sales report (/sales/reports) — the rule: which deals were won and lost in
// a period, how long winning took, why the lost ones were lost.
//
// Pure (no Prisma), unit-tested in scripts/test/sales-outcome.test.mjs; the
// queries live in src/lib/salesOutcomes.ts.
//
// NOT A SECOND DEFINITION. A win is `wonCountsByOwner()`'s win and a loss is
// `lostCountsByOwner()`'s loss (src/lib/salesTargetRule.ts), so this report, the
// team page and the leaderboard state the same number for the same window; the
// unit test compares them over one corpus. What is added is what happened around
// it: the record, its owner, the reason, the days.
//
// A CUSTOMER WHO CANCELLED is a loss of the period (the team page counts it) but
// not a lost sale: it was won once. It is flagged `wasCustomer` and stays out of
// the win rate, which is won / (won + lost before ever being a customer).
//
// DAYS TO WIN start where the current journey starts: a hand-over continues the
// journey of the link before it, a win-back (its predecessor churned) begins a
// new one. Stage moves only — a deal imported straight into a won stage has no
// win here, as on the leaderboard.

import { currentPeriod, periodRange, previousPeriod } from './meteringRules';
import { ENDED_CHURNED } from './relationLifecycle';
import { weekRange } from './salesTargetRule';
import { UNSPECIFIED_REASON } from './dropoffReasons';

export const SALES_REPORT_PERIODS = ['week', 'month', 'lastMonth', 'quarter', 'lastQuarter', 'year', 'lastYear'] as const;
export type SalesReportPeriod = (typeof SALES_REPORT_PERIODS)[number];

export function parseSalesReportPeriod(raw: string | null | undefined): SalesReportPeriod {
  return (SALES_REPORT_PERIODS as readonly string[]).includes(raw ?? '') ? (raw as SalesReportPeriod) : 'quarter';
}

/** The half-open UTC window of a period; the arithmetic is meteringRules' and weekRange()'s. */
export function salesReportRange(period: SalesReportPeriod, now: Date = new Date()): { gte: Date; lt: Date } {
  if (period === 'week') return weekRange(now);
  const month = currentPeriod(now);
  if (period === 'month') return periodRange(month);
  if (period === 'lastMonth') return periodRange(previousPeriod(month));
  const y = now.getUTCFullYear();
  const months = (from: number, count: number) => ({ gte: new Date(Date.UTC(y, from, 1)), lt: new Date(Date.UTC(y, from + count, 1)) });
  const quarterStart = Math.floor(now.getUTCMonth() / 3) * 3;
  if (period === 'quarter') return months(quarterStart, 3);
  if (period === 'lastQuarter') return months(quarterStart - 3, 3);
  return months(period === 'year' ? 0 : -12, 12);
}

export interface OutcomeMove {
  fromStatus: string;
  toStatus: string;
  /** ms since epoch */
  at: number;
  reasonCode?: string | null;
}

/** One relation, with its moves in recorded order. */
export interface OutcomeDeal {
  id: string;
  previousId: string | null;
  lifecycleState: string | null;
  ownerId: string;
  /** When the relation entered the funnel (`funnelStartedAt()`), ms. */
  startedAt: number;
  moves: readonly OutcomeMove[];
}

export interface DealOutcome {
  relationId: string;
  ownerId: string;
  result: 'won' | 'lost';
  at: number;
  /** Won: whole days from the start of the journey. Lost: null. */
  days: number | null;
  /** Lost: the recorded reason, or UNSPECIFIED. Won: null. */
  reason: string | null;
  /** Lost after having been won: a cancelled customer, not a lost sale. */
  wasCustomer: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The wins and losses recorded in `[gte, lt)`, newest first. */
export function dealOutcomes(
  deals: readonly OutcomeDeal[],
  keys: { won: readonly string[]; lost: readonly string[] },
  range: { gte: Date; lt: Date },
): DealOutcome[] {
  const won = new Set(keys.won);
  const lost = new Set(keys.lost);
  const inRange = (at: number) => at >= range.gte.getTime() && at < range.lt.getTime();
  const byId = new Map(deals.map((d) => [d.id, d]));
  const out: DealOutcome[] = [];

  for (const deal of byId.values()) {
    // Root first, this deal last.
    const chain = [deal];
    const seen = new Set([deal.id]);
    for (let prev = byId.get(deal.previousId ?? ''); prev && !seen.has(prev.id); prev = byId.get(prev.previousId ?? '')) {
      seen.add(prev.id);
      chain.unshift(prev);
    }
    const before = chain.slice(0, -1).flatMap((d) => d.moves);
    const history = [...before, ...deal.moves];
    const startedWon = history.length > 0 && won.has(history[0].fromStatus);

    const winIndex = startedWon ? -1 : history.findIndex((m) => won.has(m.toStatus));
    if (winIndex >= before.length && inRange(history[winIndex].at)) {
      let start = 0;
      chain.forEach((d, i) => {
        if (i > 0 && chain[i - 1].lifecycleState === ENDED_CHURNED) start = i;
      });
      const days = Math.floor((history[winIndex].at - chain[start].startedAt) / DAY_MS);
      out.push({
        relationId: deal.id,
        ownerId: deal.ownerId,
        result: 'won',
        at: history[winIndex].at,
        // A move dated before the record's start (an import) has no duration.
        days: days >= 0 ? days : null,
        reason: null,
        wasCustomer: false,
      });
    }

    if (deal.moves.length === 0 || lost.has(deal.moves[0].fromStatus)) continue;
    const lossIndex = deal.moves.findIndex((m) => lost.has(m.toStatus));
    if (lossIndex === -1 || !inRange(deal.moves[lossIndex].at)) continue;
    const loss = deal.moves[lossIndex];
    out.push({
      relationId: deal.id,
      ownerId: deal.ownerId,
      result: 'lost',
      at: loss.at,
      days: null,
      reason: loss.reasonCode || UNSPECIFIED_REASON,
      wasCustomer: history.slice(0, before.length + lossIndex + 1).some((m) => won.has(m.fromStatus) || won.has(m.toStatus)),
    });
  }
  return out.sort((a, b) => b.at - a.at || (a.relationId < b.relationId ? -1 : 1));
}

export interface OutcomeSummary {
  won: number;
  /** Every loss of the period, cancelled customers included. */
  lost: number;
  /** ... of which were customers. */
  cancelled: number;
  /** won / (won + lost sales) in whole percent; null when nothing was decided. */
  winRate: number | null;
  /** The middle value of the days to win; null without a dated win. */
  medianDays: number | null;
  averageDays: number | null;
}

export function summarizeOutcomes(outcomes: readonly DealOutcome[]): OutcomeSummary {
  const wins = outcomes.filter((o) => o.result === 'won');
  const lost = outcomes.length - wins.length;
  const cancelled = outcomes.filter((o) => o.wasCustomer).length;
  const decided = wins.length + lost - cancelled;
  const days = wins.flatMap((o) => (o.days === null ? [] : [o.days])).sort((a, b) => a - b);
  const mid = Math.floor(days.length / 2);
  return {
    won: wins.length,
    lost,
    cancelled,
    winRate: decided === 0 ? null : Math.round((wins.length / decided) * 100),
    medianDays: days.length === 0 ? null : Math.round(days.length % 2 ? days[mid] : (days[mid - 1] + days[mid]) / 2),
    averageDays: days.length === 0 ? null : Math.round(days.reduce((n, d) => n + d, 0) / days.length),
  };
}

export interface ReasonCount {
  reason: string;
  count: number;
  /** Whole percent of the period's losses. */
  share: number;
}

/** Losses by reason, most frequent first; "unspecified" always last. */
export function lossReasons(outcomes: readonly DealOutcome[]): ReasonCount[] {
  const counts = new Map<string, number>();
  for (const o of outcomes) if (o.reason) counts.set(o.reason, (counts.get(o.reason) ?? 0) + 1);
  const total = [...counts.values()].reduce((n, c) => n + c, 0);
  return [...counts]
    .map(([reason, count]) => ({ reason, count, share: Math.round((count / total) * 100) }))
    .sort(
      (a, b) =>
        Number(a.reason === UNSPECIFIED_REASON) - Number(b.reason === UNSPECIFIED_REASON) ||
        b.count - a.count ||
        (a.reason < b.reason ? -1 : 1),
    );
}
