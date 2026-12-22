import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { authOptions } from '@/lib/auth';
import { actorFromSession, can } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { notify } from '@/lib/notify';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { PORTAL_LINKS } from '@/lib/portalLinks';

const schema = z.object({ answer: z.string().min(1).max(4000) });

// PATCH — the mentor (or admin) answers a question.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;

  return await withTenantScope(session, async () => {
  const q = await prisma.mentorQuestion.findUnique({ where: { id }, include: { relation: true } });
  // MentorQuestion has no orgId and the nested include is never scoped: a
  // question on another tenant's relation reads as not found (#2542).
  if (!q || !(await inCallerTenant(q.relation.orgId, resolveOrgId(session)))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  // "Admin" is the permission layer's answer (#1571), asked only for a non-mentor.
  const allowed =
    q.relation.mentorId === session.user.id ||
    (await (async () => {
      const actor = await actorFromSession(session);
      return !!actor && (await can(actor, 'relation.write', undefined, session));
    })());
  if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const updated = await prisma.mentorQuestion.update({
    where: { id },
    data: { answer: parsed.data.answer, answeredAt: new Date() },
  });
  const link = q.askedById === q.relation.mentorId
    ? `/mentor/mentees/${q.relation.id}`
    : q.askedById === q.relation.menteeId
      ? PORTAL_LINKS.questions
      : `/messages/${q.relation.id}`;
  await notify(q.askedById, 'question.answered', {}, link);
  return NextResponse.json({ question: updated });
  });
}
