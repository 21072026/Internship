import { NextResponse } from 'next/server';
import { adminTicketHref } from '@/lib/supportPushRule';
import type { Prisma } from '@prisma/client';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { prisma } from '@/lib/prisma';
import { LEFTOVER_ITEMS, type AccountLeftovers, type LeftoverItems } from '@/lib/accountLeftovers';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { requiredOrgTenant, tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET /api/admin/users/<id>/leftovers — what would stay with this person if the
// account were switched off now: nothing of it moves by itself. Their mentees
// or leads are not here, GET /api/users already counts them (`activeMentees`).
// `?items=1` adds the first of each kind by name, with the page that hands it over.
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
    const where = {
      meetings: { status: 'SCHEDULED', scheduledAt: ahead, relation: { is: { OR: [{ mentorId: id }, { menteeId: id }] } } } satisfies Prisma.MeetingWhereInput,
      sessions: { hostId: id, cancelledAt: null, startsAt: ahead } satisfies Prisma.ProgramEventWhereInput,
      projects: { ownerUserId: id, status: { in: ['DRAFT', 'ACTIVE'] } } satisfies Prisma.ProjectWhereInput,
      roles: { ownerId: id, status: { in: ['DRAFT', 'OPEN', 'ON_HOLD'] } } satisfies Prisma.RequisitionWhereInput,
      accounts: { accountOwnerId: id } satisfies Prisma.CompanyWhereInput,
      companyTodos: { assigneeId: id, companyId: { not: null }, done: false, archivedAt: null } satisfies Prisma.ProjectTaskWhereInput,
      tickets: { assignedAdminId: id, status: { not: 'CLOSED' } } satisfies Prisma.SupportTicketWhereInput,
    };
    const [meetings, sessions, projects, roles, accounts, companyTodos, tickets, reports, leadOwner] = await Promise.all([
      prisma.meeting.count({ where: where.meetings }),
      prisma.programEvent.count({ where: withinTenant<Prisma.ProgramEventWhereInput>(where.sessions, tenant) }),
      prisma.project.count({ where: withinTenant<Prisma.ProjectWhereInput>(where.projects, tenant) }),
      prisma.requisition.count({ where: withinTenant<Prisma.RequisitionWhereInput>(where.roles, requiredOrgTenant(tenant)) }),
      prisma.company.count({ where: withinTenant<Prisma.CompanyWhereInput>(where.accounts, tenant) }),
      prisma.projectTask.count({ where: where.companyTodos }),
      prisma.supportTicket.count({ where: where.tickets }),
      prisma.reportSubscription.count({ where: withinTenant<Prisma.ReportSubscriptionWhereInput>({ recipientUserId: id, isActive: true }, tenant) }),
      user.orgId ? resolveDefaultLeadOwner(user.orgId) : null,
    ]);
    const work: AccountLeftovers = { meetings, sessions, projects, roles, accounts, companyTodos, tickets, reports, newLeads: leadOwner?.id === id ? 1 : 0 };
    if (new URL(request.url).searchParams.get('items') !== '1') return NextResponse.json({ work });

    const take = LEFTOVER_ITEMS;
    const [m, e, p, r, c, d, s] = await Promise.all([
      prisma.meeting.findMany({ where: where.meetings, orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }], take, select: { id: true, title: true, relation: { select: { menteeId: true, mentee: { select: { fullName: true } } } } } }),
      prisma.programEvent.findMany({ where: withinTenant<Prisma.ProgramEventWhereInput>(where.sessions, tenant), orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take, select: { id: true, title: true } }),
      prisma.project.findMany({ where: withinTenant<Prisma.ProjectWhereInput>(where.projects, tenant), orderBy: [{ name: 'asc' }, { id: 'asc' }], take, select: { id: true, name: true } }),
      prisma.requisition.findMany({ where: withinTenant<Prisma.RequisitionWhereInput>(where.roles, requiredOrgTenant(tenant)), orderBy: [{ title: 'asc' }, { id: 'asc' }], take, select: { id: true, title: true } }),
      prisma.company.findMany({ where: withinTenant<Prisma.CompanyWhereInput>(where.accounts, tenant), orderBy: [{ name: 'asc' }, { id: 'asc' }], take, select: { id: true, name: true } }),
      prisma.projectTask.findMany({ where: where.companyTodos, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: { id: true, title: true, companyId: true, company: { select: { name: true } } } }),
      prisma.supportTicket.findMany({ where: where.tickets, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: { id: true, subject: true, requester: { select: { fullName: true } } } }),
    ]);
    const items: LeftoverItems = {
      meetings: m.map((x) => ({ id: x.id, name: x.relation ? `${x.title} · ${x.relation.mentee.fullName}` : x.title, href: x.relation ? `/admin/candidates/${x.relation.menteeId}` : '/admin/meetings' })),
      sessions: e.map((x) => ({ id: x.id, name: x.title, href: `/admin/events?event=${x.id}` })),
      projects: p.map((x) => ({ id: x.id, name: x.name, href: `/projects/${x.id}` })),
      roles: r.map((x) => ({ id: x.id, name: x.title, href: `/admin/requisitions/${x.id}` })),
      accounts: c.map((x) => ({ id: x.id, name: x.name, href: `/admin/companies/${x.id}` })),
      companyTodos: d.map((x) => ({ id: x.id, name: `${x.title} · ${x.company?.name ?? ''}`, href: `/admin/companies/${x.companyId}` })),
      tickets: s.map((x) => ({ id: x.id, name: x.subject || x.requester.fullName, href: adminTicketHref(x.id) })),
    };
    return NextResponse.json({ work, items });
  });
}
