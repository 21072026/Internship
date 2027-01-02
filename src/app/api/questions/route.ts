import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { INACTIVE_RELATION_ERROR, menteeWriteClosed } from '@/lib/menteeRelation';
import { z } from 'zod';
import { getThreadIfAllowed, otherParticipant } from '@/lib/messaging';
import { notifyEvent } from '@/lib/notifications/router';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';

// GET ?relationId= — questions for a thread (participants/admin).
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return await withTenantScope(session, async () => {
    const relationId = new URL(request.url).searchParams.get('relationId') || '';
    // getThreadIfAllowed lets any ADMIN through; another tenant's relation
    // answers exactly like a missing one (#2542).
    const rel = await getThreadIfAllowed(session.user, relationId);
    if (!rel || !(await inCallerTenant(rel.orgId, resolveOrgId(session)))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const questions = await prisma.mentorQuestion.findMany({ where: { relationId }, orderBy: { createdAt: 'desc' } });
    return NextResponse.json({ questions });
  });
}

const schema = z.object({ relationId: z.string().min(1), question: z.string().min(1).max(2000) });

// POST — a participant (typically the mentee) asks a question.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  return await withTenantScope(session, async () => {
  const rel = await getThreadIfAllowed(session.user, parsed.data.relationId);
  if (!rel || !(await inCallerTenant(rel.orgId, resolveOrgId(session)))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // A finished mentorship takes no new ones (#1408) — the portal hides the form
  // on an archive, and this keeps a hand-rolled request from doing more.
  if (menteeWriteClosed(rel, session.user.id)) {
    return NextResponse.json(INACTIVE_RELATION_ERROR, { status: 409 });
  }

  const q = await prisma.mentorQuestion.create({
    data: { relationId: rel.id, askedById: session.user.id, question: parsed.data.question },
  });
  const recipient = otherParticipant(rel, session.user.id);
  if (recipient && recipient !== session.user.id) {
    const askerName = session.user.name;
    // Bell and mail: a question waits for a person, who may not open the app for days.
    const about = { orgId: rel.orgId, dedupeKey: `question-asked:${q.id}` };
    if (askerName) await notifyEvent(recipient, 'question.asked', { from: askerName, relationId: rel.id }, about);
    else await notifyEvent(recipient, 'question.askedGeneric', { relationId: rel.id }, about);
  }
  return NextResponse.json({ question: q }, { status: 201 });
  });
}
