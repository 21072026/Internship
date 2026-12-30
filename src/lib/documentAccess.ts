import { prisma } from '@/lib/prisma';
import { accessGrantingRelation } from '@/lib/retention';
import { userInCallerOrg } from '@/lib/ownerOrg';
import { outsideProgram } from '@/lib/programReach';

interface SessionUser {
  id: string;
  role: string;
  orgId?: string | null;
}

// A user's documents are accessible to the owner, an admin of the owner's org,
// or a mentor who mentors that user. (Same rule as CVs — including the
// post-mentorship access window, #854: the relation must be ACTIVE or recently
// COMPLETED.) "Any admin" used to mean any tenant's admin (#2542); an org-less
// admin or owner still passes, which is the single-tenant state. The routes
// check the org first themselves so a foreign owner reads as 404; this is the
// backstop for any caller that does not.
export async function canAccessUserDocs(user: SessionUser, ownerId: string) {
  if (user.id === ownerId) return true;
  if (user.role === 'ADMIN') return (await userInCallerOrg(ownerId, user.orgId)) && !(await outsideProgram(user, { personId: ownerId }));
  if (user.role === 'MENTOR') {
    const rel = await prisma.mentorshipRelation.findFirst({
      where: { mentorId: user.id, menteeId: ownerId, ...accessGrantingRelation() },
      select: { id: true },
    });
    return !!rel;
  }
  return false;
}

export { ALLOWED_DOC_MIME, DOCUMENT_TYPES, MAX_DOC_BYTES } from '@/lib/documentFileRule';
