import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { getServerSession, type Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sessionCan } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { sendInvitationEmail } from '@/services/emailService';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { logger } from '@/lib/logger';

// Admins manage every invitation; everyone else only the ones they sent — the
// same split the GET list uses, now that mentors can invite from their own page
// (#670) and need to extend or cancel their own links.
//
// Both handlers address the row by id — an id an admin of ANY tenant could
// guess or be handed — so the lookup is narrowed to the caller's own tenant BY
// HAND (`tenantWhere`, src/lib/tenantFilter.ts): `withTenantScope` (#1559) is a
// passthrough with MT_ENFORCE_ISOLATION off, which is every deployment, and
// `mayManage` does not look at the tenant. A foreign invitation therefore reads as
// "not found" (404) instead of being resent, extended or cancelled. A missing
// one reads the same, so the answer says nothing about another tenant's ids.
// "Admin" is the permission layer's `org.invite` (#1571), asked only for an
// invitation the caller did not send.
const mayManage = async (session: Session, invite: { invitedById: string | null }) => {
  if (invite.invitedById === session.user.id) return true;
  return await sessionCan(session, 'org.invite');
};

// POST — resend an invitation. Re-emails the link; if the token has expired it
// is extended by 7 days. Used (accepted) invitations cannot be resent. For an
// email-less link (#670) there is nothing to re-email, so this is purely "give
// me another week" — the refreshed URL comes back in the response either way.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
    const { id } = await params;

    const invite = await prisma.invitationToken.findFirst({ where: withinTenant({ id }, await tenantWhere(session)) });
    if (!invite) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!(await mayManage(session, invite))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    if (invite.used) return NextResponse.json({ error: 'This invitation was already accepted' }, { status: 409 });
    // A revoked invitation (#2071) is unusable: extending its expiry or re-mailing
    // its link would hand out a token registration is going to refuse.
    if (invite.revokedAt) return NextResponse.json({ error: 'This invitation was revoked' }, { status: 409 });
    // A partner's invitation (#3117) is resent only from the partner screen,
    // behind `affiliate.write`: this route answers any ADMIN tier with the live
    // register link, and that link opens an account that receives payouts.
    if (invite.role === 'AFFILIATE') {
      return NextResponse.json({ code: 'partner_invitation', error: 'Resend this invitation from the partner screen' }, { status: 409 });
    }

    // Refresh the expiry so a resent invite is always valid for another week.
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);
    await prisma.invitationToken.update({ where: { id }, data: { expiresAt } });

    const appUrl = await appOriginForOrg(invite.orgId); // the invited tenant's host (#2495)
    const registerUrl = `${appUrl}/auth/register?token=${invite.token}`;
    let emailSent = false;
    if (invite.email) {
      try {
        // Same single source of truth as POST /api/invite (#1431), and the same
        // language as the FIRST mail (#1720): the choice was stored on the row at
        // creation time precisely so a resend — often by a different admin than
        // the inviter — does not switch language mid-conversation.
        emailSent = mailIsOnItsWay(await sendInvitationEmail({
          to: invite.email,
          token: invite.token,
          role: invite.role,
          orgId: invite.orgId ?? resolveOrgId(session), // the invitation, not the resender, decides the product (#2590)
          locale: invite.locale,
        }));
      } catch (e) {
        logger.error('Resend invitation email failed (token still valid)', { error: e });
      }
    }
    await logAdminChange(session, _request, 'invite.resend', { type: 'InvitationToken', id });
    return NextResponse.json({ ok: true, registerUrl, emailSent });
  });
}

// DELETE — cancel a pending invitation.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
    const { id } = await params;
    const invite = await prisma.invitationToken.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      select: { invitedById: true },
    });
    if (!invite) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!(await mayManage(session, invite))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    const { count } = await prisma.invitationToken.deleteMany({ where: { id } });
    if (count > 0) await logAdminChange(session, _request, 'invite.delete', { type: 'InvitationToken', id });
    return NextResponse.json({ ok: true });
  });
}
