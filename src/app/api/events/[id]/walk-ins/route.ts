import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { requireCapability } from '@/lib/capabilityGate';
import { attendanceOpen, canManageEvent } from '@/lib/groupEventRule';
import { eventActor, recordWalkIn, visibleEventsWhere, walkInPeople } from '@/lib/groupEvents';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';
import { withRequestScope } from '@/lib/requestContext';

// People who came to a group session without having signed up, for its host or
// an admin once attendance is open.
//   GET  — who may be added
//   POST { userId } — record that they were there
type Params = { params: Promise<{ id: string }> };
const bodySchema = z.object({ userId: z.string().min(1).max(64) });

async function atTheDoor(request: Request, { params }: Params, answer: (event: Parameters<typeof walkInPeople>[0], actor: Awaited<ReturnType<typeof eventActor>>) => Promise<Response>) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const orgId = resolveOrgId(session);
    const capGate = await requireCapability(orgId, 'mentorship');
    if (capGate) return capGate;
    const actor = await eventActor(session.user, orgId);
    const { id } = await params;
    return withTenantScope(session, async () => {
      const where = await visibleEventsWhere(actor);
      const event = where
        ? await prisma.programEvent.findFirst({
            where: { AND: [where, { id }] },
            select: { id: true, orgId: true, audience: true, hostId: true, programId: true, startsAt: true, durationMinutes: true, publishedAt: true, cancelledAt: true },
          })
        : null;
      if (!event || !canManageEvent(actor, event)) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
      if (!attendanceOpen(event, new Date())) return NextResponse.json({ error: 'Attendance opens when the session starts', code: 'attendance_not_open' }, { status: 409 });
      return answer(event, actor);
    });
  });
}

export async function GET(request: Request, context: Params) {
  return atTheDoor(request, context, async (event, actor) => NextResponse.json({ people: await walkInPeople(event, actor) }));
}

export async function POST(request: Request, context: Params) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', code: 'validation_failed' }, { status: 400 });
  const { userId } = parsed.data;
  return atTheDoor(request, context, async (event, actor) => {
    if (!(await walkInPeople(event, actor)).some((p) => p.id === userId)) return NextResponse.json({ error: 'This session is not open to them', code: 'not_in_audience' }, { status: 404 });
    await recordWalkIn(event.id, userId, actor.userId);
    return NextResponse.json({ userId, attendance: 'ATTENDED' }, { status: 201 });
  });
}
