import { NextResponse, after } from 'next/server';
import { ensureCompanyMembership } from '@/lib/companyTeam';
import { enforceQuota } from '@/lib/quota';
import { quotaError, takesAdminSeat } from '@/lib/quotaRule';
import { enforceRateLimit } from '@/lib/rateLimit';
import bcrypt from 'bcryptjs';
import { raiseRelationCreated } from '@/lib/relationCreatedEvent';
import { prisma } from '@/lib/prisma';
import { createUser } from '@/lib/userCreate';
import { defaultOrgId } from '@/lib/defaultOrg';
import { DEFAULT_VERTICAL, verticalCapabilities } from '@/lib/verticals';
import { emailTakenInOrgWorld, worldOfOrg } from '@/lib/userWorld';
import { z } from 'zod';
import { createEmailVerificationToken } from '@/lib/emailVerification';
import { sendVerificationEmail } from '@/services/emailService';
import { isLocale, locales } from '@/i18n/config';
import { checkPassword, passwordRefusal, passwordSchema } from '@/lib/password';
import { notify } from '@/lib/notify';
import { accountHref } from '@/lib/adminNoticeLinks';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';
import { hostVertical } from '@/lib/hostVertical';
import { openJoinLink } from '@/lib/joinLink';
import { resolveReferrer } from '@/lib/referral';
import { createOrGetProjectConversation } from '@/lib/conversations';
import { resolveSetting } from '@/lib/settingsResolver';
import { isValidTimeZone } from '@/lib/timezone';
import { findPossibleDuplicates } from '@/lib/duplicateDetection';
import { resolveStartStage } from '@/lib/pipelineStages';
import { stageTrialWindow } from '@/lib/trialWindow';
import { logActivity } from '@/lib/activity';
import { findActiveMentorship, lockMentees } from '@/lib/activeMentorship';
import { isOrgEnforcingSso, SSO_REQUIRED_CODE, SSO_REQUIRED_MESSAGE } from '@/lib/ssoEnforcement';
import { isBenched } from '@/lib/participantState';
import { SEATABLE_USER_ROLES } from '@/lib/groupRelations';
import { writePairSeats } from '@/lib/relationParticipants';
import { PartnerInviteError, linkPartnerAccount } from '@/lib/affiliateInvite';
import type { Prisma } from '@prisma/client';
import { carryMentorApplicationProfile } from '@/lib/approvedMentorApplication';
import { carryMentorApplicationAnswers } from '@/lib/forms/publicAnswers';
import { logger } from '@/lib/logger';
import { TEXT_LIMITS } from '@/lib/textLimits';

const registerSchema = z.object({
  token: z.string().optional(),
  // Personal referral code from /auth/register?ref=<code> (#51). Only read when
  // there is no invitation token — an invitation already names its sender.
  ref: z.string().max(64).optional(),
  // The programme's sign-up link the form was opened through (/join/<slug>).
  // Never read next to an invitation token, which names its own organization.
  join: z.string().max(100).optional(),
  email: z.string().email('Invalid email'),
  password: passwordSchema,
  fullName: z.string().trim().min(1, 'Full name is required').max(TEXT_LIMITS.userFullName),
  // Consent to the privacy notice/terms. Optional for backward compatibility;
  // when sent it must be true. `privacyVersion` records which notice version
  // was shown (GDPR Art. 7 demonstrability).
  consent: z.boolean().optional(),
  privacyVersion: z.string().max(TEXT_LIMITS.privacyVersion).optional(),
  // The IANA zone the browser was in when the account was created (#1210).
  // Recorded here so the very first emails — verification, the invitation that
  // brought them in, a meeting booked on day one — already land on the new
  // user's own clock instead of the deployment default, which is what they got
  // until they happened to open the app and TimezoneSync noticed. An invalid or
  // absent value is simply dropped: registration must never fail over this.
  timezone: z.string().max(80).optional(),
  // The UI language the form was filled in (#1720). Same reasoning as
  // `timezone` directly above: an open sign-up has no invitation to inherit a
  // language from and no stored preference yet, and it is the highest-volume
  // verification send there is — so the browser's own answer is the only
  // evidence available, and without it a German cohort gets an English mail.
  // Anything outside the app's locales is dropped by the enum, exactly like an
  // invalid zone: registration must never fail over this.
  locale: z.enum(locales).optional(),
  // The referral code an invited affiliate partner chose (#3961). Read only on
  // an AFFILIATE invitation; `linkPartnerAccount` decides whether it may still
  // change and writes it in the same guarded update as the account link.
  partnerCode: z.string().trim().max(200).optional(),
  // …and the name it shows under (#3963), on the same AFFILIATE invitation only.
  partnerName: z.string().trim().max(200).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  // A class signs up through its programme's link from one school network, so
  // that door has its own, wider bucket.
  const viaJoinLink = typeof body?.join === 'string' && !body.token;
  const limited = enforceRateLimit(request, viaJoinLink ? 'register-join' : 'register', { limit: viaJoinLink ? 60 : 15, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;

  try {
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    const { token, password, fullName } = parsed.data;
    // A MARKETING host is invitation-only (#2501): there is no marketing
    // self-serve sign-up, and a token-less registration here would mint a
    // MENTEE in the internship default org. Refuse before any DB work. This is
    // the one authz-adjacent use of the host-resolved vertical the TRUST NOTE in
    // src/lib/hostVertical.ts permits: a forged host can only refuse the
    // forger's own request. Anything with cross-user weight must not follow it.
    if (!token && (await hostVertical()) === 'MARKETING') {
      return NextResponse.json(
        { error: 'Registration on this product is by invitation only', code: 'invitation_required' },
        { status: 403 },
      );
    }
    // Normalize email (trim + lowercase) so the account is looked up
    // consistently everywhere afterwards (sign-in, forgot-password) — a
    // casing/whitespace difference otherwise creates a "can't find my account"
    // dead-end and silent forgot-password no-ops.
    const email = parsed.data.email.trim().toLowerCase();

    // If consent was explicitly provided, it must be affirmative.
    if (parsed.data.consent === false) {
      return NextResponse.json({ error: 'Consent to the privacy notice is required' }, { status: 400 });
    }

    // With a token: validate the invitation and use its role.
    // Without a token: open self-registration creates a MENTEE (#589) — mentees
    // are the self-serve intake; mentors/companies/sources arrive by invitation.
    // Same safety net as before: unverified email + inactive until admin approval.
    let role: 'ADMIN' | 'MENTOR' | 'MENTEE' | 'COMPANY' | 'SOURCE' | 'AFFILIATE' = 'MENTEE';
    // Set from the invitation (its sender) or from a referral code, and written
    // onto the new account so "who brought this person in" is answerable later.
    let referredById: string | null = null;
    let invitedOrgId: string | null = null;
    // The address the invitation itself named, if any — null for an email-less
    // shareable link, which is what separates "proven address" from "typed in".
    let invitationEmail: string | null = null;
    // The language the invitation mail was written in (#1720). Carried onto the
    // new account so the app, and the verification mail that follows seconds
    // later, keep speaking the language the invitee was first addressed in —
    // instead of dropping them into English the moment they register.
    let invitationLocale: string | null = null;
    // The company an invited COMPANY user belongs to (#1863). A COMPANY account
    // without it signs in to nothing — every company-side screen reads
    // `User.companyId` — and the invitee has no way to supply it, so it rides on
    // the invitation from the moment the conversion minted it.
    let invitedCompanyId: string | null = null;
    // The seat a teammate invitation carries (#1870); null for a company's first login.
    let invitedSeatRole: string | null = null;
    let invitedSeatBy: string | null = null;
    // The affiliate partner an invited AFFILIATE account is linked to (#3117).
    let invitedPartnerId: string | null = null;
    let autoLink: { mentorId?: string | null; menteeId?: string | null; projectId?: string | null } = {};

    if (token) {
      // BY TOKEN, unauthenticated, with NO tenant context bound — and it has to
      // stay that way. `InvitationToken` is registered in TENANT_MODELS since
      // #1559, so a wrapped route's lookup would be narrowed to the caller's
      // org; a registrant has no session and therefore no org, which is exactly
      // the "no context ⇒ do not scope" case the middleware early-returns on.
      // The token is the only thing the invitee holds, and the row's own `orgId`
      // (read below into `invitedOrgId`) is what assigns them their tenant. Do
      // not "fix" this by wrapping the handler: the invitation would become
      // unusable to the person it was sent to.
      const invitation = await prisma.invitationToken.findUnique({ where: { token } });
      // An invitation of the OTHER world is no invitation on this host: an
      // action stays in the world it was started in (docs/worlds.md), and
      // accepting it would mint the other product's account — and fire its
      // notifications and mails — from here. Answered exactly like an unknown
      // token, before its used/expired state can be read, so this host learns
      // nothing about the other product. Permitted host use #3 in the TRUST
      // NOTE of src/lib/hostVertical.ts.
      if (!invitation || (await worldOfOrg(invitation.orgId)) !== (await hostVertical())) {
        return NextResponse.json({ error: 'Invalid invitation token', code: 'invitation_invalid' }, { status: 400 });
      }
      if (invitation.used) {
        return NextResponse.json({ error: 'Invitation token has already been used', code: 'invitation_invalid' }, { status: 400 });
      }
      if (invitation.expiresAt < new Date()) {
        return NextResponse.json({ error: 'Invitation token has expired', code: 'invitation_invalid' }, { status: 400 });
      }
      // Revoked (#2071). Hiding a withdrawn invitation from the admin board
      // would leave the link live for whoever already has it, so the refusal
      // lives on the consumption path — right beside `used` and `expiresAt`.
      if (invitation.revokedAt) {
        return NextResponse.json({ error: 'Invitation token has been revoked', code: 'invitation_invalid' }, { status: 400 });
      }
      // A named invitation is bound to its address; an email-less shareable link
      // (#670) has none to match, so the registrant's own address is taken as
      // given — and written back onto the invitation further down, so the row
      // still ends up naming who used it.
      if (invitation.email && invitation.email.toLowerCase() !== email.toLowerCase()) {
        return NextResponse.json({ error: 'Email does not match the invitation', code: 'email_mismatch' }, { status: 400 });
      }
      // A partner of the affiliate programme joins only through the programme's
      // own invitation (src/lib/affiliateInvite.ts): addressed to the partner's
      // contact (so the mailbox is proven) and naming the partner the account is
      // linked to. Anything else carrying the role creates no account.
      if (invitation.role === 'AFFILIATE' && (!invitation.partnerId || !invitation.email)) {
        return NextResponse.json({ error: 'This invitation cannot create an account', code: 'invitation_invalid' }, { status: 400 });
      }
      invitedPartnerId = invitation.role === 'AFFILIATE' ? invitation.partnerId : null;
      invitationEmail = invitation.email;
      role = invitation.role;
      referredById = invitation.invitedById;
      invitedOrgId = invitation.orgId;
      invitationLocale = isLocale(invitation.locale) ? invitation.locale : null;
      invitedCompanyId = invitation.companyId;
      invitedSeatRole = invitation.role === 'COMPANY' ? invitation.companySeatRole : null;
      invitedSeatBy = invitation.invitedById;
      // A COMPANY invitation without a company that still exists cannot make a
      // usable account: every company-side screen reads `User.companyId`, and
      // `User.companyId` has a foreign key — so a pointer to a company an admin
      // has since deleted from /admin/companies would fail this insert with a
      // constraint error the invitee can do nothing about. Refuse it here, in
      // the invitation's own language of refusals, so they are told to ask for a
      // new invitation instead of hitting a 500.
      if (invitation.role === 'COMPANY') {
        const company = invitedCompanyId
          ? await prisma.company.findUnique({ where: { id: invitedCompanyId }, select: { id: true } })
          : null;
        if (!company) {
          return NextResponse.json(
            { error: 'This invitation is no longer valid — ask for a new one', code: 'invitation_invalid' },
            { status: 400 }
          );
        }
      }
      autoLink = { mentorId: invitation.mentorId, menteeId: invitation.menteeId, projectId: invitation.projectId };
    } else if (parsed.data.join !== undefined) {
      // The organization is the link's, and only while the link is open: asked
      // again here because the form may have been opened before it was closed.
      const programme = await openJoinLink(parsed.data.join);
      if (!programme) return NextResponse.json({ error: 'This sign-up link is closed', code: 'join_closed' }, { status: 403 });
      invitedOrgId = programme.orgId;
      const referrer = await resolveReferrer(parsed.data.ref, await worldOfOrg(programme.orgId));
      if (referrer?.isActive && referrer.orgId === programme.orgId) referredById = referrer.id;
    } else {
      // An open registration may still carry a referral link.
      // WORLDS (#2590): an open registration lands in the DEFAULT org, so only a
      // referrer of that org's world counts. Referral codes are globally unique;
      // without the world a marketing user's code pasted here would stamp
      // `referredById` with a person of the other product's tenant.
      // …and of that very org: a member of another one is no referrer here.
      const home = await defaultOrgId();
      const referrer = await resolveReferrer(parsed.data.ref, await worldOfOrg(home));
      if (referrer?.isActive && (referrer.orgId ?? home) === home) referredById = referrer.id;
    }

    // Assign the tenant at creation time (#1272): invited users inherit the
    // inviter's org (carried on the InvitationToken), everyone else gets the
    // default org — the same one the deploy backfill would assign. Without
    // this, fail-closed org scoping (#1227) 403s an invited COMPANY user's
    // portal until the next deploy runs the backfill.
    // (Resolved before the duplicate check below, which needs it: #2590.)
    const orgId = invitedOrgId ?? (await defaultOrgId());

    // "An account with this email already exists" means IN THE WORLD OF THE
    // ACCOUNT BEING CREATED (#2590), i.e. the vertical of `orgId` — the
    // invitation's organization, else the default org. One mailbox may hold an
    // internship account AND a marketing account (two rows, two tenants); an
    // invitation into the marketing org for an address that already has an
    // internship account is therefore NOT a duplicate: it creates a second,
    // independent row (its own password, its own data) in the marketing org.
    // This is safe for the other row — nothing here reads or writes it — and
    // sound for the invitee, because the invitation is what proves they control
    // the mailbox. Token-less sign-up is unchanged in effect: it lands in the
    // default org, so it is a duplicate exactly when the INTERNSHIP world already
    // has the address. A single-world deployment gets the same 409 as before.
    if (await emailTakenInOrgWorld(email, orgId)) {
      return NextResponse.json({ error: 'An account with this email already exists', code: 'email_taken' }, { status: 409 });
    }

    // Accepting an ADMIN invitation takes an admin seat (#1752): refused when
    // the org is already at its plan's band. ADMIN only — a MENTOR or MENTEE
    // acceptance is the free core and is never checked or counted. The open
    // invitation itself is not counted here (it is the seat being taken).
    if (takesAdminSeat(role)) {
      const seats = await enforceQuota(orgId, 'ADMIN_SEATS');
      if (!seats.allowed) return NextResponse.json(quotaError(seats), { status: 403 });
    }

    // The org's password policy, then the breach screening (#1544) — the one

    // entry point every new-password path calls (src/lib/password.ts).

    const verdict = await checkPassword(password, orgId);

    if (!verdict.ok) return passwordRefusal(verdict);


    const hashedPassword = await bcrypt.hash(password, 12);

    // An invitation *addressed to someone* proves the email belongs to the
    // registrant — it only reached them because they read that mailbox — so
    // those accounts are verified immediately. An email-less shareable link
    // (#670) proves nothing about whatever address gets typed into the form, so
    // it follows the self-registration path: created unverified, with a
    // verification link on its way. The account is still active either way; the
    // inviter vouched for the person, not for the mailbox.
    const emailVerified = !!token && !!invitationEmail;
    // Open (token-less) self-registration is created inactive, but the gate it
    // waits behind depends on the `selfRegistration` setting: 'auto' (default)
    // lets the account in as soon as the emailed link is clicked — the front
    // door is open to anyone — while 'manual' parks it for an admin. Invited
    // users (proven email + chosen role) are active right away.
    const pending = !token && (await resolveSetting('selfRegistration', { orgId })) === 'manual';
    const selfRegistered = !token;

    const timezone = isValidTimeZone(parsed.data.timezone) ? parsed.data.timezone : null;

    // Enforced SSO (#1950). Registration sets a password, so it is a door: an
    // invitation into an enforced tenant would otherwise mint a credential the
    // tenant has declared must not exist. The account is not created at all —
    // its user arrives through the IdP, which JIT-provisions them
    // (`provisionSsoUser`). Checked against the org, not the user: the account
    // being created cannot hold a break-glass exemption yet, and an admin
    // granting one to an account that does not exist is not a flow.
    if (await isOrgEnforcingSso(orgId)) {
      return NextResponse.json({ error: SSO_REQUIRED_MESSAGE, code: SSO_REQUIRED_CODE }, { status: 400 });
    }

    const userData = {
      data: { email, password: hashedPassword, fullName, role, skills: [], emailVerified, isActive: !selfRegistered, pendingApproval: pending, consentAt: new Date(), referredById, timezone, orgId, preferredLanguage: invitationLocale ?? parsed.data.locale ?? null, companyId: role === 'COMPANY' ? invitedCompanyId : null },
      select: { id: true, email: true, fullName: true, role: true, createdAt: true, orgId: true },
    } satisfies Prisma.UserCreateArgs;
    let user: Prisma.UserGetPayload<{ select: typeof userData.select }>;
    if (invitedPartnerId) {
      // The account and its partner link are one write: a partner that was
      // linked, suspended or removed since the invitation leaves no account behind.
      const partnerId = invitedPartnerId;
      try {
        user = await prisma.$transaction(async (tx) => {
          const created = await createUser(tx, userData, { source: selfRegistered ? 'register' : 'invite' });
          await linkPartnerAccount(tx, { orgId, partnerId, userId: created.id, code: parsed.data.partnerCode || null, displayName: parsed.data.partnerName || null });
          return created;
        });
      } catch (e) {
        // The chosen code is refused with its own code, so the form can say why
        // and let the person pick another — the invitation is still good.
        if (e instanceof PartnerInviteError && (e.code === 'code_taken' || e.code === 'code_invalid' || e.code === 'code_locked' || e.code === 'name_invalid')) {
          return NextResponse.json({ error: 'The referral code or name cannot be used', code: e.code }, { status: e.code === 'code_invalid' || e.code === 'name_invalid' ? 400 : 409 });
        }
        if (e instanceof PartnerInviteError) {
          return NextResponse.json({ error: 'This invitation is no longer valid — ask for a new one', code: 'invitation_invalid' }, { status: 400 });
        }
        throw e;
      }
    } else {
      user = await createUser(prisma, userData, { source: selfRegistered ? 'register' : 'invite' });
    }
    // A COMPANY login gets its seat at the company (#1870): the role the
    // teammate invitation named, or OWNER for the company's first login.
    if (user.role === 'COMPANY' && invitedCompanyId && orgId) {
      await ensureCompanyMembership({ orgId, companyId: invitedCompanyId, userId: user.id, seatRole: invitedSeatRole, invitedById: invitedSeatRole ? invitedSeatBy : null });
    }
    // A mentor arriving through an approved application's invitation brings the
    // answers they gave on it (#1803). Nothing to do for anyone else.
    // Its skills and capacity too, only for the mailbox the application named.
    if (user.role === 'MENTOR') {
      if (invitationEmail) {
        await carryMentorApplicationProfile(user).catch((error) => logger.error('Mentor application profile not carried', { error }));
      }
      await carryMentorApplicationAnswers(user);
    }

    // Record which privacy-notice version was accepted, so consent is auditable
    // and re-consent can be requested when the notice changes (GDPR Art. 7).
    await prisma.userConsent.create({
      data: {
        userId: user.id,
        type: 'PRIVACY_POLICY',
        version: parsed.data.privacyVersion ?? PRIVACY_POLICY_VERSION,
        grantedAt: new Date(),
      },
    });

    if (token) {
      // Advance the invitation lifecycle: registered now, and (since invited
      // users are verified immediately) verified at the same moment. openedAt is
      // backfilled in case the "opened" ping never landed (e.g. token pasted
      // manually instead of clicking the emailed link).
      const now = new Date();
      await prisma.invitationToken.update({
        where: { token },
        data: {
          used: true,
          registeredAt: now,
          verifiedAt: emailVerified ? now : undefined,
          // An email-less link learns its address here — from then on the
          // inviter's list shows who actually walked through it, and the
          // verify-email hook can find the row to stamp.
          ...(invitationEmail ? {} : { email }),
        },
      });
      // Backfill openedAt if the "opened" ping never landed (e.g. the token was
      // pasted manually instead of clicking the emailed link).
      await prisma.invitationToken.updateMany({
        where: { token, openedAt: null },
        data: { openedAt: now },
      });

      // "Click the link and you are connected" (#51): the invitation carries the
      // counterpart, so the mentorship (and the project membership) exist before
      // the invitee ever reaches their dashboard. Best-effort — a failure here
      // must not undo a valid registration, the account is already usable.
      try {
        const mentorId = role === 'MENTEE' ? autoLink.mentorId : null;
        const menteeId = role === 'MENTOR' ? autoLink.menteeId : null;
        const pair = mentorId
          ? { mentorId, menteeId: user.id }
          : menteeId
            ? { mentorId: user.id, menteeId }
            : null;
        // The invitation may be days old: whoever it names can have been
        // deactivated, erased, benched or given another role since. Then
        // nobody is connected, and the admins hear that somebody is waiting.
        const counterpartId = mentorId ?? menteeId;
        const counterpart = counterpartId
          ? await prisma.user.findUnique({ where: { id: counterpartId }, select: { orgId: true, role: true, isActive: true, participantState: true } })
          : null;
        const available =
          !!counterpart?.isActive &&
          (!counterpart.orgId || counterpart.orgId === user.orgId) &&
          SEATABLE_USER_ROLES.includes(counterpart.role) &&
          !(mentorId && isBenched(counterpart));
        if (pair && !available) {
          await logActivity({
            action: 'mentorship.autolink_skipped',
            level: 'warning',
            actorId: user.id,
            targetType: 'user',
            targetId: pair.menteeId,
            detail: `the person named in the invitation is not available (${counterpartId})`,
          });
          await Promise.all(
            (await tenantAdminIds(user.orgId)).map((id) => notify(id, 'mentorship.autoLinkUnavailable', { name: user.fullName }, `/admin/candidates/${pair.menteeId}`))
          );
        } else if (pair) {
          // The worst back door (#419), and two bugs in one line: the lookup
          // here used to match the (mentorId, menteeId) PAIR with NO status
          // filter. So (a) inviting a MENTOR pre-linked to an EXISTING mentee
          // who meanwhile acquired a mentor created a SECOND ACTIVE relation —
          // silently, and it notified the mentee — the very operation POST
          // /api/mentorship answers 409 to; and (b) re-inviting on a CLOSED
          // pair matched the completed row, created nothing, and still told the
          // counterpart "you are now connected".
          //
          // Only the mentee side can conflict: when the registrant IS the
          // mentee their row is seconds old. Refusing cannot be an HTTP code
          // here — the registration itself is valid and the account is already
          // usable — so the refusal is an ActivityLog entry plus an admin
          // notification, and above all NO "connected" message to either side.
          //
          // The invitation auto-link creates a real relation, so it starts on
          // the tenant's own first on-path stage too (#1634), with the trial
          // window if that stage is TRIAL_ACTIVE (#2551).
          const pipelineStatus = await resolveStartStage(user.orgId);
          const trialWindow = await stageTrialWindow({ orgId: user.orgId, toStage: pipelineStatus, enteredAt: new Date() });
          const { active, connectedId } = await prisma.$transaction(async (tx) => {
            await lockMentees(tx, [pair.menteeId]);
            const existing = await findActiveMentorship(tx, pair.menteeId);
            // A COMPLETED relation for this exact pair means the two have
            // already been through a mentorship together. Still not recreated —
            // resurrecting a finished mentorship would re-open its `completedAt`
            // window (#854) — but the bug being fixed is the notification: the
            // counterpart used to be told "you are now connected" for a link
            // that created nothing at all.
            const closed = existing ? null : await tx.mentorshipRelation.findFirst({ where: { ...pair, status: 'COMPLETED' }, select: { id: true } });
            if (existing || closed) return { active: existing, connectedId: null };
            const relation = await tx.mentorshipRelation.create({
              data: {
                ...pair,
                orgId: user.orgId,
                pipelineStatus,
                // Placement by default; it enters the funnel now (#1503).
                funnelEnteredAt: new Date(),
                ...trialWindow,
              },
            });
            await writePairSeats(tx, relation);
            return { active: null, connectedId: relation.id };
          });
          if (active && active.mentorId !== pair.mentorId) {
            await logActivity({
              action: 'mentorship.autolink_skipped',
              level: 'warning',
              actorId: user.id,
              targetType: 'user',
              targetId: pair.menteeId,
              detail: `already mentored by ${active.mentorId} (relation ${active.id})`,
            });
            // The registrant's own org's admins only (#2542): the refusal is
            // about a relation in that tenant.
            const adminIds = await tenantAdminIds(user.orgId);
            await Promise.all(
              adminIds.map((id) =>
                notify(id, 'mentorship.autoLinkSkipped', { name: user.fullName }, `/admin/candidates/${pair.menteeId}`)
              )
            );
          } else if (connectedId) {
            await raiseRelationCreated({ relationId: connectedId, orgId: user.orgId, mentorId: pair.mentorId, menteeId: pair.menteeId, actorId: user.id });
            await notify(
              counterpartId!,
              'mentorship.connected',
              { name: user.fullName },
              role === 'MENTEE' ? '/mentor/mentees' : '/portal'
            );
          }
          // `active && active.mentorId === pair.mentorId` falls through
          // deliberately: the mentorship is already live, so there is nothing
          // to create and nothing to announce.
        }
        if (autoLink.projectId) {
          await prisma.projectMember.upsert({
            where: { projectId_userId: { projectId: autoLink.projectId, userId: user.id } },
            update: {},
            create: {
              projectId: autoLink.projectId,
              userId: user.id,
              role: role === 'MENTEE' ? 'MENTEE' : 'MENTOR',
              functionalRole: role === 'MENTEE' ? 'DEVELOPER' : null,
            },
          });
          await createOrGetProjectConversation(autoLink.projectId);
        }
      } catch (e) {
        logger.error('Invitation auto-link failed', { error: e });
      }

      // Email-less link: the address is unproven, so it gets the same
      // confirmation mail an open sign-up gets. Non-blocking — the account is
      // already active, verification only settles the mailbox.
      if (!emailVerified) {
        const verifyToken = await createEmailVerificationToken(user.id);
        // After the response: a slow relay is not the wait of the person registering.
        after(async () => {
          try {
            // WORLDS (#2590): an email-less link can invite into the MARKETING
            // org, and this mail's button must open that product, not the
            // internship one — the mail builder derives the link from the
            // account's org. Handed over ONLY for a non-default world so an
            // ordinary internship registration keeps the exact mail it always got
            // (no org means the product-default brand, which a default org that
            // carries its own brand name would otherwise change).
            const mailOrgId = (await worldOfOrg(user.orgId)) === DEFAULT_VERTICAL ? undefined : user.orgId;
            await sendVerificationEmail({ to: user.email, token: verifyToken, fullName: user.fullName, orgId: mailOrgId, locale: invitationLocale });
          } catch (e) {
            logger.error('Verification email failed', { error: e });
          }
        });
      }
    } else {
      const verifyToken = await createEmailVerificationToken(user.id);
      // After the response: a slow relay is not the wait of the person registering.
      after(async () => {
        try {
          // Open self-registration: no invitation and no stored preference yet,
          // so the language the form was filled in is the only signal there is
          // (#1720). Absent (an API client, an old cached page) it still falls
          // back to the deployment default.
          // Through a programme's link the mail is that programme's: `invitedOrgId`.
          await sendVerificationEmail({ to: user.email, token: verifyToken, fullName: user.fullName, orgId: invitedOrgId ?? undefined, locale: parsed.data.locale });
        } catch (e) {
          logger.error('Verification email failed', { error: e });
        }
      });
      // Let admins know someone signed up. Under 'manual' they have to act;
      // under 'auto' it is an FYI — the account admits itself once verified.
      // Only the admins of the org the account landed in (#2542) — the
      // query used to have no org filter, so every tenant's admins were told
      // about every other tenant's sign-ups.
      const adminIds = await tenantAdminIds(user.orgId);
      const accountLink = pending
        ? '/admin/users?view=WAITING'
        : accountHref(user, { mentorship: verticalCapabilities(await worldOfOrg(user.orgId)).includes('mentorship') });
      await Promise.all(
        adminIds.map((id) =>
          notify(id, pending ? 'signup.pendingApproval' : 'signup.new', { name: user.fullName }, accountLink)
        )
      );
    }

    // Duplicate post-check (#841): fire-and-forget — the registration already
    // succeeded, admins just get a heads-up to review /admin/duplicates.
    // Never surfaced in the public response.
    if (role === 'MENTEE') {
      void (async () => {
        const matches = await findPossibleDuplicates({
          orgId: user.orgId,
          excludeId: user.id,
          fullName,
          email,
        });
        if (matches.length === 0) return;
        const adminIds = await tenantAdminIds(user.orgId);
        await Promise.all(adminIds.map((id) => notify(id, 'duplicate.suspected', { name: fullName }, '/admin/duplicates')));
      })().catch((e) => logger.error('Duplicate post-check failed', { error: e }));
    }

    return NextResponse.json({ user, emailVerified, pending, selfRegistered }, { status: 201 });
  } catch (error) {
    logger.error('Register error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
