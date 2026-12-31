import { NextResponse, after } from 'next/server';
import { enforceRateLimit } from '@/lib/rateLimit';
import { z } from 'zod';
import { createPasswordResetToken, findAccountsForMailedLink } from '@/lib/passwordReset';
import { sendPasswordResetEmail } from '@/services/emailService';
import { isPasswordLoginBlocked } from '@/lib/ssoEnforcement';
import { worldForHeaders } from '@/lib/hostWorld';
import { isPendingActivation } from '@/lib/menteeAccount';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { logger } from '@/lib/logger';

const schema = z.object({ email: z.email() });

// Only the four fields the reset mail needs (plus the two the SSO gate reads).
// This route is the escape hatch when sign-in fails, so it must not share
// sign-in's failure modes: reading the whole row means reading its `Json`
// columns, and one invalid value there makes the read throw — inside a
// try/catch that answers a generic "ok: true", so the reset silently never
// arrives and looks like an SMTP problem (#1150). No Json column may ever be
// added here (scripts/check-auth-reads.mjs).
// #1720: the mail goes to an existing account, so its own stored language
// decides. Deliberately not Accept-Language — this endpoint answers
// identically for an address that does not exist, so the person filling in
// the form is not necessarily the account holder.
const RESET_TARGET_SELECT = {
  id: true,
  email: true,
  fullName: true,
  orgId: true,
  ssoExempt: true,
  password: true,
  preferredLanguage: true,
} as const;

// Always responds 200 with the same body whether or not the email exists, so
// the endpoint can't be used to enumerate registered accounts.
export async function POST(request: Request) {
  const limited = enforceRateLimit(request, 'forgot', { limit: 5, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;

  try {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid email' }, { status: 400 });
    }

    // Normalize (trim + lowercase) so a casing/whitespace difference from what
    // was stored at registration can't silently miss the account — which would
    // otherwise show "email sent" while no reset mail is ever dispatched.
    const email = parsed.data.email.trim().toLowerCase();
    // WHICH ACCOUNT (#2590). An address can now be an internship account and a
    // marketing account at once, and this form has no session to say which: the
    // host it was served from decides (the URL you are on is the product you are
    // in). An address with no account in that world gets no mail: the action
    // stays in the world it was started in, so the marketing product never
    // sends an Internship CRM reset (or the reverse). The response below is the same
    // either way, so none of it is observable to the requester.
    const world = worldForHeaders((name) => request.headers.get(name));
    const targets = await findAccountsForMailedLink(email, world, RESET_TARGET_SELECT);
    for (const user of targets) {
      // Enforced SSO (#1950): the reset endpoint refuses to complete for this
      // tenant, so mailing the link would only hand someone a dead end. Skipped
      // silently — the response below is identical either way, which is the whole
      // point of this endpoint and must not become an enumeration oracle here.
      if (await isPasswordLoginBlocked(user)) continue;
      // A sales lead is a record, not an account, and must not become one here.
      if (isPendingActivation(user) && !(await shellCapabilities(user.orgId)).includes('mentorship')) continue;
      const token = await createPasswordResetToken(user.id, 'RESET');
      // Sent AFTER the response, like the magic link: an SMTP round-trip on the known
      // path only would be a timing oracle for "this address has an account".
      after(async () => {
        try {
          // `orgId` points the mail's brand and link at this account's product,
          // which is — by the lookup above — the product of the host it was asked on.
          await sendPasswordResetEmail({
            to: user.email,
            token,
            fullName: user.fullName,
            orgId: user.orgId,
            locale: user.preferredLanguage,
          });
        } catch (e) {
          logger.error('Password reset email failed', { error: e });
        }
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error('Forgot password error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
