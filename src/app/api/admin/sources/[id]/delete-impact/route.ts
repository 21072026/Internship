import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { DELETE_IMPACT, impactOf, impactSelect } from '@/lib/deleteImpact';

// What deleting this source would cost. Same gate as the DELETE it precedes.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  return await withTenantScope(session, async () => {
    const { id } = await params;
    const row = await prisma.source.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      select: { name: true, _count: { select: impactSelect(DELETE_IMPACT.Source) } },
    });
    if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ impact: { name: row.name, ...impactOf(DELETE_IMPACT.Source, row._count) } });
  });
}
