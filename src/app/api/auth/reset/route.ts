import { NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rateLimit';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { findByMailedToken } from '@/lib/mailedToken';
import { checkPassword, passwordRefusal, passwordSchema } from '@/lib/password';
import { revokeAllTrustedDevices } from '@/lib/trustedDevice';
import { sendSecurityNotice } from '@/lib/securityNotices';
import {
  isPasswordLoginBlockedForUserId,
  SSO_REQUIRED_CODE,
  SSO_REQUIRED_MESSAGE,
} from '@/lib/ssoEnforcement';
import { logActivity } from '@/lib/activity';
import { logger } from '@/lib/logger';
import { consentDueFor } from '@/lib/firstUseConsent';
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';

const schema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
  /** The privacy notice, on the first use of an account somebody else opened. */
  consent: z.boolean().optional(),
});

// GET /api/auth/reset?token=... — lightweight validity check so the reset page
// can show "this link is invalid or expired" before the user types anything.
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token') || '';
  const record = await findByMailedToken(token, (stored) =>
    prisma.passwordResetToken.findUnique({ where: { token: stored }, include: { user: { select: { id: true, password: true, consentAt: true } } } }));
  const valid = !!record && !record.used && record.expiresAt > new Date();
  // Enforced SSO (#1950): a link that will be refused on submit should say so
  // on arrival, not after the user has picked a password. `valid: false` alone
  // would read as "expired" and send them round the forgot-password loop again.
  if (valid && (await isPasswordLoginBlockedForUserId(record!.userId))) {
    return NextResponse.json({ valid: false, code: SSO_REQUIRED_CODE, error: SSO_REQUIRED_MESSAGE });
  }
  // `initial`: an account somebody else opened, whose owner is here for the first time.
  return NextResponse.json({ valid, initial: valid && record!.purpose === 'SET_INITIAL', consentDue: valid && (await consentDueFor(record!.user)) });
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, 'reset', { limit: 20, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;

  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Validation failed' },
        { status: 400 }
      );
    }

    const { token, password } = parsed.data;
    const record = await findByMailedToken(token, (stored) => prisma.passwordResetToken.findUnique({ where: { token: stored } }));

    if (!record || record.used || record.expiresAt < new Date()) {
      return NextResponse.json({ error: 'This link is invalid or has expired', code: 'link_invalid' }, { status: 400 });
    }

    // Enforced SSO (#1950). Both purposes land here — a self-service RESET and
    // the SET_INITIAL link a newly created account receives — so this one check
    // closes both doors. Deliberately *before* the hash: an enforced tenant's
    // password column is never rewritten, so there is nothing to fall back to
    // if enforcement is later lifted by mistake.
    if (await isPasswordLoginBlockedForUserId(record.userId)) {
      await logActivity({
        action: 'auth.reset_sso_required',
        level: 'warning',
        actorId: record.userId,
        detail: `password ${record.purpose === 'SET_INITIAL' ? 'set' : 'reset'} refused: the organization enforces SSO`,
        request,
      });
      return NextResponse.json(
        { error: SSO_REQUIRED_MESSAGE, code: SSO_REQUIRED_CODE },
        { status: 400 }
      );
    }

    // The account's org decides the policy (#1544): the row this link was
    // minted for, never the address's other world.
    const owner = await prisma.user.findUnique({ where: { id: record.userId }, select: { id: true, orgId: true, isActive: true, email: true, password: true, consentAt: true } });
    const consentDue = !!owner && (await consentDueFor(owner));
    if (consentDue && parsed.data.consent !== true) {
      return NextResponse.json({ error: 'Consent to the privacy notice is required', code: 'consent_required' }, { status: 400 });
    }
    const verdict = await checkPassword(password, owner?.orgId);
    if (!verdict.ok) return passwordRefusal(verdict);

    const hashed = await bcrypt.hash(password, 12);

    // WORLDS (#2590): everything below is keyed by `record.userId` — the account
    // this link was MINTED for — and must stay that way. One mailbox can now hold
    // an internship account and a marketing account (same address, two rows), so
    // a step keyed by the e-mail address would change the password, revoke the
    // sessions or clear the devices of the person's OTHER product too. The
    // lockout counter is the one thing that IS shared by address on purpose
    // (`clearLockoutByEmail`, sign-in's own business — one brute-force budget
    // across a person's worlds); it is not touched from this route.
    //
    // Set the new password and consume the token atomically. Following the
    // emailed link proves ownership of the address, so it marks the email of an
    // active account verified. Not only for SET_INITIAL: that link lives 7 days,
    // and whoever came later asked for a RESET one, chose a password and was then
    // refused at sign-in as unverified. A self-registered account is inactive
    // until /api/auth/verify-email admits it, and stays that route's business.
    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: {
          password: hashed,
          // Revoke every existing session (#868). A reset is what someone does
          // when they think an account is compromised; leaving the attacker's
          // 12-hour JWT alive defeated the exercise.
          sessionsValidFrom: now,
          ...(consentDue ? { consentAt: now } : {}),
          ...(record.purpose === 'SET_INITIAL' || owner?.isActive ? { emailVerified: true } : {}),
        },
      }),
      // Consume this token and every other one outstanding for the account, so
      // a second link sitting in a mailbox can't undo the reset.
      prisma.passwordResetToken.updateMany({
        where: { userId: record.userId, used: false },
        data: { used: true },
      }),
      // The same record a registration writes: which notice, and when.
      ...(consentDue
        ? [prisma.userConsent.upsert({
            where: { userId_type: { userId: record.userId, type: 'PRIVACY_POLICY' } },
            create: { userId: record.userId, type: 'PRIVACY_POLICY', version: PRIVACY_POLICY_VERSION, grantedAt: now },
            update: { version: PRIVACY_POLICY_VERSION, grantedAt: now, revokedAt: null },
          })]
        : []),
    ]);

    // Every remembered device of the account too (#1495): a reset is a
    // "lock everyone out" action, and a long-lived device cookie that survived
    // it would hand the session straight back.
    await revokeAllTrustedDevices(record.userId);
    // The owner's copy (#1717): a reset completed by somebody who got hold of
    // the link is a password change the owner did not make.
    await sendSecurityNotice('passwordChanged', { userId: record.userId, request });

    // The address, for the page's next step: a first password signs its owner
    // straight in, a new one fills in the sign-in form. Only the answer that
    // spent the link carries it, never the check above.
    return NextResponse.json({ ok: true, email: owner?.email });
  } catch (error) {
    logger.error('Reset password error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
