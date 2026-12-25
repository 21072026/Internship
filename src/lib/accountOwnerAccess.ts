// Who may name an account's owner (#4162), asked by the route and by the two
// account pages — one answer, so a page never draws a form the route refuses.
// Server-only: an admin holding `company.write`, or the org's sales dispatcher
// (src/lib/salesDispatcher.ts); neither under impersonation. Only where the
// product has a sales surface — an internship company has no account owner.
import type { Session } from 'next-auth';
import { actorFromSession, can, dispatcherMay } from '@/lib/authz';
import { listSalesTeam } from '@/lib/leadHandoff';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';

export async function canNameAccountOwner(session: Session, companyId?: string): Promise<boolean> {
  const orgId = session.user.orgId ?? null;
  const actor = await actorFromSession(session);
  if (!actor || !orgId) return false;
  if (dispatcherMay(actor, 'company.write', orgId)) return true;
  return can(actor, 'company.write', { orgId, companyId }, session);
}

/** What CompanyDetailView needs: nothing outside a sales product, the candidates only for who may choose. */
export async function accountOwnerView(
  session: Session,
  companyId: string,
): Promise<{ candidates: { id: string; fullName: string }[] | null } | undefined> {
  const orgId = session.user.orgId;
  if (!orgId || !hasSalesSurface(session.user.role, await shellCapabilities(orgId))) return undefined;
  if (!(await canNameAccountOwner(session, companyId))) return { candidates: null };
  const team = await listSalesTeam(orgId, session.user.id);
  return { candidates: team.map(({ id, fullName }) => ({ id, fullName })) };
}
