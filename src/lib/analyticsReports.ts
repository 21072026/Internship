// The premium analytics computations, without a request (#1905).
//
// The cohort-comparison and source-conversion cards and the mentor-workload
// list used to compute their numbers inside their route handlers, which read
// the caller from the session. The report registry (src/lib/reports) reused
// those handlers in-process — fine for a signed-in admin, impossible for the
// scheduled report subscriptions, which run with no session at all. So the
// numbers live here, taking the tenant and the stage set explicitly, and the
// routes, the registry and the scheduled job all call the same function: one
// definition of "converted", not two.
//
// Who may see the result (role, ADVANCED_ANALYTICS, the `mentorship`
// capability) is still each CALLER's decision — nothing here gates.

import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Locale } from '@/i18n/config';
import { outcomeStageKeys, type OutcomeStageKeys } from '@/lib/pipelineStages';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { attributedLeadWhere, sourceAttributionRows } from '@/lib/leadAttribution';
import { countsAsPlacement, funnelStartedAt, PLACEMENT_RELATION_WHERE } from '@/lib/placement';

/**
 * A lead's stage as the source report reads it (#1504): a finished stage whose
 * hire is not ours (SELF_FOUND / ALREADY_EMPLOYED) is still a lead that was in
 * the pipeline, but not a conversion — so it reads as a stage no finished set
 * contains.
 */
const NOT_OUR_HIRE_STAGE = 'NOT_OUR_HIRE';
const leadStage = (r: { pipelineStatus: string; employmentAttribution: string | null }, finished: ReadonlySet<string>) =>
  finished.has(r.pipelineStatus) && !countsAsPlacement(r, finished) ? NOT_OUR_HIRE_STAGE : r.pipelineStatus;

/**
 * The scope a computation runs in. `stageOrgId` is the org whose stage set
 * decides "finished" (null = the built-in catalogue, what an org-less admin's
 * session resolves to); `tenant` is the row filter (`tenantWhere`/`orgWhere`).
 */
export interface AnalyticsScope {
  stageOrgId: string | null;
  tenant: TenantWhere;
  locale: Locale;
  /**
   * A segment of the report registry (#1920): a filter on the report's
   * SUBJECT person — the mentee of a relation, the lead of a source, the
   * mentor of a workload row. Absent on every screen, so their numbers do
   * not change; src/lib/reports/segments.ts builds it.
   */
  person?: Prisma.UserWhereInput;
  /**
   * A narrowing of the RELATIONS counted — the analytics programme filter
   * (#1652). Absent everywhere else, so those numbers do not change.
   */
  relation?: Prisma.MentorshipRelationWhereInput;
  /**
   * The relations a PROGRAM_ADMIN's grants reach (#1577) — the reader's limit,
   * not a filter it chose, so the programme and source comparisons honour it
   * where they deliberately ignore `relation`.
   */
  reach?: Prisma.MentorshipRelationWhereInput;
}

export interface CohortComparisonRow {
  id: string;
  name: string;
  term: string | null;
  total: number;
  hired: number;
  dropped: number;
  inProgress: number;
  conversionToHired: number;
  avgDaysToHired: number | null;
  interactionsPerRelation: number;
}

const COMPARISON_RELATION_SELECT = (finishedKeys: string[]) =>
  ({
    pipelineStatus: true,
    employmentAttribution: true,
    startDate: true,
    funnelEnteredAt: true,
    lifecycleState: true,
    // Has a hand-over successor: the same deal, counted there (dealChainWhere.ts).
    nextRelations: { select: { id: true }, take: 1 },
    // Contacts only (#3902).
    _count: { select: { interactions: { where: CONTACT_INTERACTION_WHERE } } },
    statusChanges: {
      // Time-to-hire is measured to the tenant's OWN finished stage,
      // never to a key its pipeline may not contain.
      where: { toStatus: { in: finishedKeys } },
      orderBy: { createdAt: 'asc' as const },
      take: 1,
      select: { createdAt: true },
    },
  }) satisfies Prisma.MentorshipRelationSelect;

type ComparisonRelation = {
  pipelineStatus: string;
  employmentAttribution: string | null;
  startDate: Date;
  lifecycleState: string | null;
  nextRelations: { id: string }[];
  _count: { interactions: number };
  statusChanges: { createdAt: Date }[];
};

/** One comparison row over a set of relations — the programmes' and the unassigned bucket's alike. */
function comparisonRow(
  head: { id: string; name: string; term: string | null },
  relations: ComparisonRelation[],
  outcome: OutcomeStageKeys,
): CohortComparisonRow {
  const finished = new Set(outcome.finished);
  const offPath = new Set(outcome.offPath);
  // One row per deal (#4274): the counts read each hand-over chain's newest
  // link. Interactions and the days to the outcome stay on the link they were
  // recorded on, so those two still read every relation.
  const current = relations.filter((r) => r.nextRelations.length === 0 || r.lifecycleState === 'ENDED_CHURNED');
  const total = current.length;
  // Callers pass PLACEMENT relations only (#1504). A finished relation whose
  // hire is not ours is neither a hire nor still in progress: it finished.
  const placed = relations.filter((r) => countsAsPlacement(r, finished));
  const hired = current.filter((r) => countsAsPlacement(r, finished)).length;
  const dropped = current.filter((r) => offPath.has(r.pipelineStatus)).length;
  const inProgress = current.filter((r) => !finished.has(r.pipelineStatus) && !offPath.has(r.pipelineStatus)).length;
  const interactions = relations.reduce((n, r) => n + r._count.interactions, 0);

  // Average days from FUNNEL ENTRY to the first transition INTO a finished
  // stage, over relations that actually got there (with a recorded
  // transition). Funnel entry, not the pairing (#1505, #1502): a coaching
  // pair converted to PLACEMENT starts its clock at the conversion, and a row
  // from before #1503 (no stamp) falls back to `startDate` exactly as before.
  const hireDurations = placed
    .map((r) => (r.statusChanges[0] ? (r.statusChanges[0].createdAt.getTime() - funnelStartedAt(r).getTime()) / 86_400_000 : null))
    .filter((d): d is number => d !== null && d >= 0);
  const avgDaysToHired = hireDurations.length
    ? Math.round(hireDurations.reduce((a, b) => a + b, 0) / hireDurations.length)
    : null;

  return {
    ...head,
    total,
    hired,
    dropped,
    inProgress,
    conversionToHired: total ? Math.round((hired / total) * 100) : 0,
    avgDaysToHired,
    interactionsPerRelation: total ? Math.round((interactions / total) * 10) / 10 : 0,
  };
}

export async function cohortComparison(scope: AnalyticsScope): Promise<{ rows: CohortComparisonRow[]; outcome: OutcomeStageKeys }> {
  const { tenant } = scope;
  const outcome = await outcomeStageKeys(scope.stageOrgId, scope.locale);
  const cohorts = await prisma.cohort.findMany({
    where: withinTenant({}, tenant),
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      term: true,
      relations: {
        where: withinTenant({ AND: [PLACEMENT_RELATION_WHERE, scope.reach ?? {}], ...(scope.person ? { mentee: { is: scope.person } } : {}) }, tenant),
        select: COMPARISON_RELATION_SELECT(outcome.finished),
      },
    },
  });
  const rows = cohorts.map((c) => comparisonRow({ id: c.id, name: c.name, term: c.term }, c.relations, outcome));
  return { rows, outcome };
}

/**
 * The relations of the tenant that belong to NO programme, as one comparison
 * row (#1652) — so the programme rows plus this one add up to the tenant total
 * instead of the comparison silently losing whoever was never assigned.
 */
export async function unassignedProgramRow(scope: AnalyticsScope, outcome: OutcomeStageKeys): Promise<CohortComparisonRow> {
  const relations = await prisma.mentorshipRelation.findMany({
    where: withinTenant({ AND: [{ cohortId: null }, PLACEMENT_RELATION_WHERE, scope.reach ?? {}], ...(scope.person ? { mentee: { is: scope.person } } : {}) }, scope.tenant),
    select: COMPARISON_RELATION_SELECT(outcome.finished),
  });
  return comparisonRow({ id: 'unassigned', name: '', term: null }, relations, outcome);
}

export async function sourceConversion(scope: AnalyticsScope) {
  const { tenant } = scope;
  const outcome = await outcomeStageKeys(scope.stageOrgId, scope.locale);
  const sources = await prisma.source.findMany({
    where: withinTenant({}, tenant),
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      users: {
        where: withinTenant(scope.person ? { AND: [attributedLeadWhere(), scope.person] } : attributedLeadWhere(), tenant),
        // The placement funnel only (#1504): a COACHING relation says nothing
        // about whether a source's leads get placed.
        select: { menteeRelations: { where: { AND: [PLACEMENT_RELATION_WHERE, scope.reach ?? {}] }, select: { pipelineStatus: true, employmentAttribution: true } } },
      },
    },
  });

  const finishedKeys = new Set(outcome.finished);
  const rows = sourceAttributionRows(
    sources.map((s) => ({
      id: s.id,
      name: s.name,
      leads: s.users.map((u) => ({ stages: u.menteeRelations.map((r) => leadStage(r, finishedKeys)) })),
    })),
    outcome.finished,
  );

  // People with no source at all, so the report accounts for everyone — the
  // untracked share is itself the answer to "how much of this do we know?".
  // "No source" means no source OF THIS TENANT: a lead whose `sourceId` points
  // at another tenant's row is counted here instead of vanishing from both
  // halves (#2570). The "outside" half is spelled per case because SQL's NOT
  // over a NULL is NULL. An `AND` of conjuncts, so neither `OR` can replace the
  // tenant fragment's.
  const outsideTenant: Prisma.SourceWhereInput | null =
    'orgId' in tenant
      ? { OR: [{ orgId: null }, { orgId: { not: tenant.orgId } }] }
      : 'OR' in tenant
        ? { AND: [{ orgId: { not: null } }, { orgId: { not: tenant.OR[0].orgId } }] }
        : null;
  const noSourceHere: Prisma.UserWhereInput = outsideTenant
    ? { OR: [{ sourceId: null }, { source: { is: outsideTenant } }] }
    : { sourceId: null };
  const unsourced = await prisma.user.count({
    where: withinTenant({ AND: [attributedLeadWhere(), noSourceHere, ...(scope.person ? [scope.person] : [])] }, tenant),
  });
  return { rows, unsourced, outcome };
}

export interface MentorWorkloadRow {
  id: string;
  fullName: string;
  active: number;
  hired: number;
}

/** Relations per mentor and how many reached the tenant's finished stage, busiest first. */
export async function mentorWorkload(scope: AnalyticsScope, outcome?: OutcomeStageKeys): Promise<MentorWorkloadRow[]> {
  const { tenant } = scope;
  const [mentors, resolved] = await Promise.all([
    prisma.user.findMany({
      where: withinTenant(scope.person ? { AND: [{ role: 'MENTOR' as const }, scope.person] } : { role: 'MENTOR' as const }, tenant),
      select: {
        id: true,
        fullName: true,
        mentorRelations: { where: withinTenant({ ...(scope.relation ?? {}) }, tenant), select: { pipelineStatus: true, kind: true, employmentAttribution: true } },
      },
    }),
    outcome ?? outcomeStageKeys(scope.stageOrgId, scope.locale),
  ]);
  const finished = new Set(resolved.finished);
  return mentors
    .map((m) => ({
      id: m.id,
      fullName: m.fullName,
      active: m.mentorRelations.length,
      // Workload counts every pairing; a hire only a placement that is ours (#1504).
      hired: m.mentorRelations.filter((r) => countsAsPlacement(r, finished)).length,
    }))
    .sort((a, b) => b.active - a.active);
}
