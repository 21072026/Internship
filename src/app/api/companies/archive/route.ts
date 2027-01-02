import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { logAdminChange } from '@/lib/activity';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { requiredOrgTenant, tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { COMPANY_BATCH_MAX } from '@/lib/companyBatch';
import { OPEN_POSITION_STATUS } from '@/lib/openPositions';

// Several companies into the archive, or back out: the list after a trade fair
// or an old import. The rule of PUT /api/companies/[id] `{ archived }` holds for
// each one: a company with an open role stays, and the answer counts it. A
// company of another tenant is skipped like one that does not exist.

const bodySchema = z.object({
  companyIds: z.array(z.string().min(1).max(191)).min(1).max(COMPANY_BATCH_MAX),
  archived: z.boolean(),
});

export async function PUT(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('company.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { companyIds, archived } = parsed.data;
    return withTenantScope(session, async () => {
      const tenant = await tenantWhere(session);
      const companies = await prisma.company.findMany({
        where: withinTenant({ id: { in: companyIds }, archivedAt: archived ? null : { not: null } }, tenant),
        select: { id: true, name: true },
      });
      const open = archived
        ? await prisma.requisition.findMany({
            where: withinTenant({ companyId: { in: companies.map((c) => c.id) }, status: OPEN_POSITION_STATUS }, requiredOrgTenant(tenant)),
            select: { companyId: true },
            distinct: ['companyId'],
          })
        : [];
      const hiring = new Set(open.map((r) => r.companyId));
      const move = companies.filter((c) => !hiring.has(c.id));
      if (move.length > 0) {
        await prisma.company.updateMany({
          where: withinTenant({ id: { in: move.map((c) => c.id) } }, tenant),
          data: { archivedAt: archived ? new Date() : null },
        });
      }
      // One entry per company, so each one's own history says who did it.
      for (const c of move) await logAdminChange(session, request, 'company.update', { type: 'Company', id: c.id }, c.name);
      return NextResponse.json({ changed: move.map((c) => c.id), openRoles: hiring.size });
    });
  });
}
