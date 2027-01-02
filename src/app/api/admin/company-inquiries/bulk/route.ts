import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// POST /api/admin/company-inquiries/bulk — several requests to one status: a run
// of spam is closed in one step. Same rule per row as the single PATCH: only a
// request still in the status the list showed moves, each with its own entry.

const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;
const schema = z.strictObject({
  ids: z.array(z.string().min(1).max(64)).min(1).max(500),
  status: z.enum(STATUSES),
  expectedStatus: z.enum(STATUSES),
});

export async function POST(request: Request) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  const { ids, status, expectedStatus } = parsed.data;

  return await withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const found = await prisma.companyInquiry.findMany({
      where: withinTenant({ id: { in: ids }, status: expectedStatus }, tenant),
      select: { id: true },
    });
    const changed: string[] = [];
    for (const { id } of found) {
      const { count } = await prisma.companyInquiry.updateMany({
        where: withinTenant({ id, status: expectedStatus }, tenant),
        data: { status, handledAt: status === 'NEW' ? null : new Date(), handledById: status === 'NEW' ? null : session.user.id },
      });
      if (count === 0) continue;
      changed.push(id);
      await logActivity({
        action: 'company_inquiry.status',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'company_inquiry',
        targetId: id,
        detail: `${expectedStatus} -> ${status}`,
      });
    }
    return NextResponse.json({ changed });
  });
}
