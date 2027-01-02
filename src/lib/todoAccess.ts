import { prisma } from '@/lib/prisma';
import { inCallerTenant } from '@/lib/tenantFilter';
import { onlyReads, outsideProgram } from '@/lib/programReach';

/**
 * Whether `viewer` may read `targetId`'s to-do list or put a line on it: their
 * own, a mentor their mentees', an admin their organisation's. One rule for
 * reading (`GET /api/todos`), creating (`POST /api/todos`) and handing an
 * existing personal to-do over (`PATCH /api/project-tasks/[taskId]`).
 */
export async function mayReachTodosOf(
  viewer: { id: string; role: string },
  targetId: string,
  viewerOrgId: string | null,
  opts: { write?: boolean } = {}
): Promise<boolean> {
  if (viewer.id === targetId) return true;
  if (viewer.role === 'ADMIN') {
    // An admin reaches the people of their own tenant, not everyone's (#2542).
    // ProjectTask has no orgId — a personal to-do's tenant is its person's —
    // so the target is resolved here and a person of another tenant is refused.
    // An id that matches nobody is refused for an org-bound admin — with the
    // flag on, the scoped lookup reads another tenant's person as nobody — and
    // keeps today's answer for an org-less one.
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { orgId: true } });
    if (!target) return viewerOrgId === null;
    if (!(await inCallerTenant(target.orgId, viewerOrgId))) return false;
    // …an OBSERVER only to read their list…
    if (opts.write && (await onlyReads(viewer))) return false;
    // …and a PROGRAM_ADMIN the people of its programmes (#1577).
    return !(await outsideProgram({ ...viewer, orgId: viewerOrgId }, { personId: targetId }));
  }
  const mentorship = await prisma.mentorshipRelation.findFirst({
    where: { mentorId: viewer.id, menteeId: targetId },
    select: { id: true },
  });
  return Boolean(mentorship);
}

/** Work about a company is given to an active admin or mentor only: never a line on a mentee's or the company's own list. */
export async function isColleague(userId: string): Promise<boolean> {
  return hasActiveRole(userId, ['ADMIN', 'MENTOR']);
}

/**
 * Who the same line is given to from a list of people: colleagues, and mentees
 * where the product has them. A marketing lead has no list to read it on.
 */
export async function takesSharedTodo(userId: string, mentorship: boolean): Promise<boolean> {
  return hasActiveRole(userId, mentorship ? ['ADMIN', 'MENTOR', 'MENTEE'] : ['ADMIN', 'MENTOR']);
}

async function hasActiveRole(userId: string, roles: string[]): Promise<boolean> {
  const person = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
  return !!person?.isActive && roles.includes(person.role);
}
