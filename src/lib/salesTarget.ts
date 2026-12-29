// Monthly won-deal target and team leaderboard — the queries (MARKETING only).
//
// The rule (what a win is, ranking, progress) is src/lib/salesTargetRule.ts and
// is unit-tested there; this file only loads rows. Every read is the caller's
// tenant by hand (`withinTenant(…, tenantWhere(session))`, #2542) — a rep in
// one org must never see another org's names or counts, whether or not
// MT_ENFORCE_ISOLATION is on. The month is `currentPeriod()`/`periodRange()`
// from src/lib/meteringRules.ts and nothing else.
//
// SERVER-ONLY (Prisma).

import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { resolvePipelineStages, outcomeStageKeysFrom } from '@/lib/pipelineStages';
import { currentPeriod, periodRange, type Period } from '@/lib/meteringRules';
import {
  canSeeLeaderboard,
  parseLeaderboardForReps,
  parseWonTarget,
  earliestStart,
  rankLeaderboard,
  targetProgress,
  weekRange,
  wonCountsByOwner,
  type RankedEntry,
  type TargetProgress,
} from '@/lib/salesTargetRule';

export interface SalesTargetView {
  period: Period;
  /** The viewer's own wins this month against the org's target. */
  own: TargetProgress;
  /** null when the viewer may not see it. Ranked by wins this month. */
  leaderboard: RankedEntry[] | null;
  /** The same people ranked by wins this week (Monday 00:00 UTC, #3779); null with `leaderboard`. */
  leaderboardWeek: RankedEntry[] | null;
  /** Whether reps see the leaderboard (an admin is told, so the card can say so). */
  leaderboardForReps: boolean;
}

/**
 * The viewer's won-this-month card and, when allowed, the team leaderboard.
 * The caller has already decided the vertical (`salesTargetApplies`).
 */
export async function loadSalesTargetView(session: Session, locale = 'en', now: Date = new Date()): Promise<SalesTargetView> {
  const userId = session.user.id;
  const [tenant, settingsOrg] = await Promise.all([tenantWhere(session), settingsOrgOf(session)]);
  const [rawTarget, rawForReps, stages] = await Promise.all([
    resolveSettingRaw('salesMonthlyWonTarget', { orgId: settingsOrg }),
    resolveSettingRaw('salesLeaderboardForReps', { orgId: settingsOrg }),
    resolvePipelineStages(session.user.orgId),
  ]);
  const target = parseWonTarget(rawTarget);
  const forReps = parseLeaderboardForReps(rawForReps);
  const showBoard = canSeeLeaderboard(session.user.role, forReps);
  const wonKeys = outcomeStageKeysFrom(stages).finished;
  const period = currentPeriod(now);
  const range = periodRange(period);

  const week = weekRange(now);
  const { month: counts, week: weekCounts } = await loadWinCounts(tenant, wonKeys, { month: range, week }, showBoard ? null : userId);
  const own = targetProgress(counts.get(userId) ?? 0, target);
  if (!showBoard) return { period, own, leaderboard: null, leaderboardWeek: null, leaderboardForReps: forReps };

  // Who is on the board: every active rep AND every active admin of the org (a
  // person with no win yet is on it at 0 — leaving them off would make the
  // board a list of winners; admins sell in small teams, so they are always
  // listed, maintainer decision 2026-10-05), plus anyone else of the org who
  // owns a deal won this month. Names only; nothing about the deals themselves.
  const people = await prisma.user.findMany({
    where: withinTenant(
      {
        OR: [
          { role: { in: ['MENTOR', 'ADMIN'] as ('MENTOR' | 'ADMIN')[] }, isActive: true },
          { id: { in: [...new Set([...counts.keys(), ...weekCounts.keys()])] } },
        ],
      },
      tenant,
    ),
    select: { id: true, fullName: true },
  });
  const leaderboard = rankLeaderboard(
    people.map((p) => ({ userId: p.id, name: p.fullName, won: counts.get(p.id) ?? 0 })),
    locale,
  );
  const leaderboardWeek = rankLeaderboard(
    people.map((p) => ({ userId: p.id, name: p.fullName, won: weekCounts.get(p.id) ?? 0 })),
    locale,
  );
  return { period, own, leaderboard, leaderboardWeek, leaderboardForReps: forReps };
}

/**
 * Wins per owner in each named window, from ONE read: only deals that moved
 * into a won stage since the earliest window's start can be a win in any of
 * them, and their WHOLE history is loaded, because "first win" and "started
 * won" are read from the oldest move. `ownerId` narrows to one person's deals
 * (a rep who may not see the board). A transfer successor's predecessors are
 * loaded too (same tenant), because a chain is one deal — a re-win after a
 * handover is not a second win (see the rule's header). They only ever
 * SUBTRACT: a predecessor without a won move in the window cannot add a win.
 *
 * `tenant` is the caller's `tenantWhere(session)` — every read is ANDed with it.
 */
export async function loadWinCounts<K extends string>(
  tenant: Awaited<ReturnType<typeof tenantWhere>>,
  wonKeys: readonly string[],
  ranges: Record<K, { gte: Date; lt: Date }>,
  ownerId: string | null = null,
): Promise<Record<K, Map<string, number>>> {
  const names = Object.keys(ranges) as K[];
  const empty = () => Object.fromEntries(names.map((k) => [k, new Map<string, number>()])) as Record<K, Map<string, number>>;
  if (wonKeys.length === 0 || names.length === 0) return empty();
  const all = names.map((k) => ranges[k]);
  const gte = earliestStart(...all);
  const lt = new Date(Math.max(...all.map((r) => r.lt.getTime())));
  const select = {
    id: true,
    previousRelationId: true,
    mentorId: true,
    statusChanges: { orderBy: { createdAt: 'asc' as const }, select: { fromStatus: true, toStatus: true, createdAt: true } },
  };
  const deals = await prisma.mentorshipRelation.findMany({
    where: withinTenant(
      {
        ...(ownerId ? { mentorId: ownerId } : {}),
        statusChanges: { some: { toStatus: { in: [...wonKeys] }, createdAt: { gte, lt } } },
      },
      tenant,
    ),
    select,
  });
  await addPredecessors(deals, (ids) =>
    prisma.mentorshipRelation.findMany({ where: withinTenant({ id: { in: ids } }, tenant), select }),
  );
  const histories = deals.map((d) => ({
    id: d.id,
    previousId: d.previousRelationId,
    ownerId: d.mentorId,
    moves: d.statusChanges.map((c) => ({ fromStatus: c.fromStatus, toStatus: c.toStatus, at: c.createdAt.getTime() })),
  }));
  const out = empty();
  for (const k of names) out[k] = wonCountsByOwner(histories, wonKeys, ranges[k]);
  return out;
}

/**
 * Appends the relations `deals` were handed over (or won back) from, link by
 * link, so a chain can be folded into one deal. Bounded: chains are a handful
 * of links; a cycle (no write path makes one) stops at the `loaded` check.
 */
export async function addPredecessors<T extends { id: string; previousRelationId: string | null }>(
  deals: T[],
  fetch: (ids: string[]) => Promise<T[]>,
): Promise<void> {
  const loaded = new Set(deals.map((d) => d.id));
  for (let depth = 0; depth < 20; depth++) {
    const missing = [...new Set(deals.map((d) => d.previousRelationId).filter((id): id is string => !!id && !loaded.has(id)))];
    if (missing.length === 0) break;
    const prev = await fetch(missing);
    for (const id of missing) loaded.add(id);
    deals.push(...prev);
  }
}
