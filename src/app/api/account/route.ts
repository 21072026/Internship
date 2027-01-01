import { handoverRefusal } from '@/lib/mentorHandover';
import { tenantWhere } from '@/lib/tenantFilter';
import { NextResponse } from 'next/server';
import { isLastActiveOrgAdmin } from '@/lib/adminTiers';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { checkPassword, passwordRefusal, passwordSchema } from '@/lib/password';
import { logActivity } from '@/lib/activity';
import { hardDeleteUser } from '@/lib/accountErasure';
import { withTenantScope } from '@/lib/orgContext';
import { revokeAllTrustedDevices } from '@/lib/trustedDevice';
import { retireMailedSignInLinks } from '@/lib/mailedSignInLinks';
import { clearRememberCookies } from '@/lib/rememberCookie';
import { isPasswordLoginBlocked, SSO_REQUIRED_CODE, SSO_REQUIRED_MESSAGE } from '@/lib/ssoEnforcement';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { sendSecurityNotice } from '@/lib/securityNotices';
import { logger } from '@/lib/logger';

const schema = z.object({
  email: z.email().optional(),
  currentPassword: z.string().optional(),
  newPassword: passwordSchema.optional(),
});

export async function PUT(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Don't allow rotating the impersonated user's email/password while impersonating it.
    if (session.user.impersonatorId) {
      return NextResponse.json({ error: 'Cannot change account credentials while impersonating', code: 'impersonating' }, { status: 400 });
    }
    return await withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { email, currentPassword, newPassword } = parsed.data;

    const user = await prisma.user.findUnique({ where: { id: session.user.id } });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const data: { email?: string; password?: string; sessionsValidFrom?: Date } = {};
    const changingEmail = !!email && email !== user.email;

    // Changing the email or the password both require re-authentication with
    // the current password.
    if (changingEmail || newPassword) {
      if (!currentPassword || !(await bcrypt.compare(currentPassword, user.password))) {
        return NextResponse.json({ error: 'Current password is incorrect', code: 'current_password_incorrect' }, { status: 400 });
      }
    }

    if (changingEmail) {
      // "In use" means IN THIS ACCOUNT'S WORLD (#2590): the same person may
      // hold an account under this address in the other product, and that is
      // not a conflict — it is the whole point of one mailbox, two worlds. The
      // world is the one of the row being changed (its own org), never the
      // address's, so this can only ever move THIS account.
      if (await emailTakenInOrgWorld(email, user.orgId)) {
        return NextResponse.json({ error: 'Email already in use', code: 'email_taken' }, { status: 409 });
      }
      data.email = email;
    }

    if (newPassword) {
      // Enforced SSO (#1950): the fifth door. Setting a new password would put
      // a working credential back on an account whose tenant has declared that
      // none may exist — and the current-password check above proves nothing
      // about that, since the old password is exactly what enforcement retired.
      // The e-mail change beside it is left alone: it mints no session.
      if (await isPasswordLoginBlocked(user)) {
        return NextResponse.json({ error: SSO_REQUIRED_MESSAGE, code: SSO_REQUIRED_CODE }, { status: 400 });
      }
      // The org's password policy, then the breach screening (#1544).
      const verdict = await checkPassword(newPassword, user.orgId);
      if (!verdict.ok) return passwordRefusal(verdict);
      data.password = await bcrypt.hash(newPassword, 12);
      // Changing the password revokes every existing session (#868). The whole
      // point of changing it after a session is stolen is to lock the thief
      // out; before this, the old JWT stayed valid for another 12 hours and
      // only the separate "sign out of all devices" button helped — which
      // nothing in the UI told anyone to press.
      //
      // This drops the caller's own session too. That is the deliberate
      // choice: minting a replacement token here would mean "revoke all
      // sessions except the one making the request", and the request is
      // exactly what an attacker who knows the current password would send.
      data.sessionsValidFrom = new Date();
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ message: 'Nothing to update' });
    }

    await prisma.user.update({ where: { id: user.id }, data });
    // A link already mailed must not outlive the change: one in the old mailbox
    // would still open the account, and one asked for by an intruder would
    // survive the password change that was meant to shut them out.
    await retireMailedSignInLinks(user.id);
    if (data.email) {
      await logActivity({ action: 'account.email_change', level: 'warning', actorId: user.id, actorEmail: data.email, targetType: 'user', targetId: user.id, detail: `from ${user.email}` });
      // Both addresses hear about it (#1717): the old one is the only place a
      // hijacked account's real owner can still be reached.
      await sendSecurityNotice('emailChanged', { userId: user.id, request, emailChange: { from: user.email, to: data.email } });
    }
    if (data.password) {
      // Same reasoning as the mailed links above, for remembered devices
      // (#1495): a password change is what someone does to shut an intruder
      // out, so the long-lived device credentials go with the sessions.
      await revokeAllTrustedDevices(user.id);
      await logActivity({ action: 'account.password_change', level: 'warning', actorId: user.id, actorEmail: user.email });
      await sendSecurityNotice('passwordChanged', { userId: user.id, request });
    }
    const res = NextResponse.json({
      message: 'Account updated',
      emailChanged: !!data.email,
      sessionsRevoked: !!data.password,
    });
    if (data.password) clearRememberCookies(res);
    return res;
    });
  } catch (error) {
    logger.error('Account update error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE — self-service account deletion (requires the current password).
export async function DELETE(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Don't allow deleting an account while impersonating it.
    if (session.user.impersonatorId) {
      return NextResponse.json({ error: 'Cannot delete an account while impersonating it', code: 'impersonating' }, { status: 400 });
    }

    return await withTenantScope(session, async () => {
    const id = session.user.id;

    // Re-authenticate with the current password before destroying the account.
    const body = await request.json().catch(() => ({}));
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const me = await prisma.user.findUnique({ where: { id } });
    if (!me || !currentPassword || !(await bcrypt.compare(currentPassword, me.password))) {
      return NextResponse.json({ error: 'Current password is incorrect', code: 'current_password_incorrect' }, { status: 400 });
    }

    // The last remaining admin can't delete themselves. "Another admin" means
    // another PERSON (#2590): the same address holding an ADMIN account in the
    // other world is this very person, not a successor — counting it would let
    // someone who is the only admin of both products delete either one and
    // leave that product without any admin. A single-world admin has no twin,
    // so this is the same `admins <= 1` test as before.
    // And "another admin" means one OF THIS ORG (#2542): another tenant's admin
    // cannot administer this one, so counting them let the only admin of an
    // org delete themselves and leave that org with none. NULL-org admins are
    // the default org's (orgWhere). Whether this account IS an admin is a fact
    // about the row being deleted, read from it — not an authorization (#1571).
    // Since #1579 "another admin" means another ACTIVE ORG_ADMIN: an org left
    // with only observers, program admins or a switched-off account could no
    // longer administer itself. The twin of another world lives in another org,
    // so the org scope already leaves it out.
    if (me.role === 'ADMIN' && (await isLastActiveOrgAdmin(me))) {
      return NextResponse.json({ error: 'The last admin account cannot be deleted', code: 'last_admin' }, { status: 400 });
    }

    // Deleting a mentor deletes every pairing they are part of, notes, goals and
    // meetings included. The owner may do it (the account is theirs to delete at
    // any time, /delete-account) but not unawares: the first request is answered
    // with who is left behind, the second one says so (#4806).
    if (body?.acceptLosingMentees !== true) {
      const waiting = await handoverRefusal(id, await tenantWhere(session));
      if (waiting) return NextResponse.json(waiting, { status: 409 });
    }

    // Acts on exactly this one row (#2590): hardDeleteUser is keyed by user id,
    // and its address-keyed cleanup stands down while another account (the
    // other world's) still holds the address — see forgetEmailLog.
    await hardDeleteUser(id);

    await logActivity({ action: 'account.delete', level: 'warning', actorId: id, actorEmail: session.user.email ?? null });
    // The device rows went with the user (onDelete: Cascade); drop the now-dead
    // cookie too so the browser stops presenting it.
    const res = NextResponse.json({ ok: true });
    clearRememberCookies(res);
    return res;
    });
  } catch (error) {
    logger.error('Account delete error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
