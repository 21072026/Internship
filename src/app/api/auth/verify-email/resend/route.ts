import { NextResponse, after } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createEmailVerificationToken } from '@/lib/emailVerification';
import { findAccountsForMailedLink } from '@/lib/passwordReset';
import { worldForHeaders } from '@/lib/hostWorld';
import { sendVerificationEmail } from '@/services/emailService';
import { enforceRateLimit } from '@/lib/rateLimit';
import { withTenantScope } from '@/lib/orgContext';
import { logger } from '@/lib/logger';

// POST — re-send the verification email.
// - Authenticated: for the current user. The caller already proved who they
//   are by signing in, so there's no enumeration risk — a real send failure
//   (e.g. SMTP down) is surfaced instead of a false "sent" response (#483).
// - Public (no session): pass { email } in the body — used by the sign-in page
//   when a not-yet-verified user is locked out (e.g. their link expired). To
//   avoid leaking which emails exist, the response is always { ok: true }
//   regardless of whether the email exists or the send succeeds.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);

  if (session) {
    return await withTenantScope(session, async () => {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      // #1720: an existing account — its own `preferredLanguage` is the answer.
      select: { id: true, email: true, fullName: true, orgId: true, emailVerified: true, preferredLanguage: true },
    });
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    if (user.emailVerified) return NextResponse.json({ ok: true, alreadyVerified: true });

    const token = await createEmailVerificationToken(user.id);
    try {
      await sendVerificationEmail({ to: user.email, token, fullName: user.fullName, orgId: user.orgId, locale: user.preferredLanguage });
    } catch (e) {
      logger.error('Resend verification email failed', { error: e });
      return NextResponse.json({ error: 'Could not send the verification email. Please try again shortly.' }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
    });
  }

  // Per IP wide, because a class signs up through one school network
  // (docs/join-link.md); per address tight, which is what protects a mailbox.
  const windowMs = 15 * 60 * 1000;
  const limited = enforceRateLimit(request, 'verify-resend', { limit: 30, windowMs });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) ?? {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email) return NextResponse.json({ error: 'Email is required' }, { status: 400 });
  const limitedByEmail = enforceRateLimit(request, 'verify-resend-email', { limit: 5, windowMs, subject: email });
  if (limitedByEmail) return limitedByEmail;
  // Narrow for the same reason as the forgot route: a corrupt `Json` column must
  // not be able to break the way back in (#1150).
  //
  // WHICH ACCOUNT (#2590) — the same rule as /api/auth/forgot, and it is the same
  // helper on purpose: this public path has no session, so the HOST the sign-in
  // page was served from decides which product's account is meant, and an
  // address with no account there gets no mail — never one from the other
  // product. The response is `{ ok: true }` in every case, so none of this is
  // observable.
  const world = worldForHeaders((name) => request.headers.get(name));
  const targets = await findAccountsForMailedLink(email, world, {
    id: true,
    email: true,
    fullName: true,
    orgId: true,
    emailVerified: true,
    preferredLanguage: true,
  });
  for (const user of targets) {
    if (user.emailVerified) continue;
    const token = await createEmailVerificationToken(user.id);
    // Sent AFTER the response, like the magic link: an SMTP round-trip on the known
    // path only would be a timing oracle for "this address has an account".
    after(async () => {
      try {
        await sendVerificationEmail({ to: user.email, token, fullName: user.fullName, orgId: user.orgId, locale: user.preferredLanguage });
      } catch (e) {
        logger.error('Resend verification email failed (public path)', { error: e });
      }
    });
  }
  // Unknown email or already verified → still return ok (no enumeration).
  return NextResponse.json({ ok: true });
}
