// Turning an inbound enquiry into a real account (#1863).
//
// `/for-companies` captures demand, and until now that demand was re-keyed by
// hand across three screens: create the Company on /admin/companies, create a
// login for it, then come back and mark the enquiry closed. Three screens, three
// chances to stop halfway. This module is the one action that does all of it,
// and it is a library rather than a route-handler body because the ORDER of the
// steps is the whole point:
//
//   1. Refuse early, on facts retrying cannot fix — an enquiry that was already
//      converted, an address that already has an account.
//   2. Company + the login's invitation + the enquiry's stamp in ONE
//      transaction. A Company with no way to sign in to it is worse than no
//      Company: it looks done on the admin's screen and nobody can use it.
//   3. Mail, and the audit trail, AFTER the commit. An SMTP round-trip has no
//      business holding a database transaction open, and an `invite.created`
//      line for an invitation that got rolled back would be a lie in the one
//      record that has to be trustworthy.
//
// THE LOGIN IS AN INVITATION, not an account with a password. Nothing here ever
// sets a password, and nothing is ever mailed that an admin could read off their
// own screen: the invitee registers themselves through the ordinary
// `/auth/register?token=…` flow, which is also the only way a COMPANY user has
// ever been meant to be born (the CompanyInquiry model comment has said so since
// #1104). The token is emailed and NEVER returned to the caller — it is a live
// credential, and an HTTP response body means reverse-proxy logs, devtools and
// every screen share (#987, the decision recorded in docs/pii-access-lifecycle.md).
//
// The invitation carries `companyId`, so registration attaches the new user to
// the company this conversion created; without it a COMPANY account signs in to
// nothing.
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';
import type { InquiryAttribution } from '@/lib/inquiryAttribution';
import { after } from 'next/server';
import type { SimilarCompaniesRefusal } from '@/lib/companyDuplicates';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { rateLimit } from '@/lib/rateLimit';
import {
  deliverInvitation,
  invitationOrgWhere,
  logInvitationCreated,
  persistInvitation,
  type CreateInvitationInput,
} from '@/lib/inviteCreate';
import { findUserInWorld, worldOfOrg } from '@/lib/userWorld';

export interface ConvertInquiryInput {
  /** Asked after every refusal and before anything is created or mailed; left out once the admin has answered. */
  askFirst?: () => Promise<SimilarCompaniesRefusal | null>;
  inquiryId: string;
  /** The acting admin — becomes the invitation's sender and the enquiry's handler. */
  actor: { id: string; email?: string | null };
  /**
   * The tenant BOTH new rows belong to (#1557, shipped in #2234). Required and
   * non-null on purpose: a public enquiry has no org of its own, and a Company
   * or an invitation created with a NULL orgId simply vanishes the day isolation
   * is enforced. The caller resolves it from the session (falling back to the
   * default org, exactly as registration does) rather than leaving it to the
   * middleware, which only stamps when enforcement is switched on.
   */
  orgId: string;
  companyName: string;
  /**
   * Who the enquiry came from. There is nowhere to *store* a name for an account
   * that does not exist yet — the invitee types their own at registration — so
   * it becomes the invitation's private label, which is how the admin recognises
   * the row on /admin/invitations later. Never shown to the invitee.
   */
  contactFullName: string;
  email: string;
  industry?: string | null;
  size?: string | null;
  /** Language the invitation mail is written in — the admin's, per #1720. */
  locale?: string | null;
  request?: Request;
}

export type ConvertInquiryRefusal =
  | { code: 'not_found' }
  /** Already converted — names what it became so the admin can go look at it. */
  | { code: 'already_converted'; companyId: string | null; companyName: string | null }
  /** The address has an account — names its company so the admin can link instead. */
  | { code: 'email_taken'; companyId: string | null; companyName: string | null }
  /**
   * The address already has a live invitation. Not the same refusal as
   * `email_taken`: nobody has registered yet, so there is no User to point at —
   * and without this check a SECOND enquiry from the same address (or the same
   * enquiry re-sent) would sail past the user lookup and mint a second Company
   * with a second invitation to it, after which whichever token is redeemed
   * first decides which of the two duplicates the account belongs to.
   */
  | { code: 'invitation_pending'; companyId: string | null; companyName: string | null }
  // Not a no but a question: similar companies are on file (#4550).
  | SimilarCompaniesRefusal;

export type ConvertInquiryResult =
  | {
      ok: true;
      companyId: string;
      companyName: string;
      /** The invitation row's id. The TOKEN is deliberately not returned. */
      invitationId: string;
      email: string;
      /**
       * Whether the transport actually reported a delivery — not "did not throw"
       * (#1431). False means the account exists and the person it is for has not
       * been told, which is exactly the state somebody will be trying to explain
       * later, so it is surfaced to the admin and written into the audit line.
       */
      emailSent: boolean;
    }
  | { ok: false; refusal: ConvertInquiryRefusal };

/** Thrown inside the transaction to roll the Company back; never escapes. */
class AlreadyClaimedError extends Error {}

export async function convertInquiryToCompanyAccount(
  input: ConvertInquiryInput,
): Promise<ConvertInquiryResult> {
  const email = input.email.trim().toLowerCase();

  const inquiry = await prisma.companyInquiry.findUnique({
    where: { id: input.inquiryId },
    select: {
      id: true,
      orgId: true,
      convertedCompanyId: true,
      convertedCompany: { select: { id: true, name: true } },
    },
  });
  if (!inquiry) return { ok: false, refusal: { code: 'not_found' } };
  if (inquiry.convertedCompanyId) {
    return {
      ok: false,
      refusal: {
        code: 'already_converted',
        companyId: inquiry.convertedCompanyId,
        companyName: inquiry.convertedCompany?.name ?? null,
      },
    };
  }

  // An address that already signs in cannot be invited again — and the useful
  // answer is not "taken", it is WHICH company already has it, so the admin can
  // link the enquiry to that account instead of inventing a second one.
  //
  // WORLDS (#2590): "has an account" is asked in the world of the ORGANIZATION
  // this conversion provisions (`input.orgId`) — the company's login is created
  // there, so a contact whose address holds only an account in the OTHER product
  // is not "taken" (they get their own, independent login through the
  // invitation). The lookup is `findUserInWorld`, never a by-address findFirst:
  // that would pick an arbitrary world's row and could name the wrong company in
  // the refusal below.
  const existingUser = await findUserInWorld(email, await worldOfOrg(input.orgId), {
    id: true,
    company: { select: { id: true, name: true, orgId: true } },
  });
  if (existingUser) {
    // The id only where the enquiry can be linked to it: a company of this organization.
    const own = existingUser.company && (existingUser.company.orgId ?? input.orgId) === input.orgId;
    return { ok: false, refusal: { code: 'email_taken', companyId: own ? existingUser.company!.id : null, companyName: existingUser.company?.name ?? null } };
  }

  // Nor can an address that is already holding a live invitation be invited
  // again — the same rule `/api/invite` applies, for a stronger reason here:
  // there the duplicate is a second e-mail, here it would be a second COMPANY.
  // A revoked invitation (#2071) is not a live one, and neither is an expired or
  // already-used one, so withdrawing an invitation makes conversion possible
  // again exactly as it makes re-inviting possible.
  // Scoped to the provisioning organization (#2590): a live invitation for the
  // same mailbox into the other world's org is a different login for a different
  // product, and does not make this conversion a duplicate.
  const pendingInvitation = await prisma.invitationToken.findFirst({
    where: {
      email,
      ...(await invitationOrgWhere(input.orgId)),
      used: false,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { companyId: true },
  });
  if (pendingInvitation) {
    const alreadyFor = pendingInvitation.companyId
      ? await prisma.company.findUnique({ where: { id: pendingInvitation.companyId }, select: { id: true, name: true } })
      : null;
    return { ok: false, refusal: { code: 'invitation_pending', companyId: alreadyFor?.id ?? null, companyName: alreadyFor?.name ?? null } };
  }

  const similar = await input.askFirst?.();
  if (similar) return { ok: false, refusal: similar };

  const invitationInput: CreateInvitationInput = {
    actor: input.actor,
    orgId: input.orgId,
    email,
    label: input.contactFullName.trim() || null,
    role: 'COMPANY',
    locale: input.locale ?? null,
    request: input.request,
  };

  const now = new Date();
  let created: {
    companyId: string;
    companyName: string;
    invitationId: string;
    token: string;
    tokenLocale: string | null;
  };
  try {
    created = await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          orgId: input.orgId,
          name: input.companyName,
          // The person who wrote, as the self-signup below keeps them.
          contactName: input.contactFullName.trim() || null,
          contactEmail: email,
          industry: input.industry?.trim() || null,
          size: input.size?.trim() || null,
        },
        select: { id: true, name: true },
      });

      // The idempotence key, and the reason a double-click cannot produce two
      // companies: the enquiry is CLAIMED by a conditional update, so of two
      // concurrent conversions exactly one matches `convertedCompanyId: null`
      // and the loser rolls its own Company back on the way out. The pre-flight
      // read above cannot do this on its own — both requests would pass it.
      const claimed = await tx.companyInquiry.updateMany({
        where: { id: input.inquiryId, convertedCompanyId: null },
        data: {
          convertedCompanyId: company.id,
          convertedAt: now,
          // Converted IS handled: the enquiry has had its answer, and the point
          // of the list is what is still unanswered. It is never deleted, though
          // — it is the record of where this relationship came from.
          status: 'CLOSED',
          handledAt: now,
          handledById: input.actor.id,
          // A public enquiry arrives org-less. Whoever converts it is the tenant
          // that now owns the relationship; an enquiry that already had an org
          // keeps it.
          orgId: inquiry.orgId ?? input.orgId,
        },
      });
      if (claimed.count !== 1) throw new AlreadyClaimedError();

      const persisted = await persistInvitation({ ...invitationInput, companyId: company.id }, tx);

      return {
        companyId: company.id,
        companyName: company.name,
        invitationId: persisted.invitationId,
        token: persisted.token,
        tokenLocale: persisted.locale,
      };
    });
  } catch (error) {
    if (!(error instanceof AlreadyClaimedError)) throw error;
    // Lost the race. Re-read so the refusal can still name what the enquiry
    // became, which is the only thing the admin wants to know at this point.
    const winner = await prisma.companyInquiry.findUnique({
      where: { id: input.inquiryId },
      select: { convertedCompanyId: true, convertedCompany: { select: { name: true } } },
    });
    return {
      ok: false,
      refusal: {
        code: 'already_converted',
        companyId: winner?.convertedCompanyId ?? null,
        companyName: winner?.convertedCompany?.name ?? null,
      },
    };
  }

  await logInvitationCreated({ ...invitationInput, companyId: created.companyId }, created.invitationId);
  const { emailSent } = await deliverInvitation(invitationInput, {
    invitationId: created.invitationId,
    token: created.token,
    locale: created.tokenLocale,
  });
  await logActivity({
    action: 'company.inquiry.converted',
    level: 'warning',
    actorId: input.actor.id,
    actorEmail: input.actor.email ?? null,
    targetType: 'company_inquiry',
    targetId: input.inquiryId,
    detail: emailSent
      ? `${created.companyName} · invited ${email}`
      : `${created.companyName} · invitation email to ${email} failed to send`,
    request: input.request,
  });

  return {
    ok: true,
    companyId: created.companyId,
    companyName: created.companyName,
    invitationId: created.invitationId,
    email,
    emailSent,
  };
}

// ── Self-signup (#1865, docs/company-verification.md) ───────────────────────
//
// The same shape as a conversion, without the enquiry: Company + the login's
// invitation in ONE transaction, mail and audit after the commit. The company
// is created PENDING and reaches no candidate until it is verified. Nobody
// invited it, so the invitation's sender is null rather than a stand-in admin.
//
// The refusals are for the ROUTE to swallow: the public form answers the same
// "check your inbox" for a taken address as for a new one, so an anonymous
// caller cannot probe who already has an account.

export interface SelfSignupInput {
  orgId: string;
  companyName: string;
  contactFullName: string;
  email: string;
  /** The work address's domain, already checked against the free-mail list. */
  domain: string;
  industry?: string | null;
  size?: string | null;
  locale?: string | null;
  /** Campaign, referrer and host the form was sent from. */
  origin: InquiryAttribution & { receivedHost: string | null; entryPath?: string | null };
  request?: Request;
}

export type SelfSignupResult =
  | { ok: true; companyId: string; companyName: string; invitationId: string }
  | { ok: false; code: 'email_taken' | 'invitation_pending' };

export async function provisionSelfSignupCompany(input: SelfSignupInput): Promise<SelfSignupResult> {
  const email = input.email.trim().toLowerCase();
  // Asked in the world of the org being provisioned (#2590), like a conversion.
  if (await findUserInWorld(email, await worldOfOrg(input.orgId), { id: true })) return { ok: false, code: 'email_taken' };
  const pending = await prisma.invitationToken.findFirst({
    where: { email, ...(await invitationOrgWhere(input.orgId)), used: false, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, token: true, locale: true, role: true, invitedById: true, companyId: true },
  });
  if (pending) {
    await resendSelfSignupLink(pending, { orgId: input.orgId, email });
    return { ok: false, code: 'invitation_pending' };
  }

  const invitationInput: CreateInvitationInput = {
    actor: { id: null, email: null },
    orgId: input.orgId,
    email,
    label: input.contactFullName.trim() || null,
    role: 'COMPANY',
    locale: input.locale ?? null,
    request: input.request,
  };

  const created = await prisma.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: {
        orgId: input.orgId,
        name: input.companyName.trim(),
        contactName: input.contactFullName.trim() || null,
        contactEmail: email,
        industry: input.industry?.trim() || null,
        size: input.size?.trim() || null,
        // The gate (src/lib/companyVerification.ts): invisible to every
        // candidate until an admin or a domain proof clears it.
        verificationStatus: 'PENDING',
        signupDomain: input.domain,
      },
      select: { id: true, name: true },
    });
    // The record of where the relationship came from, like a converted enquiry's:
    // the campaign, and which privacy text was accepted. Nobody has to answer it,
    // so it is handled the moment it arrives (isSelfSignupRecord).
    const now = new Date();
    await tx.companyInquiry.create({
      data: {
        orgId: input.orgId,
        companyName: company.name,
        contactName: input.contactFullName.trim(),
        email,
        locale: input.locale ?? null,
        status: 'CLOSED',
        createdAt: now,
        handledAt: now,
        convertedAt: now,
        convertedCompanyId: company.id,
        consentAt: now,
        consentTextVersion: PRIVACY_POLICY_VERSION,
        ...input.origin,
      },
      select: { id: true },
    });
    const persisted = await persistInvitation({ ...invitationInput, companyId: company.id }, tx);
    return { companyId: company.id, companyName: company.name, invitationId: persisted.invitationId, token: persisted.token, tokenLocale: persisted.locale };
  });

  await logInvitationCreated({ ...invitationInput, companyId: created.companyId }, created.invitationId);
  // After the response: a slow relay is not the employer's wait, and a taken
  // address, which gets no mail, must not answer faster than a new one.
  after(async () => {
    const { emailSent } = await deliverInvitation(invitationInput, {
      invitationId: created.invitationId,
      token: created.token,
      locale: created.tokenLocale,
    });
    await logActivity({
      orgId: input.orgId,
      action: 'company.signup.self',
      actorId: null,
      actorEmail: null,
      targetType: 'company',
      targetId: created.companyId,
      detail: emailSent ? `${created.companyName} · @${input.domain}` : `${created.companyName} · @${input.domain} · invitation email failed to send`,
      request: input.request,
    });
  });
  return { ok: true, companyId: created.companyId, companyName: created.companyName, invitationId: created.invitationId };
}

/** How often one address may ask for its own sign-up link again, whoever types it in. */
const SELF_SIGNUP_RESEND = { limit: 3, windowMs: 24 * 60 * 60 * 1000 };

/**
 * The form sent a second time for an address whose link is still open: the first
 * mail was lost or deleted, so the SAME link goes out again. Only a link this
 * form made: an invitation an admin or a colleague sent is theirs to repeat.
 */
async function resendSelfSignupLink(
  pending: { id: string; token: string; locale: string | null; role: string; invitedById: string | null; companyId: string | null },
  to: { orgId: string; email: string },
): Promise<void> {
  if (pending.role !== 'COMPANY' || pending.invitedById || !pending.companyId) return;
  const company = await prisma.company.findFirst({ where: { id: pending.companyId, orgId: to.orgId }, select: { signupDomain: true } });
  if (!company?.signupDomain) return;
  if (!rateLimit(`company-signup-resend:${pending.id}`, SELF_SIGNUP_RESEND).ok) return;
  after(async () => {
    await deliverInvitation({ email: to.email, role: 'COMPANY', orgId: to.orgId }, { invitationId: pending.id, token: pending.token, locale: pending.locale });
  });
}
