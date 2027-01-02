import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { canNameAccountOwner } from '@/lib/accountOwnerAccess';
import { setAccountOwners } from '@/lib/accountOwner';
import { COMPANY_BATCH_MAX } from '@/lib/companyBatch';
import { logActivity } from '@/lib/activity';

// One owner for several accounts: somebody left the team, or an import brought
// accounts nobody looks after yet. The same people and the same rules as
// PUT /api/companies/[id]/owner. An account of another org is skipped like one
// that does not exist.

const bodySchema = z.object({
  companyIds: z.array(z.string().min(1).max(191)).min(1).max(COMPANY_BATCH_MAX),
  ownerId: z.string().min(1).max(191).nullable(),
});

export async function PUT(request: Request) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await salesPoolGate(session);
    if (!g.ok) return g.response;
    if (!(await canNameAccountOwner(session))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    return withTenantScope(session, async () => {
      const result = await setAccountOwners(g.orgId, parsed.data.companyIds, parsed.data.ownerId);
      if (!result.ok) return NextResponse.json({ error: 'Account owner not saved', code: result.code }, { status: 400 });
      // One entry per account, so each account's own history says who changed it.
      for (const id of result.changed) {
        await logActivity({
          action: 'company.owner_change',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'company',
          targetId: id,
          detail: result.ownerId ? `owner=${result.ownerId}` : 'owner cleared',
          request,
        });
      }
      return NextResponse.json({ updated: result.changed.length });
    });
  });
}
