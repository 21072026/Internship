import { NextResponse } from 'next/server';
import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import type { Prisma } from '@prisma/client';
import { daysInStage } from '@/lib/stageClock';
import { outcomeStageKeys } from '@/lib/pipelineStages';
import { getLocale } from '@/i18n/server';
import { REAL_STAGE_MOVE } from '@/lib/stageChange';
import { rangeEnd, rangeStart } from '@/lib/dateRange';
import { countsAsPlacement, funnelStartedAt, isPlacementRelation } from '@/lib/placement';
import { requireCapability } from '@/lib/capabilityGate';

// GET — mentor-scoped analytics: their own pipeline funnel, goal summary and
// engagement stats (EPIC: mentor analytics / pipeline funnel, roadmap #370).
//
// WHAT THE ?from=&to= WINDOW APPLIES TO (#1913, same split as the admin route):
//   Windowed — things that HAPPENED in a period: `interactions`,
//   `goals.done`/`goalsCompletedInRange`, `statusChanges`, and the per-mentee
//   `rows` counts.
//   Present-tense state — where people ARE right now: `funnel`,
//   `totalRelations`, `activeRelations`, `hired`, `conversionToHired`,
//   `avgDaysToHired`. Date-filtering a distribution of current stages would
//   answer a question nobody asked ("who is in stage X *and* started in
//   March"), so it stays unfiltered and the screen says so.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'analytics.read', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  // A mentor's own analytics (P3, MKT-6).
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;

  const locale = await getLocale();

  return await withTenantScope(session, async () => {
    // A MENTOR sees only their own mentees; an ADMIN all of THEIR TENANT's (no
    // mentor filter). The ADMIN branch used to be `{}`, which with
    // MT_ENFORCE_ISOLATION off was every tenant's relations (#2542 follow-up).
    // Interactions and goals have no orgId: their tenant is the relation's.
    const relationWhere = withinTenant<Prisma.MentorshipRelationWhereInput>(
      admin ? {} : { mentorId: session.user.id },
      await tenantWhere(session),
    );
    const interactionWhere = { relation: relationWhere };

    // Same parse-and-fall-back shape as the admin analytics route: a bad or
    // inverted range must report the default window, never a 500 and never an
    // empty period that reads as "you did nothing".
    const { searchParams } = new URL(request.url);
    const now = new Date();
    // A date-only `to` names a day, so it covers that whole day (#1501) —
    // otherwise a mentor's own report drops everything logged today.
    const to = rangeEnd(searchParams.get('to')) ?? now;
    const defaultFrom = new Date(to.getFullYear(), to.getMonth() - 5, 1);
    // `from=all` ("All time"): back to the oldest thing the windowed numbers
    // count (#4387). A missing or malformed bound stays the six-month default.
    const first =
      searchParams.get('from') === 'all'
        ? await Promise.all([
            prisma.mentorshipRelation.aggregate({ where: relationWhere, _min: { startDate: true } }),
            prisma.interactionLog.aggregate({ where: { ...interactionWhere, ...CONTACT_INTERACTION_WHERE }, _min: { date: true } }),
            prisma.goal.aggregate({ where: { ...interactionWhere, status: 'DONE' }, _min: { completedAt: true } }),
            prisma.statusChange.aggregate({ where: { ...interactionWhere, ...REAL_STAGE_MOVE }, _min: { createdAt: true } }),
          ]).then(([r, i, g, c]) => [r._min.startDate, i._min.date, g._min.completedAt, c._min.createdAt].filter((d): d is Date => d !== null))
        : [];
    let from = first.length > 0 ? new Date(Math.min(...first.map((d) => d.getTime()))) : rangeStart(searchParams.get('from')) ?? defaultFrom;
    if (from.getTime() > to.getTime()) from = defaultFrom;
    const inRange = { gte: from, lte: to };

    const [relations, interactionsByRelation, goals] = await Promise.all([
      prisma.mentorshipRelation.findMany({
        where: relationWhere,
        select: {
          id: true,
          status: true,
          pipelineStatus: true,
          kind: true,
          employmentAttribution: true,
          startDate: true,
          funnelEnteredAt: true,
          mentee: { select: { id: true, fullName: true } },
          // Real moves only (#2264). Filtering here rather than at each reader
          // fixes all three at once: the "stage moves" count below, the
          // finishing transition behind avgDaysToHired, and the shared clock.
          statusChanges: { where: REAL_STAGE_MOVE, orderBy: { createdAt: 'asc' }, select: { toStatus: true, createdAt: true } },
        },
      }),
      // Grouped rather than counted: the same query feeds both the headline
      // number and the per-mentee export row, so the two can never disagree.
      prisma.interactionLog.groupBy({
        by: ['relationId'],
        // Contacts only (#3902): attempts are not interactions in this count.
        where: { ...interactionWhere, date: inRange, ...CONTACT_INTERACTION_WHERE },
        _count: { _all: true },
      }),
      prisma.goal.findMany({
        where: interactionWhere,
        select: { relationId: true, status: true, completedAt: true },
      }),
    ]);

    const interactionsPerRelation = new Map(
      interactionsByRelation.map((g) => [g.relationId, g._count._all])
    );
    const interactions = interactionsByRelation.reduce((n, g) => n + g._count._all, 0);

    // Pipeline funnel: count mentees per stage (all relations, not just active)
    // — PLACEMENT relations only (#1504): a COACHING pair's stage means nothing here.
    const funnel: Record<string, number> = {};
    for (const r of relations) {
      if (!isPlacementRelation(r.kind)) continue;
      funnel[r.pipelineStatus] = (funnel[r.pipelineStatus] ?? 0) + 1;
    }

    // "Hired" is the TENANT's own finished stage set (#1882). These two counts
    // used to be inline `r.pipelineStatus === 'HIRED_660' || … === 'EMPLOYED_700'`
    // comparisons, so a mentor working a renamed pipeline saw 0 hired and 0%
    // conversion no matter how many mentees they had placed. For an org on the
    // built-in catalogue `finished` is exactly those two keys.
    const outcome = await outcomeStageKeys(
      (session.user as { orgId?: string | null }).orgId ?? null,
      locale,
    );
    const finished = new Set(outcome.finished);

    const totalRelations = relations.length;
    const activeRelations = relations.filter((r) => r.status === 'ACTIVE').length;
    // The placement rate (#1504): ours over the PLACEMENT relations only. The
    // mentor's workload numbers above still count every pairing.
    const placementRelations = relations.filter((r) => isPlacementRelation(r.kind)).length;
    const hired = relations.filter((r) => countsAsPlacement(r, finished)).length;
    const conversionToHired = placementRelations > 0 ? Math.round((hired / placementRelations) * 100) : 0;

    // Goal summary across all mentees. OPEN/total are current state; "done" is
    // an event, so it is also reported for the window.
    const goalsOpen = goals.filter((g) => g.status === 'OPEN').length;
    const goalsDone = goals.filter((g) => g.status === 'DONE').length;
    const goalsTotal = goals.length;
    const isDoneInRange = (g: { status: string; completedAt: Date | null }) =>
      g.status === 'DONE' &&
      g.completedAt != null &&
      g.completedAt >= from &&
      g.completedAt <= to;
    const goalsDoneInRange = goals.filter(isDoneInRange).length;
    const goalsDonePerRelation = new Map<string, number>();
    for (const g of goals) {
      if (!isDoneInRange(g)) continue;
      goalsDonePerRelation.set(g.relationId, (goalsDonePerRelation.get(g.relationId) ?? 0) + 1);
    }

    // Stage moves inside the window: the one engagement signal that shows a
    // mentee actually progressed rather than merely being talked to.
    const statusChanges = relations.reduce(
      (n, r) => n + r.statusChanges.filter((c) => c.createdAt >= from && c.createdAt <= to).length,
      0
    );

    // Average days to hired for completed mentees.
    let avgDaysToHired: number | null = null;
    const hiredRelations = relations.filter((r) => countsAsPlacement(r, finished));
    if (hiredRelations.length > 0) {
      const durations = hiredRelations
        .map((r) => {
          const last = r.statusChanges[r.statusChanges.length - 1];
          if (!last) return null;
          return Math.floor((last.createdAt.getTime() - funnelStartedAt(r).getTime()) / (24 * 60 * 60 * 1000));
        })
        // Backdated status changes can put the finishing transition before
        // the relation's funnel entry (#1505), producing a negative duration — drop it
        // rather than average in a nonsensical value.
        .filter((d): d is number => d !== null && d >= 0);
      if (durations.length > 0) {
        avgDaysToHired = Math.round(durations.reduce((s, d) => s + d, 0) / durations.length);
      }
    }

    // Per-mentee rows: what the export writes, computed server-side so the
    // spreadsheet and the screen are the same numbers. Days in stage comes from
    // the shared clock (src/lib/stageClock.ts) — since the last recorded move,
    // else since the relation started — so this report, the admin aging report
    // and the board can never quote three different numbers for one mentee.
    const rows = relations.map((r) => {
      return {
        menteeId: r.mentee.id,
        menteeName: r.mentee.fullName,
        pipelineStatus: r.pipelineStatus,
        daysInStage: daysInStage(r, now.getTime()),
        interactions: interactionsPerRelation.get(r.id) ?? 0,
        goalsDone: goalsDonePerRelation.get(r.id) ?? 0,
      };
    });

    const iso = (d: Date) => d.toISOString().slice(0, 10);

    return NextResponse.json({
      funnel,
      totalRelations,
      activeRelations,
      hired,
      conversionToHired,
      interactions,
      goals: { open: goalsOpen, done: goalsDone, total: goalsTotal, doneInRange: goalsDoneInRange },
      avgDaysToHired,
      statusChanges,
      rows,
      // Echoed so the screen can say which period these numbers describe — and
      // so a caller that sent a bad range sees what it actually got.
      range: { from: iso(from), to: iso(to) },
      // And which stage "hired" meant here (#1882).
      finishedLabel: outcome.finishedLabel,
      finishedLabelIsCustom: outcome.finishedLabelIsCustom,
    });
  });
}
