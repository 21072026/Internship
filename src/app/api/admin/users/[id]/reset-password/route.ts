import { NextResponse } from 'next/server';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';
import { createPasswordResetToken } from '@/lib/passwordReset';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { sendPasswordResetEmail } from '@/services/emailService';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { logActivity } from '@/lib/activity';
import { notify } from '@/lib/notify';
import { isPasswordLoginBlocked, SSO_REQUIRED_CODE, SSO_REQUIRED_MESSAGE } from '@/lib/ssoEnforcement';
import { requirePermission } from '@/lib/authz';
import { logger } from '@/lib/logger';

// POST — admin triggers a password reset for any non-admin user: issues a
// single-use reset token and emails the user a link.
//
// The link used to come back in the response body so an admin could pass it on
// by hand when mail failed (#875). That made account takeover possible without
// any access to the target's mailbox, and put a live credential into reverse
// proxy logs, browser devtools and any screen-share. The response now reports
// only whether the mail went out; recovering from a mail failure is a mail
// problem, not a reason to hand the token to a third party.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.reset_password', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
  const { id } = await params;
  // Same tenant only (#2542): another tenant's account is a 404, flag or no flag.
  const user = await prisma.user.findFirst({ where: withinTenant({ id }, await tenantWhere(session)) });
  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  // Same rule as impersonation (`/api/admin/impersonate`): one admin must not
  // be able to take over another admin's account. Resetting a peer's password
  // is exactly that, one step removed. An admin who has genuinely lost access
  // uses the normal forgot-password flow with their own mailbox.
  if (user.role === 'ADMIN' && user.id !== session.user.id) {
    return NextResponse.json(
      { error: 'Cannot reset another admin\'s password' },
      { status: 400 }
    );
  }

  // Enforced SSO (#1950). The reset endpoint would refuse the link anyway, so
  // this is not the security boundary — it is the honest answer, given to the
  // one person who can act on it. An admin who sends a reset and hears nothing
  // will conclude that mail is broken; telling them the tenant has switched
  // password sign-in off points them at the IdP instead.
  if (await isPasswordLoginBlocked(user)) {
    return NextResponse.json(
      { error: SSO_REQUIRED_MESSAGE, code: SSO_REQUIRED_CODE },
      { status: 400 }
    );
  }

  const token = await createPasswordResetToken(user.id, 'RESET');
  // Derived from what the transport actually reported, not from "did not
  // throw" (#1431): sendEmail returns normally on the demo-mode and
  // no-SMTP paths, and reading that silence as success is what told an admin
  // an account was reachable when nobody could sign in to it.
  let emailSent = true;
  try {
    // #1720: an existing account, so the mail is written in the language that
    // account chose — not the admin's, and not the browser's.
    emailSent =
      mailIsOnItsWay(await sendPasswordResetEmail({
        to: user.email,
        token,
        fullName: user.fullName,
        orgId: user.orgId,
        locale: user.preferredLanguage,
      }));
  } catch (e) {
    logger.error('Admin reset email failed', { error: e });
    emailSent = false;
  }

  await prisma.auditLog.create({
    data: { actorId: session.user.id, action: 'ADMIN_RESET_PASSWORD', targetId: user.id, orgId: resolveOrgId(session) },
  });
  await logActivity({
    action: 'admin.reset_password',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'user',
    targetId: user.id,
    detail: emailSent ? undefined : 'reset email failed to send',
    request,
  });
  // Transparency, mirroring impersonation: the account owner hears about it.
  await notify(user.id, 'security.passwordResetStarted', {});

  return NextResponse.json({ ok: true, emailSent });
  });
}
