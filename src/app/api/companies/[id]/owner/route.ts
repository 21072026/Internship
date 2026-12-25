import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { canNameAccountOwner } from '@/lib/accountOwnerAccess';
import { setAccountOwner } from '@/lib/accountOwner';
import { logActivity } from '@/lib/activity';

// Who looks after this account (#4162, src/lib/accountOwner.ts). MARKETING
// only, the caller's own org only; an admin or the sales dispatcher. The
// records at the account keep their own owners.

const bodySchema = z.object({ ownerId: z.string().min(1).max(191).nullable() });

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await salesPoolGate(session);
    if (!g.ok) return g.response;
    const { id } = await params;
    if (!(await canNameAccountOwner(session, id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid owner', code: 'invalid_owner' }, { status: 400 });
    return withTenantScope(session, async () => {
      const result = await setAccountOwner(g.orgId, id, parsed.data.ownerId);
      if (!result.ok) return NextResponse.json({ error: 'Account owner not saved', code: result.code }, { status: result.status });
      if (result.changed) {
        await logActivity({
          action: 'company.owner_change',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'company',
          targetId: id,
          detail: result.owner ? `owner=${result.owner.id}` : 'owner cleared',
          request,
        });
      }
      return NextResponse.json({ owner: result.owner });
    });
  });
}
