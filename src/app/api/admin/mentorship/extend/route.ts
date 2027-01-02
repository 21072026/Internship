import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { extendRelation } from '@/lib/relationExtend';
import { BULK_EXTEND_MAX, MAX_EXTEND_MONTHS } from '@/lib/relationEnding';
import { logger } from '@/lib/logger';

// POST /api/admin/mentorship/extend — several pairings at once, when a programme
// runs longer. One rule and one writer per row (src/lib/relationExtend.ts): a
// pairing that may not move (ended, a day that is not later) is skipped and
// counted, so one of them never costs the others.

const schema = z.strictObject({
  ids: z.array(z.string().min(1).max(64)).min(1).max(BULK_EXTEND_MAX),
  // Neither: each by its own original length.
  months: z.number().int().min(1).max(MAX_EXTEND_MONTHS).optional(),
  until: z.string().max(10).optional(),
});

export async function POST(request: Request) {
  const gate = await requirePermission('relation.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const blocked = await requireCapability(session.user.orgId, 'mentorship');
  if (blocked) return blocked;

  return withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success || (parsed.data.months !== undefined && parsed.data.until !== undefined)) {
      return NextResponse.json({ error: 'Validation failed', code: 'invalid' }, { status: 400 });
    }
    const { ids, months, until } = parsed.data;
    const asked = new Set(ids);
    const relations = await prisma.mentorshipRelation.findMany({
      where: withinTenant({ id: { in: [...asked] } }, await tenantWhere(session)),
      select: { id: true },
    });
    let extended = 0;
    // Each row commits by itself, so what was done before an error is still reported.
    for (const { id } of relations) {
      try {
        const result = await extendRelation({ relationId: id, actorId: session.user.id, months, until });
        if (result.ok) extended += 1;
        else if (result.code === 'invalid') return NextResponse.json({ error: 'Validation failed', code: 'invalid' }, { status: 400 });
      } catch (error) {
        logger.error('Bulk extension of a pairing failed', { error });
      }
    }
    return NextResponse.json({ extended, skipped: asked.size - extended });
  });
}
