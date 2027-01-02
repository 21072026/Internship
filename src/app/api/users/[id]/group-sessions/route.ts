import { NextResponse } from 'next/server';
import { requireRoleOrPermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { notedPerson } from '@/lib/personNotes';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET: the group sessions (#1856) one person signed up for and whether they came,
// newest first, for that person's page. An admin within their reach, a mentor for
// their own mentee; anybody else's id is a 404. Drafts and cancelled sessions, and
// a place the person gave back in time, say nothing about them and stay out.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'user.read', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const person =
      session.user.role === 'MENTOR'
        ? await prisma.mentorshipRelation.findFirst({ where: { mentorId: session.user.id, menteeId: id }, select: { id: true } })
        : await notedPerson(session, id, grants);
    if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const sessions = await prisma.programEvent.findMany({
      where: withinTenant(
        {
          publishedAt: { not: null },
          cancelledAt: null,
          registrations: { some: { userId: id, OR: [{ state: { not: 'CANCELLED' } }, { attendance: { not: null } }] } },
        },
        await tenantWhere(session),
      ),
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      select: { id: true, title: true, startsAt: true, durationMinutes: true, registrations: { where: { userId: id }, select: { state: true, attendance: true } } },
    });
    return NextResponse.json({
      sessions: sessions.map(({ registrations: [own], ...s }) => ({ ...s, state: own.state, attendance: own.attendance })),
    });
  });
}
