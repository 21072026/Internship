// Is this ONE thing outside the caller's programmes? (#1577)
//
// The lists narrow through `scopeForRole()` / `programScopeRule.ts` and a route
// guarded by `requirePermission()` hands the rule a subject. What was left are
// the per-relation helpers (goals, minutes, agendas, weekly reports, threads,
// meetings, to-dos, documents, CVs …) whose rule reads "an admin of the tenant,
// or one of the two seats": for them a PROGRAM_ADMIN was any admin, and opened
// another programme's rows by id. Each asks this next to its ADMIN branch.
//
// False for everybody who is not a PROGRAM_ADMIN — this only ever narrows.
// The tier and the grants are read LIVE (`programGrantsFor`). It answers for
// the ADMIN branch alone: a PROGRAM_ADMIN who holds a seat in the relation is
// let in by the seat, before this is asked.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { programGrantsFor } from '@/lib/authzScope';
import { programPeopleWhere, programRelationWhere } from '@/lib/programScopeRule';

export interface ProgramViewer {
  id: string;
  role: string;
  orgId?: string | null;
}

/**
 * Does this admin only read? The LIVE tier, for the shared helpers that let an
 * admin of the tenant act on somebody else's thread or to-do list: they ask it
 * on a write. Everything else is refused before the route
 * (src/lib/readOnlyTierRule.ts). A seat of the person's own never gets here.
 */
export async function onlyReads(viewer: Pick<ProgramViewer, 'id' | 'role'>): Promise<boolean> {
  if (viewer.role !== 'ADMIN') return false;
  const row = await prisma.user.findUnique({ where: { id: viewer.id }, select: { adminLevel: true } });
  return row?.adminLevel === 'OBSERVER';
}

export type ProgramTarget =
  | { relationId: string }
  /** The relation between these people — a direct conversation has no relation of its own. */
  | { pair: readonly string[] }
  | { personId: string }
  | { projectId: string }
  /** Nothing a grant could name (an orphaned series, an unassigned row): outside every programme. */
  | null;

export async function outsideProgram(viewer: ProgramViewer, target: ProgramTarget): Promise<boolean> {
  const grants = await programGrantsFor(viewer);
  if (grants === null) return false;
  if (!target) return true;
  const reach = programRelationWhere(grants) as Prisma.MentorshipRelationWhereInput;
  const select = { id: true } as const;
  if ('relationId' in target) {
    return !(await prisma.mentorshipRelation.findFirst({ where: { AND: [{ id: target.relationId }, reach] }, select }));
  }
  if ('pair' in target) {
    const ids = [...target.pair];
    return !(await prisma.mentorshipRelation.findFirst({ where: { AND: [{ mentorId: { in: ids }, menteeId: { in: ids } }, reach] }, select }));
  }
  if ('projectId' in target) {
    // Its own project, one it is on the team of, or one a granted relation works on.
    return !(await prisma.project.findFirst({
      where: {
        id: target.projectId,
        OR: [{ relations: { some: reach } }, { ownerUserId: viewer.id }, { members: { some: { userId: viewer.id } } }],
      },
      select,
    }));
  }
  if (target.personId === viewer.id) return false;
  return !(await prisma.user.findFirst({
    where: { AND: [{ id: target.personId }, programPeopleWhere(grants) as Prisma.UserWhereInput] },
    select,
  }));
}
