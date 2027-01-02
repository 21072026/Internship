import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { programWriteGate } from '@/lib/programWriteGate';
import { requireCapability } from '@/lib/capabilityGate';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { pairAttentionWhere } from '@/lib/quietNow';
import { CERTIFICATE_MISSING_FILTER } from '@/lib/certificateTemplates';
import { EVALUATION_DUE_FILTER } from '@/lib/evaluationDueRule';

// What is still open in a programme somebody is about to archive. Each number is
// counted by the rule of the mentorship list it opens; same gate as the archiving.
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
    const [tenant, orgId] = await Promise.all([tenantWhere(g.session), settingsOrgOf(g.session)]);
    const count = (where: object) => prisma.mentorshipRelation.count({ where: withinTenant({ AND: [{ cohortId: g.program.id }, where] }, tenant) });
    const waiting = async (filter: string) => {
      const where = await pairAttentionWhere(filter, orgId);
      return where ? count(where) : 0;
    };
    const [running, evaluationsDue, certificatesMissing] = await Promise.all([
      count({ status: 'ACTIVE' as const }),
      waiting(EVALUATION_DUE_FILTER),
      waiting(CERTIFICATE_MISSING_FILTER),
    ]);
    return NextResponse.json({ running, evaluationsDue, certificatesMissing });
  });
}
