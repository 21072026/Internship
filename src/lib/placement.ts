// What counts as a PLACEMENT in a number (#1504, story #1502). Client-safe: no
// Prisma import, so the routes, the reports and the unit test read one rule.
//
// Two columns from #1503 decide it, on top of the tenant's own finished stage
// set (`outcomeStageKeys()`, src/lib/pipeline.ts — that part was unified by
// #1882 and is not repeated here):
//
//   · `kind` — only a PLACEMENT relation is in the hiring funnel. A COACHING
//     relation is mentoring with no placement goal: its stage means nothing to
//     a funnel, so it leaves BOTH sides of a placement rate (the hires and the
//     relations they are divided by) and the funnel distribution itself.
//   · `employmentAttribution` — a hire is ours only when it came THROUGH_US.
//     SELF_FOUND and ALREADY_EMPLOYED are honest outcomes, but not placements.
//     NULL ("not stated", every row from before the column) counts, so the
//     numbers of an org that never touched either column do not move.
//
// Every reader that counts placements goes through `countsAsPlacement()` (in
// memory) or `PLACEMENT_RELATION_WHERE` + `OUR_HIRE_WHERE` (in SQL); a reader
// that counts relations for a placement RATE uses `PLACEMENT_RELATION_WHERE`
// for its denominator.

import type { EmploymentAttribution, RelationKind } from './placementKind';
import type { Journey } from './funnelKpi';

/** The attributions that are honest outcomes but not our placements. */
export const NOT_OUR_HIRE_ATTRIBUTIONS: readonly EmploymentAttribution[] = ['SELF_FOUND', 'ALREADY_EMPLOYED'];

/** Prisma `where` fragment: a relation in the hiring funnel. */
export const PLACEMENT_RELATION_WHERE = { kind: 'PLACEMENT' satisfies RelationKind } as const;

/** Prisma `where` fragment: a hire that is ours (attribution NULL or THROUGH_US). */
export const OUR_HIRE_WHERE = {
  OR: [{ employmentAttribution: null }, { employmentAttribution: { notIn: [...NOT_OUR_HIRE_ATTRIBUTIONS] } }],
};

/** Is this relation part of the hiring funnel at all? A NULL kind (never written) reads as PLACEMENT. */
export function isPlacementRelation(kind: string | null | undefined): boolean {
  return (kind ?? 'PLACEMENT') === 'PLACEMENT';
}

/** Is a hire with this attribution ours? NULL — not stated — is. */
export function isOurHire(attribution: string | null | undefined): boolean {
  return attribution == null || !(NOT_OUR_HIRE_ATTRIBUTIONS as readonly string[]).includes(attribution);
}

/**
 * Does this relation count as a placement? It must be in the funnel, sit on one
 * of the tenant's finished stages, and be ours.
 */
export function countsAsPlacement(
  relation: { kind?: string | null; employmentAttribution?: string | null; pipelineStatus: string },
  finishedStageKeys: ReadonlySet<string> | readonly string[],
): boolean {
  const finished = finishedStageKeys instanceof Set ? finishedStageKeys : new Set(finishedStageKeys as readonly string[]);
  return isPlacementRelation(relation.kind) && finished.has(relation.pipelineStatus) && isOurHire(relation.employmentAttribution);
}

/**
 * When a relation's hiring journey began (#1505): the moment it entered the
 * funnel, not the day the pairing was made. The two differ for a coaching pair
 * that later turned into a job search — measured from the pairing, its "time to
 * hire" counts months nobody was looking for a job. A NULL `funnelEnteredAt`
 * (every row from before #1503, and every pair created as PLACEMENT since,
 * which stamps it to the start) falls back to `startDate`: those rows were in
 * the funnel from the start, so their numbers do not move.
 *
 * Every journey builder (funnel, forecast, deal value) and the mentor's
 * average days to hired read the start through this, never `startDate` alone.
 */
export function funnelStartedAt(relation: { startDate: Date; funnelEnteredAt?: Date | null }): Date {
  return relation.funnelEnteredAt ?? relation.startDate;
}

/** One relation's own journey, before its chain is folded (the funnel and the forecast). */
export function relationJourney(r: {
  pipelineStatus: string;
  startDate: Date;
  funnelEnteredAt: Date | null;
  statusChanges: { fromStatus: string; toStatus: string; createdAt: Date }[];
}): Journey {
  return {
    // Where the journey began: the stage the first recorded move came FROM,
    // else — for a relation that never moved — where it sits now.
    startStatus: r.statusChanges[0]?.fromStatus ?? r.pipelineStatus,
    // When it entered the funnel, not when the pair was made (#1505).
    startedAt: funnelStartedAt(r).getTime(),
    changes: r.statusChanges.map((c) => ({ toStatus: c.toStatus, at: c.createdAt.getTime() })),
  };
}
