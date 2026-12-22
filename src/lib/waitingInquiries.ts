import type { Session } from 'next-auth';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { actorFromSession, can } from '@/lib/authz';

/**
 * Requests from the public forms nobody has answered yet (status NEW), for the
 * admin dashboard. Until now they showed only on their own list, so one that
 * missed the notification mail waited unseen. Same permission and same tenant
 * filter as that list; null when there is nothing to show.
 */
export async function waitingInquiries(session: Session | null): Promise<{ count: number; oldest: Date } | null> {
  const actor = session ? await actorFromSession(session) : null;
  if (!session || !actor || !(await can(actor, 'company.read', undefined, session))) return null;
  const where = withinTenant<Prisma.CompanyInquiryWhereInput>({ status: 'NEW' }, await tenantWhere(session));
  return withTenantScope(session, async () => {
    const r = await prisma.companyInquiry.aggregate({ where, _count: { _all: true }, _min: { createdAt: true } });
    return r._count._all > 0 && r._min.createdAt ? { count: r._count._all, oldest: r._min.createdAt } : null;
  });
}
