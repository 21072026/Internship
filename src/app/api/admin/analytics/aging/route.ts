import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { UNSPECIFIED_REASON } from '@/lib/dropoffReasons';
import { computeStageAging } from '@/lib/stageAging';
import { daysInStage, isStageOverdue } from '@/lib/stageClock';
import { isStageTransition } from '@/lib/stageChange';
import { rangeEnd, rangeStart } from '@/lib/dateRange';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { relationProgramWhere, resolveProgramFilter } from '@/lib/programFilter';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { programRelationWhere } from '@/lib/programScopeRule';
import type { Prisma } from '@prisma/client';

// GET — hiring-funnel aging & SLA.
// - stageAging: average/median time actually SPENT in each stage, computed from
//   completed transitions in the StatusChange audit trail (entering a stage →
//   leaving it). This gives meaningful per-stage differences instead of every
//   stage showing the same current-dwell number. Each row carries `visits`
//   (completed stage visits measured — a re-entry counts twice, a candidate who
//   never left counts zero) and `candidates` (the distinct mentees behind those
//   visits). Neither is the funnel's "currently in this stage" count (#1427).
//   `droppedNonPositive` reports how many measurements were discarded for a
//   duration ≤ 0 rather than dropping them silently (see #894).
// - oldestStuck / overdue: current dwell in the present stage for ACTIVE
//   relations (how long they've been sitting where they are now).
// - dropReasons (#810): stage × reason breakdown for every move that landed on
//   a negative/off-path stage. "Negative" is resolved from the querying
//   admin's own org pipeline (PipelineStage.isOffPath) — never a hardcoded key
//   list — so a tenant's custom pipeline is honored exactly the same way the
//   board/candidate-detail reason gate honors it. A pre-existing StatusChange
//   with no reasonCode groups under UNSPECIFIED_REASON ("Unspecified" in the UI).
//   Each row names its people (`people`, newest first, each once, at most 200).
//   Counted over the same window as stageAging, by the day of the move (#4274).
export async function GET(request: Request) {
  // A list read (#1577): a PROGRAM_ADMIN with grants passes, and every
  // relation below is ANDed with them (programRelationWhere) — an always-on
  // programme filter. Other tiers get `grants` undefined: unchanged.
  const gate = await requirePermission('analytics.read', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;

  return await withTenantScope(session, async () => {
  // Optional date-range window (?from=YYYY-MM-DD&to=YYYY-MM-DD): only stage
  // transitions that COMPLETED (i.e. the candidate left the stage) within the
  // window feed stageAging, and only moves made in it feed dropReasons. oldestStuck/overdue describe the present, so they
  // are never date-filtered. Bad/inverted dates fall back to "all time".
  const { searchParams } = new URL(request.url);
  // Whole days (#1501). This one compares in JS (`leftAt <= toDate`), which is
  // exactly why the shared bound is inclusive rather than the next midnight.
  const fromDate = rangeStart(searchParams.get('from'));
  const toDate = rangeEnd(searchParams.get('to'));
  const rangeOk = fromDate && toDate && fromDate.getTime() <= toDate.getTime();
  const inWindow = (leftAt: number) =>
    !rangeOk || (leftAt >= fromDate!.getTime() && leftAt <= toDate!.getTime());

  const now = Date.now();
  const orgId = session.user.orgId ?? null;
  // The caller's tenant, by hand (leak audit WP3): with MT_ENFORCE_ISOLATION
  // off this query had no `where` at all, so every org's candidates, stages
  // and dwell times — names included — were in every admin's report.
  const tenant = await tenantWhere(session);
  // The per-CANDIDATE lists (oldestStuck / overdue: a mentee's name and how
  // long they have waited) are the internship product's "En uzun bekleyen
  // adaylar" panel, so they are only returned to an org whose vertical carries
  // `mentorship`. The stage-level numbers (stageAging, dropReasons, the overdue
  // COUNT) are pipeline-generic and stay for every vertical — the #2423 gate
  // keeps the ageing and drop-off cards on a sales funnel on purpose.
  const candidateLists = (await shellCapabilities(orgId)).includes('mentorship');
  // The analytics screen's programme filter (#1652): 'all' adds nothing.
  const program = await resolveProgramFilter(searchParams.get('program'), tenant);
  if ('error' in program) return program.error;
  const relations = await prisma.mentorshipRelation.findMany({
    where: withinTenant<Prisma.MentorshipRelationWhereInput>(
      grants
        ? { AND: [relationProgramWhere(program.filter), programRelationWhere(grants) as Prisma.MentorshipRelationWhereInput] }
        : { ...relationProgramWhere(program.filter) },
      tenant,
    ),
    select: {
      id: true,
      status: true,
      pipelineStatus: true,
      startDate: true,
      stageDeadline: true,
      mentee: { select: { id: true, fullName: true, isActive: true } },
      statusChanges: {
        orderBy: { createdAt: 'asc' },
        select: { fromStatus: true, toStatus: true, createdAt: true, reasonCode: true },
      },
    },
  });

  // The querying admin's own pipeline: which stages are off-path (for
  // dropReasons) and which have stopped the clock altogether (for `overdue`).
  const stages = await resolvePipelineStages(orgId);
  const negativeKeys = new Set(stages.filter((s) => s.isOffPath).map((s) => s.key));
  const dropCounts = new Map<string, Map<string, { count: number; people: Map<string, { name: string; at: number }> }>>();
  for (const r of relations) {
    for (const c of r.statusChanges) {
      // Same rule as the clock and the duration report (#2264): a row whose
      // `fromStatus` equals its `toStatus` is not a move, so it is not a
      // drop-off either — otherwise an old no-op row sitting on an off-path
      // stage is counted as somebody arriving there, with its reason code.
      if (!isStageTransition(c.fromStatus, c.toStatus)) continue;
      if (!negativeKeys.has(c.toStatus)) continue;
      if (!inWindow(c.createdAt.getTime())) continue;
      const reasonCode = c.reasonCode ?? UNSPECIFIED_REASON;
      if (!dropCounts.has(c.toStatus)) dropCounts.set(c.toStatus, new Map());
      const byReason = dropCounts.get(c.toStatus)!;
      const row = byReason.get(reasonCode) ?? { count: 0, people: new Map() };
      row.count += 1;
      const at = Math.max(c.createdAt.getTime(), row.people.get(r.mentee.id)?.at ?? 0);
      row.people.set(r.mentee.id, { name: r.mentee.fullName, at });
      byReason.set(reasonCode, row);
    }
  }
  const dropReasons = Array.from(dropCounts.entries())
    .flatMap(([pipelineStatus, byReason]) =>
      Array.from(byReason.entries()).map(([reasonCode, row]) => ({
        pipelineStatus,
        reasonCode,
        count: row.count,
        people: [...row.people].sort(([, a], [, b]) => b.at - a.at).slice(0, 200).map(([id, p]) => ({ id, name: p.name })),
      }))
    )
    .sort((a, b) => b.count - a.count);

  // Completed durations per stage, from consecutive transitions. A stage counts
  // only if it was LEFT within the selected window. `visits` is the number of
  // completed stage visits measured and `candidates` the distinct mentees behind
  // them — never "how many sit in this stage", which is what the funnel on the
  // same page reports (#1427). The arithmetic lives in src/lib/stageAging.ts so
  // it can be unit-tested without a database.
  const { rows: stageAging, droppedNonPositive } = computeStageAging(
    relations.map((r) => ({
      menteeId: r.mentee.id,
      startDate: r.startDate,
      statusChanges: r.statusChanges,
    })),
    inWindow
  );

  // Current dwell in the present stage, for active relations only.
  //
  // People in the re-engagement pool (#834) are excluded. They are not stuck —
  // somebody made an explicit "we'll write in September" arrangement with them,
  // and leaving them in `overdue` is precisely what makes this report rot: a
  // list where half the entries will never move stops being read. They are not
  // hidden either; `pooledCount` keeps them visible as their own number.
  const pooledIds = new Set(
    (await prisma.user.findMany({
      where: { id: { in: relations.map((r) => r.mentee.id) }, reEngageAt: { not: null } },
      select: { id: true },
    })).map((u) => u.id)
  );
  // Nor is an archived person waiting for anybody.
  const active = relations.filter((r) => r.status === 'ACTIVE' && r.mentee.isActive && !pooledIds.has(r.mentee.id));
  const items = active.map((r) => {
    return {
      relationId: r.id,
      menteeId: r.mentee.id,
      menteeName: r.mentee.fullName,
      pipelineStatus: r.pipelineStatus,
      // Shared clock (src/lib/stageClock.ts) — same number the mentor board
      // and the mentor analytics export show for the same relation.
      daysInStage: daysInStage(r, now),
      // Same shared rule the boards apply (src/lib/stageClock.ts): a terminal
      // or off-path stage has stopped its clock, so a stale deadline on a hired
      // or dropped candidate is not a breach. Reading the raw
      // `stageDeadline < now` here is what made this report and the board
      // disagree about the same relation.
      overdue: isStageOverdue(
        { stageDeadline: r.stageDeadline, pipelineStatus: r.pipelineStatus },
        stages,
        now
      ),
    };
  });

  const oldestStuck = [...items].sort((a, b) => b.daysInStage - a.daysInStage).slice(0, 10);
  const overdue = items.filter((it) => it.overdue).sort((a, b) => b.daysInStage - a.daysInStage);

  return NextResponse.json({
    stageAging, droppedNonPositive,
    oldestStuck: candidateLists ? oldestStuck : [],
    overdue: candidateLists ? overdue : [],
    overdueCount: overdue.length,
    // Tells the screen WHY the lists are empty, so it hides the panel rather
    // than drawing an "everyone is on time" state that is not true.
    candidateLists,
    pooledCount: relations.filter((r) => r.status === 'ACTIVE' && pooledIds.has(r.mentee.id)).length,
    dropReasons,
  });
  });
}
