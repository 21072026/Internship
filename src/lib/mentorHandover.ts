// Who would be left behind when a mentor (rep) goes (#4795, #4806). Server-only.
//
// Deleting an account deletes every relation it is part of, and with it the notes,
// goals and meetings of the people it looked after; a person turned back into a
// mentee can no longer open them. So both ask here first and are refused while
// somebody still has them as their mentor. Handing over is one step on
// `/admin/candidates?owner=<id>`, which lists the same people by the same rule.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';

/** The live relations these mentors look after: an active pair with an active account. */
export function lookedAfterWhere(mentorIds: readonly string[]): Prisma.MentorshipRelationWhereInput {
  return { mentorId: { in: [...mentorIds] }, status: 'ACTIVE', mentee: { isActive: true, role: 'MENTEE' } };
}

/** The refusal body, or null when nobody is left behind. */
export async function handoverRefusal(userId: string, tenant: TenantWhere) {
  const activeMentees = await prisma.mentorshipRelation.count({ where: withinTenant(lookedAfterWhere([userId]), tenant) });
  return activeMentees > 0
    ? { error: 'This person still looks after active mentees — hand them over first', code: 'active_mentees', activeMentees }
    : null;
}
