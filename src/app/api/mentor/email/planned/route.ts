import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRoleOrPermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { plannedContent, plannedPairs } from '@/lib/plannedEmail';

// GET — the e-mails to mentees that are planned and not finished: a mentor's
// own, an administrator's whole organization, the next one first.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'mail.write', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const rows = await prisma.plannedEmail.findMany({
      where: { orgId: resolveOrgId(session) ?? (await defaultOrgId()), ...(admin ? {} : { senderId: session.user.id }) },
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take: 100,
      select: { id: true, scheduledAt: true, pairs: true, content: true, position: true, failedAs: true, sender: { select: { id: true, fullName: true } } },
    });
    return NextResponse.json({
      planned: rows.map((row) => ({
        id: row.id,
        scheduledAt: row.scheduledAt,
        recipients: plannedPairs(row.pairs).length,
        done: row.position,
        failed: !!row.failedAs,
        sender: row.sender,
        content: plannedContent(row.content),
      })),
    });
  });
}
