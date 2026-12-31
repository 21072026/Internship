import { NextResponse } from 'next/server';
import { requireCapability } from '@/lib/capabilityGate';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { enforceRateLimit } from '@/lib/rateLimit';
import { createPasswordResetToken } from '@/lib/passwordReset';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { sendPasswordResetEmail } from '@/services/emailService';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { logActivity } from '@/lib/activity';
import { isErasedAccount, isPendingActivation, isUnusableEmail } from '@/lib/menteeAccount';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { logger } from '@/lib/logger';
import { retireMailedSignInLinks } from '@/lib/mailedSignInLinks';

const schema = z.object({ email: z.email() });

// PATCH — set the real e-mail on a mentee record and send the activation link.
//
// A mentee a mentor added by hand (or a CSV import) has no password and often a
// generated `@import.local` address, so it can never sign in and no reset mail
// can reach it. Once the mentor learns the real address this promotes the
// existing record — with its interaction log and stage history — into a real
// account, instead of the only alternatives available before (#1123): delete
// and re-create, or register a second, unrelated user.
//
// Re-sending with the address unchanged is allowed, so the same action doubles
// as "the mail never arrived, send it again".
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const gate = await requireRoleOrPermission(['MENTOR'], 'user.write', { request });
    if ('error' in gate) return gate.error;
    const { session, admin } = gate;
    // Turning a record into a login is the mentorship module, like creating one
    // by hand (POST ../route.ts): a marketing lead never signs in.
    const capGate = await requireCapability(session.user.orgId, 'mentorship');
    if (capGate) return capGate;

    // The endpoint sends mail to an address chosen by the caller, so it is
    // bounded even though the caller is authenticated.
    const limited = enforceRateLimit(request, 'mentee-activation', { limit: 20, windowMs: 15 * 60 * 1000 });
    if (limited) return limited;

    return await withTenantScope(session, async () => {
      const parsed = schema.safeParse(await request.json());
      if (!parsed.success) {
        return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
      }
      // Normalized the same way registration and sign-in normalize, so the
      // account can actually be found again afterwards.
      const email = parsed.data.email.trim().toLowerCase();
      if (isUnusableEmail(email)) {
        return NextResponse.json({ error: 'That address is a placeholder, not a real mailbox' }, { status: 400 });
      }

      const mentee = await prisma.user.findUnique({
        where: { id },
        // `preferredLanguage` for #1720: the activation mail below is written in
        // the mentee's own language when they ever chose one.
        select: { id: true, email: true, fullName: true, role: true, password: true, isActive: true, orgId: true, preferredLanguage: true },
      });
      // Another tenant's mentee answers exactly like a missing one (#2542
      // follow-up): the admin branch below re-pointed ANY user's e-mail and
      // mailed them a set-password link, whichever tenant they were in.
      if (!mentee || mentee.role !== 'MENTEE' || !(await inCallerTenant(mentee.orgId, resolveOrgId(session)))) {
        return NextResponse.json({ error: 'Mentee not found' }, { status: 404 });
      }

      // A mentor may only touch their own mentee; an admin any mentee in scope.
      if (!admin) {
        const relation = await prisma.mentorshipRelation.findFirst({
          where: { mentorId: session.user.id, menteeId: mentee.id },
          select: { id: true },
        });
        if (!relation) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      }

      // The whole point of the guard: once someone has set a password, the
      // address is *theirs*. Letting a mentor re-point it at a mailbox they
      // control, then mailing themselves a set-password link, would be account
      // takeover. Those users change their own e-mail via /api/account, which
      // re-authenticates them first.
      if (!isPendingActivation(mentee)) {
        return NextResponse.json(
          { error: 'This mentee already has a password; only they can change their e-mail', code: 'password_set' },
          { status: 409 }
        );
      }
      // Erased records keep the sentinel password but must stay erased.
      if (isErasedAccount(mentee) || !mentee.isActive) {
        return NextResponse.json({ error: 'This account is not active' }, { status: 409 });
      }

      const changingEmail = email !== mentee.email;
      if (changingEmail) {
        // Uniqueness is per WORLD of the mentee's own org (#2590): the same
        // mailbox holding an account in the other product is a different
        // person-record and must not block promoting this one.
        if (await emailTakenInOrgWorld(email, mentee.orgId)) {
          return NextResponse.json({ error: 'A user with this email already exists', code: 'email_taken' }, { status: 409 });
        }
        await prisma.user.update({ where: { id: mentee.id }, data: { email } });
        // Nothing mailed to the address that was wrong may open the account.
        await retireMailedSignInLinks(mentee.id);
      }

      const token = await createPasswordResetToken(mentee.id, 'SET_INITIAL');
      const appUrl = await appOriginForOrg(session.user.orgId); // the mentor's tenant is the mentee's (#2495)
      const setPasswordUrl = `${appUrl}/auth/reset?token=${token}`;
      let emailSent = true;
      try {
        // #1720: prefer the mentee's own stored language when they have one —
        // this row may be months old — and fall back to the mentor's, since a
        // never-activated account has never chosen anything.
        const activationLocale =
          mentee.preferredLanguage ??
          (await prisma.user.findUnique({ where: { id: session.user.id }, select: { preferredLanguage: true } }))
            ?.preferredLanguage;
        emailSent = mailIsOnItsWay(await sendPasswordResetEmail({
          to: email,
          token,
          fullName: mentee.fullName,
          purpose: 'SET_INITIAL',
          orgId: mentee.orgId,
          locale: activationLocale,
        }));
      } catch (e) {
        logger.error('Mentee activation email failed', { error: e });
        emailSent = false;
      }

      // Returning the link is what #875 removed from the *admin reset* endpoint,
      // and deliberately not the same thing: there the target is a live account
      // whose owner reads their own mailbox, so handing the token to a third
      // party is takeover. Here the record has never been an account — the same
      // link is already returned when the mentor creates a mentee with a real
      // address (POST /api/mentor/mentees) — so there is nothing to take over,
      // and the mentor needs a way through when SMTP is down.
      await logActivity({
        action: 'mentee.activation_link_sent',
        level: 'warning',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'user',
        targetId: mentee.id,
        detail: `${changingEmail ? `${mentee.email} → ${email}` : `resent to ${email}`}${emailSent ? '' : ' (email not sent)'}`,
        request,
      });

      return NextResponse.json({ ok: true, email, emailSent, setPasswordUrl });
    });
  } catch (error) {
    logger.error('Mentee activation error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
