import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { findByMailedToken } from '@/lib/mailedToken';
import { invitationOrgWhere } from '@/lib/inviteCreate';
import { tellReviewers } from '@/lib/accountOpened';
import { logger } from '@/lib/logger';

const schema = z.object({ token: z.string().min(1) });

// POST { token } — confirm an email address and consume the token.
export async function POST(request: Request) {
  try {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 400 });
    }

    const record = await findByMailedToken(parsed.data.token, (stored) =>
      prisma.emailVerificationToken.findUnique({
        where: { token: stored },
        include: { user: { select: { isActive: true, emailVerified: true, pendingApproval: true } } },
      })
    );
    // The same link opened twice (a second click, a mail app that opens it first)
    // is spent and refused like any other, but the page can say what is true: the
    // address IS confirmed. A link that
    // was merely replaced by a newer one is `used` too, on an account that is
    // still unverified, and stays refused below.
    if (record?.used && record.user.emailVerified) {
      return NextResponse.json(
        { error: 'This link has already been used', code: 'already_verified', pending: record.user.pendingApproval },
        { status: 400 },
      );
    }
    if (!record || record.used || record.expiresAt < new Date()) {
      return NextResponse.json({ error: 'This link is invalid or has expired' }, { status: 400 });
    }

    // Clicking the emailed link is what opens the door for an open sign-up:
    // the account was created inactive, and verifying proves the address is
    // really theirs. It admits itself here unless it is explicitly parked for
    // an admin (pendingApproval, set when `selfRegistration` is 'manual') or
    // was deactivated by an admin after having been active — neither of which
    // an email click may override.
    const before = record.user;
    const admitNow = !before.isActive && !before.emailVerified && !before.pendingApproval;

    const [user] = await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { emailVerified: true, ...(admitNow ? { isActive: true } : {}) },
        select: { id: true, fullName: true, email: true, orgId: true },
      }),
      prisma.emailVerificationToken.update({ where: { id: record.id }, data: { used: true } }),
    ]);

    // Advance the matching invitation's lifecycle to "verified" (if any invite
    // for this email hasn't been stamped yet).
    //
    // Unscoped on purpose: this route is entered with a verification token and
    // no session, so no tenant context is bound and the middleware leaves the
    // `updateMany` alone even though `InvitationToken` is registered (#1559).
    // The address is the key, and an address belongs to one person — so do not
    // "fix" this by wrapping the handler in a tenant scope; there is no tenant
    // to resolve from a mail click.
    //
    // WORLDS (#2590): "an address belongs to one person" is still true, but one
    // person can now hold an invitation for the same address in EACH world
    // (internship org and marketing org), and confirming the mailbox for the
    // account that was verified here is not a statement about the other world's
    // invitation — its own account, its own verification link. So the stamp is
    // keyed by (address, the verified account's ORGANIZATION), never the address
    // alone: this route acts on exactly the row its token was minted for. The
    // token → userId lookup above is untouched; only this side effect was
    // address-wide. Single-org deployments: every invitation is the default
    // org's, so the same rows are stamped as before.
    await prisma.invitationToken.updateMany({
      where: { email: user.email, ...(await invitationOrgWhere(user.orgId)), verifiedAt: null },
      data: { verifiedAt: new Date() },
    });

    // From now on only an admin holds this person up: tell them by mail too.
    // (The bell rang when the form was sent.)
    if (before.pendingApproval && !before.emailVerified && !before.isActive) after(() => tellReviewers(user, { mailOnly: true }));

    // `pending`: confirmed, but an admin still has to open the account, so the
    // page must not promise access.
    return NextResponse.json({ ok: true, pending: before.pendingApproval, email: user.email });
  } catch (error) {
    logger.error('Verify email error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
