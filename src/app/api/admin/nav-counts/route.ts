import { NextResponse } from 'next/server';
import { can, requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import type { Permission } from '@/lib/authzRule';
import type { VerticalCapability } from '@/lib/verticals';
import { prisma } from '@/lib/prisma';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET — the open work behind the admin menu's numbers, asked once per
// navigation. Each number is the total of the list its link opens, filtered to
// what nobody has picked up; a queue this admin may not read is left out of the
// answer rather than refused, because the menu asks on every page.
export async function GET(request: Request) {
  return withRequestScope(request, async () => {
    // The tiers that read their whole organization; the links behind the numbers are theirs only.
    const gate = await requirePermission('user.read', { request });
    if ('error' in gate) return gate.error;
    const { actor, session } = gate;

    return withTenantScope(session, async () => {
      const tenant = await tenantWhere(session);
      const queue = async (permission: Permission, capability: VerticalCapability | null, count: () => Promise<number>) => {
        if (!(await can(actor, permission, undefined, session))) return undefined;
        if (capability && (await requireCapability(session.user.orgId, capability))) return undefined;
        return count();
      };
      const [companyInquiries, support, mentorApplications, offers] = await Promise.all([
        queue('company.read', 'companies', () => prisma.companyInquiry.count({ where: withinTenant({ status: 'NEW' as const }, tenant) })),
        queue('support.read', null, () => prisma.supportTicket.count({ where: { status: 'OPEN', requester: { is: tenant } } })),
        queue('user.read', 'mentorship', () => prisma.mentorApplication.count({ where: withinTenant({ status: 'PENDING' as const }, tenant) })),
        queue('company.read', 'placements', () => prisma.offer.count({ where: withinTenant({ status: 'SENT' }, tenant) })),
      ]);
      return NextResponse.json({ counts: { companyInquiries, support, mentorApplications, offers } });
    });
  });
}
