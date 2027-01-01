import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sessionCan } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { withoutLocation } from '@/lib/photoLocation';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { userInCallerOrg } from '@/lib/ownerOrg';

// AvatarFile carries no orgId: it is its owner's org's (#2542). A signed-in
// viewer of another org sees it only when the owner's profile is public — the
// same rule an anonymous viewer gets, which keeps /p/[userId] working — and
// otherwise gets 404. Org-less on either side keeps today's behaviour.

// GET — fetch a user's avatar. Any authenticated user may view avatars
// (they're shown across lists, sidebars and profiles).
export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const session = await getServerSession(authOptions);
  // Anonymous viewers may only see the avatar of a user with a public profile.
  if (!session) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { publicProfile: true } });
    if (!u?.publicProfile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return await withTenantScope(session, async () => {
  const avatar = await prisma.avatarFile.findUnique({
    where: { userId },
    include: { user: { select: { orgId: true, publicProfile: true } } },
  });
  if (!avatar) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (session && !avatar.user.publicProfile && !(await inCallerTenant(avatar.user.orgId, resolveOrgId(session)))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Inline is right here — the avatar is displayed in an <img>. The only thing
  // missing was a route-level nosniff (#890). Pictures stored before the upload
  // blanked the place they were taken still carry it.
  return new NextResponse(Buffer.from(withoutLocation(avatar.data)), {
    headers: {
      'Content-Type': avatar.contentType,
      'Content-Length': String(avatar.size),
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  });
}

// DELETE — remove own avatar (or admin removes anyone's).
export async function DELETE(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { userId } = await params;
  // Someone else's avatar is an admin's write — the permission layer's answer (#1571).
  if (userId !== session.user.id) {
    if (!(await sessionCan(session, 'user.write'))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  return await withTenantScope(session, async () => {
  if (!(await userInCallerOrg(userId, resolveOrgId(session)))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  await prisma.$transaction([
    prisma.avatarFile.deleteMany({ where: { userId } }),
    prisma.user.updateMany({ where: { id: userId }, data: { avatarUrl: null } }),
  ]);
  return NextResponse.json({ ok: true });
  });
}
