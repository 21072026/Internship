import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { prisma } from '@/lib/prisma';
import type { AccountLeftovers } from '@/lib/accountLeftovers';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { requiredOrgTenant, tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET /api/admin/users/<id>/leftovers — what would stay with this person if the
// account were switched off now: nothing of it moves by itself. Their mentees
// or leads are not here, GET /api/users already counts them (`activeMentees`).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const user = await prisma.user.findFirst({ where: withinTenant({ id }, tenant), select: { id: true, orgId: true } });
    if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const ahead = { gt: new Date() };
    const [meetings, sessions, projects, roles, accounts, tickets, reports, leadOwner] = await Promise.all([
      prisma.meeting.count({ where: { status: 'SCHEDULED', scheduledAt: ahead, relation: { is: { mentorId: id } } } }),
      prisma.programEvent.count({ where: withinTenant<Prisma.ProgramEventWhereInput>({ hostId: id, cancelledAt: null, startsAt: ahead }, tenant) }),
      prisma.project.count({ where: withinTenant<Prisma.ProjectWhereInput>({ ownerUserId: id, status: { in: ['DRAFT', 'ACTIVE'] } }, tenant) }),
      prisma.requisition.count({ where: withinTenant<Prisma.RequisitionWhereInput>({ ownerId: id, status: { in: ['DRAFT', 'OPEN', 'ON_HOLD'] } }, requiredOrgTenant(tenant)) }),
      prisma.company.count({ where: withinTenant<Prisma.CompanyWhereInput>({ accountOwnerId: id }, tenant) }),
      prisma.supportTicket.count({ where: { assignedAdminId: id, status: { not: 'CLOSED' } } }),
      prisma.reportSubscription.count({ where: withinTenant<Prisma.ReportSubscriptionWhereInput>({ recipientUserId: id, isActive: true }, tenant) }),
      user.orgId ? resolveDefaultLeadOwner(user.orgId) : null,
    ]);
    const work: AccountLeftovers = { meetings, sessions, projects, roles, accounts, tickets, reports, newLeads: leadOwner?.id === id ? 1 : 0 };
    return NextResponse.json({ work });
  });
}
