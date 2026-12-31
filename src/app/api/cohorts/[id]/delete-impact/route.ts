import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { programWriteGate } from '@/lib/programWriteGate';
import { requireCapability } from '@/lib/capabilityGate';
import { rulesNaming } from '@/lib/ruleReferences';
import { scheduledAnnouncementsNaming } from '@/lib/scheduledAudience';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { DELETE_IMPACT, impactOf, impactSelect } from '@/lib/deleteImpact';

// What deleting this programme would cost. Same gate as the DELETE it precedes.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (session) {
    const capGate = await requireCapability(session.user.orgId, 'mentorship');
    if (capGate) return capGate;
  }
  const g = await programWriteGate(request, session, id);
  if ('error' in g) return g.error;
  return await withTenantScope(g.session, async () => {
    const row = await prisma.cohort.findFirst({
      where: withinTenant({ id: g.program.id }, await tenantWhere(g.session)),
      select: { _count: { select: impactSelect(DELETE_IMPACT.Cohort) } },
    });
    if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const impact = impactOf(DELETE_IMPACT.Cohort, row._count);
    const orgId = await settingsOrgOf(g.session);
    const [rules, announcements] = await Promise.all([rulesNaming(orgId, { kind: 'cohort', id }), scheduledAnnouncementsNaming(orgId, 'cohortIds', id)]);
    return NextResponse.json({ impact: { name: g.program.name, cascade: impact.cascade, detach: { ...impact.detach, ...rules, ...announcements } } });
  });
}
