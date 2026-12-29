import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { orderedPair } from '@/lib/duplicateDetection';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

const bodySchema = z.object({ aId: z.string().min(1), bId: z.string().min(1) }).refine((p) => p.aId !== p.bId);

// POST — these two are different people: the scan stops offering the pair (#4331).
// DELETE — take that back. Nothing about either record changes.
async function handle(request: Request, dismiss: boolean) {
  const gate = await requirePermission('user.merge', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return withTenantScope(session, async () => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const [aId, bId] = orderedPair(parsed.data.aId, parsed.data.bId);
    const tenant = await tenantWhere(session);
    const found = await prisma.user.count({ where: withinTenant({ id: { in: [aId, bId] }, role: 'MENTEE' as const }, tenant) });
    if (found !== 2) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const pair = { kind: 'USER', aId, bId };
    if (dismiss) {
      await prisma.duplicateDismissal.upsert({
        where: { kind_aId_bId: pair },
        create: { ...pair, orgId: resolveOrgId(session), dismissedById: session.user.id },
        update: {},
      });
    } else {
      await prisma.duplicateDismissal.deleteMany({ where: withinTenant(pair, tenant) });
    }
    await logActivity({
      action: dismiss ? 'duplicate.dismissed' : 'duplicate.restored',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'user',
      targetId: aId,
      detail: `pair with ${bId}`,
      request,
    });
    return NextResponse.json({ ok: true });
  });
}

export async function POST(request: Request) {
  return handle(request, true);
}

export async function DELETE(request: Request) {
  return handle(request, false);
}
