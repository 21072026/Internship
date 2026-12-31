import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { memberReferralUrl } from '@/lib/joinLink';
import { ensureReferralCode } from '@/lib/referral';
import { requestOrigin } from '@/lib/servedHosts';

// GET — my shareable referral link, plus who has already signed up through it
// (#51). Anyone signed in has one: mentees invite their circle, mentors and
// admins use the same mechanism, and whoever arrives is credited to them.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
    const code = await ensureReferralCode(session.user.id);
    // The account vanished between rendering the page and this request.
    if (!code) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const referred = await prisma.user.findMany({
      where: { referredById: session.user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, fullName: true, role: true, isActive: true, createdAt: true },
    });
    // WORLDS (#2590): the shareable link opens the sign-up of the product THIS
    // user's account lives in (their organization's world), so what they paste
    // into a message is the address of their own product: the host they are on. Null while the member's organization has
    // no open sign-up link (docs/join-link.md): the card then does not show.
    const url = await memberReferralUrl(code, session.user.orgId ?? null, requestOrigin((name) => request.headers.get(name)));
    return NextResponse.json({ code, url, referred, count: referred.length });
  });
}
