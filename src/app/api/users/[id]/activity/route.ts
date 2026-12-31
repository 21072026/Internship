import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { actorFromSession, can } from '@/lib/authz';
import { actionLabel } from '@/lib/activityLabels';
import { getServerDictionary } from '@/i18n/server';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { capRows, readListLimit } from '@/lib/listLimit';

const SHOWN = 25;

// GET — recent activity for a single user (as actor or target). Visible to the
// user themselves, any admin, or a mentor who mentors that user. Also returns
// lastActiveAt so callers can flag inactivity.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return await withTenantScope(session, async () => {
    const { id } = await params;

    let allowed = session.user.id === id;
    // "Any admin" is the permission layer's answer (#1571).
    const actor = allowed ? null : await actorFromSession(session);
    if (!allowed && actor && (await can(actor, 'activity.read', undefined, session))) {
      // "Any admin" means any admin of THIS tenant (#2542): another tenant's
      // account is a 404, the same answer as an id that does not exist.
      const inTenant = await prisma.user.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: { id: true } });
      if (!inTenant) return NextResponse.json({ error: 'User not found' }, { status: 404 });
      allowed = true;
    }
    if (!allowed && session.user.role === 'MENTOR') {
      const rel = await prisma.mentorshipRelation.findFirst({ where: { mentorId: session.user.id, menteeId: id }, select: { id: true } });
      allowed = !!rel;
    }
    if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const limit = readListLimit(request, SHOWN);
    const [found, lastActive, { t }] = await Promise.all([
      prisma.activityLog.findMany({
        where: { OR: [{ actorId: id }, { targetId: id }] },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      prisma.activityLog.findFirst({
        where: { actorId: id },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      getServerDictionary(),
    ]);
    const { rows, hasMore } = capRows(found, limit);
    const items = rows.map((r) => ({ ...r, label: actionLabel(t.activityActions, r.action) }));

    return NextResponse.json({ items, hasMore, lastActiveAt: lastActive?.createdAt ?? null });
  });
}
