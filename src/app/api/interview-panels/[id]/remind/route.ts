import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { logActivity } from '@/lib/activity';
import { sessionCan } from '@/lib/authz';
import { NOT_CALLED_OFF } from '@/lib/panelsToDecide';
import { canRemindPanel } from '@/lib/interviewPanel';
import { notifyEvent } from '@/lib/notifications/router';

// POST — ask the interviewers whose scorecard is missing to hand it in. Until
// now the only way out of a waiting panel was to close it without them. The
// panel owner or an admin may do it; each person hears of a panel at most once
// a day. The notice never names the candidate: under blind review (#819) it is
// read before the scores are given.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const isAdmin = await sessionCan(session, 'company.write');

  return await withTenantScope(session, async () => {
    const { id } = await params;
    const panel = await prisma.interviewPanel.findFirst({
      where: withinTenant({ id, ...NOT_CALLED_OFF }, await tenantWhere(session)),
      select: {
        id: true, orgId: true, closedAt: true, scheduledAt: true, subjectId: true, createdById: true,
        members: { select: { userId: true } },
        scorecards: { where: { submittedAt: { not: null } }, select: { authorId: true } },
      },
    });
    if (!panel) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!isAdmin && panel.createdById !== session.user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const scored = new Set(panel.scorecards.map((s) => s.authorId));
    // Not the person who asks: they are looking at their own form.
    const missing = panel.members.map((m) => m.userId).filter((userId) => !scored.has(userId) && userId !== session.user.id);
    const now = new Date();
    if (!canRemindPanel({ closedAt: panel.closedAt, scheduledAt: panel.scheduledAt, missing: missing.length }, now)) return NextResponse.json({ reminded: 0 });

    const people = await prisma.user.findMany({ where: withinTenant({ id: { in: missing }, isActive: true }, await tenantWhere(session)), select: { id: true } });
    let reminded = 0;
    for (const person of people) {
      const sent = await notifyEvent(person.id, 'interview.scoreMissing', { panelId: panel.id }, {
        orgId: panel.orgId,
        dedupeKey: `panel-score:${panel.id}:${now.toISOString().slice(0, 10)}`,
      });
      if (sent.sent + sent.queued > 0) reminded += 1;
    }
    await logActivity({
      action: 'interview_panel.reminded',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'interviewPanel',
      targetId: panel.id,
      detail: `subject=${panel.subjectId}`,
      request,
    });
    return NextResponse.json({ reminded });
  });
}
