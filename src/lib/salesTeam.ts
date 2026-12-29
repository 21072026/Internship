// The sales team page (/sales/team, #3779) — the queries (MARKETING only).
//
// One screen every rep of the tenant may open: how many records the team
// follows and where they stand, what came in, was won and was lost this week
// and this month, the open pipeline's estimated value, and one row per seller.
// It exists for motivation, so it shows names and COUNTS only — never a
// person's contact data, a lead's name or a note.
//
// The rules are not here. A win is `salesTargetRule.ts`'s (`wonCountsByOwner`,
// transfer chains folded, read through `loadWinCounts()`), a loss is its
// `lostCountsByOwner`, the month is `periodRange(currentPeriod())` and the week
// `weekRange()` — UTC, Monday-start, half-open. The leaderboard is
// `rankLeaderboard()` over the same counts, ranked by wins only and shown only
// where `canSeeLeaderboard()` says so: deliberately no points, streaks or
// activity counts (the billing meter counts logged activity, see that rule's
// header). An overdue follow-up is `isNextActionOverdue()`'s reading (a due day
// before today, UTC), expressed as a query bound.
//
// The forecast is `forecastByMonth()`'s (src/lib/dealForecast.ts): sums per month,
// never a single record.
//
// Every read is ANDed with the caller's tenant by hand (`withinTenant(…,
// tenantWhere(session))`, #2542), and everything on the request path is a
// `count` / `groupBy` on indexed columns, except the win/loss reads, which load
// only the deals with a matching move inside the window, and the open records'
// estimates (four columns, one row per estimated record).
//
// SERVER-ONLY (Prisma).

import type { Session } from 'next-auth';
import type { Locale } from '@/i18n/config';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { resolvePipelineStages, outcomeStageKeysFrom, type ResolvedStage } from '@/lib/pipelineStages';
import { callTotals, type CallTotals } from '@/lib/callDetails';
import { forecastByMonth, type CurrencyForecast } from '@/lib/dealForecast';
import { currentPeriod, periodRange } from '@/lib/meteringRules';
import { FIRST_LINK_WHERE } from '@/lib/dealChainWhere';
import { loadWinCounts } from '@/lib/salesTarget';
import { canSeeRepOverdue, teamBookCounts, type TeamBookCounts, type TeamBookSlice } from '@/lib/salesTeamRule';
import { isSalesDispatcher } from '@/lib/salesDispatcher';
import { loadSalesTeamBook } from '@/lib/salesTeamBook';
import {
  canSeeLeaderboard,
  earliestStart,
  lostCountsByOwner,
  parseLeaderboardForReps,
  rankLeaderboard,
  totalOf,
  weekRange,
  type RankedEntry,
} from '@/lib/salesTargetRule';

/** A team is a handful of sellers; the bound keeps a misconfigured org cheap. */
const REP_LIMIT = 200;

export interface StageCount {
  key: string;
  label: string;
  color: string | null;
  count: number;
  /** Still in play: neither a won stage nor an off-path one. */
  open: boolean;
}

export interface WindowCounts {
  newLeads: number;
  won: number;
  lost: number;
}

export interface PipelineValue {
  currency: string;
  totalMinor: number;
  deals: number;
}

export interface RepRow {
  userId: string;
  name: string;
  /** Records still in play: active, and neither won nor lost — the rep's own dashboard says the same number. */
  open: number;
  /** Those per stage, in the tenant's stage order; stages with 0 left out. */
  stages: StageCount[];
  wonWeek: number;
  wonMonth: number;
  /** null when the viewer may not see per-person overdue counts (canSeeRepOverdue). */
  overdue: number | null;
}

export interface SalesTeamView {
  activeTotal: number;
  /** Every stage of the tenant, in its order, with the number of active records in it. */
  stages: StageCount[];
  week: WindowCounts;
  month: WindowCounts;
  /** One entry per currency — never converted, never summed across currencies. */
  pipelineValue: PipelineValue[];
  /** The same open records by expected close month, weighted by their chance (#4162). */
  forecast: CurrencyForecast[];
  /** The team's logged calls (#4162) — team totals only, never per person: activity is not ranked here. */
  calls: { week: CallTotals; month: CallTotals };
  reps: RepRow[];
  /** Overdue follow-ups across the whole team — shown to everyone. */
  overdueTotal: number;
  /** Whether the per-person overdue column is shown (and filled) for this viewer. */
  repOverdueVisible: boolean;
  /** null when the viewer may not see the ranked leaderboard. */
  leaderboard: { week: RankedEntry[]; month: RankedEntry[] } | null;
  leaderboardForReps: boolean;
}

/** Midnight UTC of `now`'s day — a next action due before it is overdue. */
function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * The team page for `session`'s tenant. The caller has already decided the
 * surface (`hasSalesSurface`) and the vertical (`salesTargetApplies`).
 */
export async function loadSalesTeamView(session: Session, locale: Locale = 'en', now: Date = new Date()): Promise<SalesTeamView | null> {
  // The team book is the one reader of the open records (src/lib/salesTeamBook.ts):
  // its gate (salesTeamReadAllowed) decides who may see the team at all, and
  // null means not this session — the page answers 404.
  const book = await loadSalesTeamBook(session, { status: 'active' }, now);
  if (!book) return null;
  const [tenant, settingsOrg, dispatcher] = await Promise.all([tenantWhere(session), settingsOrgOf(session), isSalesDispatcher(session.user.id)]);
  // The book above is only loaded for a team reader, so teamRead is true here.
  const repOverdueVisible = canSeeRepOverdue({ role: session.user.role, dispatcher, teamRead: true });
  const [rawForReps, resolved] = await Promise.all([
    resolveSettingRaw('salesLeaderboardForReps', { orgId: settingsOrg }),
    resolvePipelineStages(session.user.orgId, locale),
  ]);
  const forReps = parseLeaderboardForReps(rawForReps);
  const ordered: ResolvedStage[] = [...resolved].sort((a, b) => a.order - b.order);
  const outcome = outcomeStageKeysFrom(ordered);
  const month = periodRange(currentPeriod(now));
  const week = weekRange(now);
  const closedKeys = [...outcome.finished, ...outcome.offPath];

  const [counts, newMonth, newWeek, values, wins, lostDeals] = await Promise.all([
    loadTeamBookCounts(book, tenant, closedKeys, now),
    // A new lead is a new deal: a transfer successor is not counted again, a
    // won-back customer is (src/lib/dealChainWhere.ts).
    prisma.mentorshipRelation.count({
      where: withinTenant({ ...FIRST_LINK_WHERE, startDate: { gte: month.gte, lt: month.lt } }, tenant),
    }),
    prisma.mentorshipRelation.count({
      where: withinTenant({ ...FIRST_LINK_WHERE, startDate: { gte: week.gte, lt: week.lt } }, tenant),
    }),
    // The open pipeline: active records not yet won or lost, by currency.
    prisma.relationValue.findMany({
      where: { relation: withinTenant({ status: 'ACTIVE' as const, pipelineStatus: { notIn: closedKeys } }, tenant) },
      select: { valueMinor: true, currency: true, expectedCloseOn: true, probability: true },
    }),
    loadWinCounts(tenant, outcome.finished, { month, week }),
    outcome.offPath.length === 0
      ? Promise.resolve([])
      : prisma.mentorshipRelation.findMany({
          where: withinTenant(
            { statusChanges: { some: { toStatus: { in: outcome.offPath }, createdAt: { gte: earliestStart(month, week), lt: month.lt > week.lt ? month.lt : week.lt } } } },
            tenant,
          ),
          select: {
            mentorId: true,
            statusChanges: { orderBy: { createdAt: 'asc' as const }, select: { fromStatus: true, toStatus: true, createdAt: true } },
          },
        }),
  ]);

  const [callsWeek, callsMonth] = await Promise.all([loadCallTotals(tenant, week), loadCallTotals(tenant, month)]);
  const forecast = forecastByMonth(values, now);
  const lostHistories = lostDeals.map((d) => ({
    ownerId: d.mentorId,
    moves: d.statusChanges.map((c) => ({ fromStatus: c.fromStatus, toStatus: c.toStatus, at: c.createdAt.getTime() })),
  }));
  const lostMonth = lostCountsByOwner(lostHistories, outcome.offPath, month);
  const lostWeek = lostCountsByOwner(lostHistories, outcome.offPath, week);

  const stageMeta = (key: string, count: number): StageCount => {
    const s = ordered.find((x) => x.key === key);
    return { key, label: s?.label ?? key, color: s?.color ?? null, count, open: !!s && !closedKeys.includes(key) };
  };
  const stageCount = counts.byStage;
  // Every configured stage, in order; a key no stage carries any more (a
  // deleted custom stage) still counts, at the end, so the total adds up.
  const stages: StageCount[] = [
    ...ordered.map((s) => stageMeta(s.key, stageCount.get(s.key) ?? 0)),
    ...[...stageCount.keys()].filter((k) => !ordered.some((s) => s.key === k)).map((k) => stageMeta(k, stageCount.get(k) ?? 0)),
  ];
  const activeTotal = stages.reduce((n, s) => n + s.count, 0);

  const reps: RepRow[] = counts.people.map((p) => {
    const mine = p.byStage;
    const repStageList = counts.splitKnown
      ? stages.filter((s) => !closedKeys.includes(s.key)).map((s) => ({ ...s, count: mine.get(s.key) ?? 0 })).filter((s) => s.count > 0)
      : [];
    return {
      userId: p.id,
      name: p.fullName,
      open: counts.openByRep.get(p.id) ?? 0,
      stages: repStageList,
      wonWeek: wins.week.get(p.id) ?? 0,
      wonMonth: wins.month.get(p.id) ?? 0,
      // Per-person overdue counts never reach a viewer who may not see them.
      overdue: repOverdueVisible ? p.overdue : null,
    };
  });

  const leaderboard = canSeeLeaderboard(session.user.role, forReps)
    ? {
        week: rankLeaderboard(reps.map((r) => ({ userId: r.userId, name: r.name, won: r.wonWeek })), locale),
        month: rankLeaderboard(reps.map((r) => ({ userId: r.userId, name: r.name, won: r.wonMonth })), locale),
      }
    : null;

  return {
    activeTotal,
    stages,
    week: { newLeads: newWeek, won: totalOf(wins.week), lost: totalOf(lostWeek) },
    month: { newLeads: newMonth, won: totalOf(wins.month), lost: totalOf(lostMonth) },
    pipelineValue: forecast.map((c) => {
      const parts = [...c.months, c.overdue, c.undated].filter((p) => p !== null);
      return { currency: c.currency, totalMinor: parts.reduce((n, p) => n + p.totalMinor, 0), deals: parts.reduce((n, p) => n + p.deals, 0) };
    }),
    forecast,
    calls: { week: callsWeek, month: callsMonth },
    reps,
    overdueTotal: counts.overdueTotal,
    repOverdueVisible,
    leaderboard,
    leaderboardForReps: forReps,
  };
}

async function loadCallTotals(tenant: Awaited<ReturnType<typeof tenantWhere>>, range: { gte: Date; lt: Date }): Promise<CallTotals> {
  const groups = await prisma.interactionLog.groupBy({
    by: ['outcome', 'callDirection'],
    where: { type: 'Call', date: { gte: range.gte, lt: range.lt }, relation: withinTenant({}, tenant) },
    _count: { _all: true, callMinutes: true },
    _sum: { callMinutes: true },
  });
  return callTotals(
    groups.map((g) => ({
      outcome: g.outcome,
      callDirection: g.callDirection,
      count: g._count._all,
      timed: g._count.callMinutes,
      minutes: g._sum.callMinutes,
    })),
  );
}

async function loadTeamBookCounts(
  book: TeamBookSlice,
  tenant: Awaited<ReturnType<typeof tenantWhere>>,
  closedKeys: string[],
  now: Date,
): Promise<TeamBookCounts & { openByRep: Map<string, number> }> {
  const [overdueByRep, openByRep, people] = await Promise.all([
    // Overdue follow-ups: a COUNT per owner only — the team book deliberately
    // carries no next-action field, and nothing about the follow-up leaves here.
    prisma.mentorshipRelation.groupBy({
      by: ['mentorId'],
      where: withinTenant({ status: 'ACTIVE' as const, nextActionAt: { lt: startOfUtcDay(now) } }, tenant),
      _count: { _all: true },
    }),
    // Won and lost records stay ACTIVE, so "open" is read off the stage.
    prisma.mentorshipRelation.groupBy({
      by: ['mentorId'],
      where: withinTenant({ status: 'ACTIVE' as const, pipelineStatus: { notIn: closedKeys } }, tenant),
      _count: { _all: true },
    }),
    prisma.user.findMany({
      where: withinTenant({ role: { in: ['MENTOR', 'ADMIN'] as ('MENTOR' | 'ADMIN')[] }, isActive: true }, tenant),
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
      take: REP_LIMIT,
    }),
  ]);
  return {
    ...teamBookCounts(book, people, new Map(overdueByRep.map((g) => [g.mentorId, g._count._all]))),
    openByRep: new Map(openByRep.map((g) => [g.mentorId, g._count._all])),
  };
}
