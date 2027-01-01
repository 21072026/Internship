import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { RUN_SUMMARY_SELECT } from '@/lib/rosterFeedAdmin';

// A feed's run history (#1967), newest first, paginated like /admin/activity.
// Dry runs included and marked. Another org's feed answers 404.

const PAGE_SIZE = 20;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const gate = await requirePermission('org.integrations.read', { request });
  if ('error' in gate) return gate.error;
  const refusal = await requireCapability(gate.session.user.orgId, 'mentorship');
  if (refusal) return refusal;
  const { session } = gate;
  const { id } = await params;
  const page = pageNumber(new URL(request.url).searchParams.get('page'));
  return withTenantScope(session, async () => {
    const orgId = await settingsOrgOf(session);
    const feed = await prisma.rosterFeed.findFirst({ where: { id, orgId }, select: { id: true } });
    if (!feed) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const where = { feedId: id, orgId };
    const [runs, total] = await Promise.all([
      prisma.rosterRun.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: RUN_SUMMARY_SELECT,
      }),
      prisma.rosterRun.count({ where }),
    ]);
    return NextResponse.json({ runs, total, page, pageSize: PAGE_SIZE });
  });
}
