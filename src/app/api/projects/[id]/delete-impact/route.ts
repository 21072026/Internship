import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';
import { isProjectOwner, projectInCallerTenant } from '@/lib/projectAccess';
import { DELETE_IMPACT, impactOf, impactSelect } from '@/lib/deleteImpact';

// What deleting this project would cost. Same checks as the DELETE it precedes.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'projects');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const { id } = await params;
    if (!(await projectInCallerTenant(session, id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!(await isProjectOwner(session.user, id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const row = await prisma.project.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      select: { name: true, _count: { select: impactSelect(DELETE_IMPACT.Project) } },
    });
    if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ impact: { name: row.name, ...impactOf(DELETE_IMPACT.Project, row._count) } });
  });
}
