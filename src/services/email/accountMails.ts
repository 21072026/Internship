import { type Dictionary, getDictionary } from '@/i18n/dictionaries';
import { emailDictionary } from '@/i18n/emailDictionary';
import { prisma } from '@/lib/prisma';
import { RESET_TOKEN_TTL_MS } from '@/lib/passwordReset';
import type { MailLane } from '@/lib/mailDeliveryRule';
import { notifyEvent } from '@/lib/notifications/router';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { appUrlFor, appUrlForRecipient } from './links';
import { resolveLocale, emailBrand, brandHeader, ctaBlock, dateLocale } from './layout';
import { sendEmail } from './send';

type InvitationCopy = Dictionary['notifications']['invitationEmail'];

// The sentence around the role, as three pieces so the role can be bolded
// without HTML entering the dictionary — and so a locale that opens the
// sentence with {role} (Turkish does) still renders correctly. An unknown role
// string (nothing else can reach this today) prints as-is rather than as an
// empty gap in the sentence.
export function invitationBody(I: InvitationCopy, role: string, inviter?: string) {
  const roleLabel = I.roles[role as keyof typeof I.roles] ?? role;
  const [bodyBefore, bodyAfter = ''] = (inviter ? I.bodyBy : I.body).split('{role}').map((part) => part.replace('{inviter}', () => inviter ?? ''));
  return { roleLabel, bodyBefore, bodyAfter };
}

/**
 * A name fit for a mail to somebody who does not know us: one short line, and
 * nothing a mail client would turn into a link. Anything else is left out, and
 * the invitation reads as it did without it.
 */
export function mailableName(name: string | null | undefined): string {
  const clean = (name ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > 0 && clean.length <= 80 && !/[/@<>{}]|www\.|\w\.\w{2,}/i.test(clean) ? clean : '';
}

/** Who sent the invitation, and the company it opens: both are on its row (older rows may lack them). */
export async function invitationSender(token: string): Promise<{ inviter: string; company: string; selfSignup: boolean }> {
  const row = await prisma.invitationToken.findUnique({
    where: { token },
    select: { role: true, companyId: true, invitedById: true, invitedBy: { select: { fullName: true } } },
  });
  const company = row?.role === 'COMPANY' && row.companyId
    ? await prisma.company.findUnique({ where: { id: row.companyId }, select: { name: true } })
    : null;
  return { inviter: mailableName(row?.invitedBy?.fullName), company: mailableName(company?.name), selfSignup: !!company && !row?.invitedById };
}

// LOCALE (#1720): `locale` is REQUIRED thinking, not an optional nicety — the
// invitee is the one recipient in this whole file who provably has no stored
// preference, because they have no account at all. Reading Accept-Language is
// not an option either: half these sends come from a bulk paste or a resend
// long after the admin's browser is gone.
//
// So the language is a decision the inviting admin makes, captured on the
// InvitationToken at creation time (`InvitationToken.locale`, chosen in the
// invite form and defaulting to the inviter's own UI language) and replayed
// from that column on every resend, so the second mail matches the first. The
// caller passes that column through; when it is null — a pre-#1720 row, a
// seeder/system invite — resolveLocale() falls back to the deployment default.
export async function sendInvitationEmail({
  to,
  lane,
  ...invitation
}: InvitationMail & {
  to: string;
  /** A lower lane for a bulk run (#2951); omitted, the invitation's own. */
  lane?: MailLane;
}) {
  const mail = await renderInvitation(invitation);
  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId: invitation.orgId,
    fromName: mail.fromName,
    category: 'invitation',
    lane,
    // An essential group, so there is no footer to translate here — but the
    // locale is passed anyway, so this send behaves like every other one if the
    // taxonomy ever moves it.
    locale: mail.locale,
    subject: mail.subject,
    html: mail.html,
  });
}

interface InvitationMail {
  token: string;
  role: string;
  orgId?: string | null;
  /** The inviter's choice, stored on InvitationToken.locale. */
  locale?: string | null;
}

/** `endsOn` makes it the reminder (src/lib/jobs/invitationReminders.ts). */
export async function renderInvitation({ token, role, orgId, locale, endsOn }: InvitationMail & { endsOn?: Date }) {
  // WORLDS (#2590): the invitation opens the product of the organization that is
  // inviting — the invited person may already hold an account in the OTHER
  // product under this very address, and accepting here creates the second,
  // independent one. INTERNSHIP (or no org): the origin it always had.
  const registerUrl = `${await appUrlFor(orgId)}/auth/register?token=${token}`;
  // In the inviting tenant's own vocabulary (#2558) and, when the org wrote
  // one, its own wording (#3399): the renderer reads emailDictionary() for the
  // recipient's org and the template editor's row; the token link is drawn
  // there and cannot be templated away.
  const { renderNotificationEmail } = await import('@/lib/notifications/emailRender');
  const { selfSignup, ...sender } = await invitationSender(token);
  return renderNotificationEmail({ eventKey: 'account.invitation', locale: resolveLocale(locale), orgId, params: { role, ...sender }, actionUrl: registerUrl, bespokeOnly: selfSignup, endsOn });
}

// LOCALE (#1720): a password reset is always for an EXISTING account, so the
// language is that account's `User.preferredLanguage` — every caller reads the
// row it is minting the token for and passes that column. Deliberately not the
// browser's Accept-Language: /api/auth/forgot answers identically for an
// unknown address (no enumeration), so the request that triggers this one is
// often not the account owner's request at all.
//
// The SET_INITIAL half is the exception worth naming: the account was created
// seconds ago by an admin/mentor and has no preference yet. Those callers pass
// the CREATOR's language, on the same reasoning as the invitation — the person
// setting the account up knows what the recipient reads.
export async function sendPasswordResetEmail({
  to,
  token,
  fullName,
  purpose = 'RESET',
  orgId,
  locale,
}: {
  to: string;
  token: string;
  fullName?: string | null;
  purpose?: 'RESET' | 'SET_INITIAL';
  orgId?: string | null;
  /** The account's User.preferredLanguage (or, for SET_INITIAL, its creator's). */
  locale?: string | null;
}) {
  // WORLDS (#2590): the reset page must open in the product the ACCOUNT lives in
  // (`orgId` is that account's org; every caller passes the row's own). A reset
  // link into the other product would ask the right person to reset a password
  // on a site where that account does not exist. No org ⇒ the default product.
  const resetUrl = `${await appUrlFor(orgId)}/auth/reset?token=${token}`;
  const resolved = resolveLocale(locale);
  // The org's template applies to a RESET only (#3399); SET_INITIAL keeps its
  // own copy — it activates an account, which a reset template does not say.
  const { renderNotificationEmail } = await import('@/lib/notifications/emailRender');
  const mail = await renderNotificationEmail({
    eventKey: 'account.passwordReset',
    locale: resolved,
    orgId,
    params: { name: fullName ?? '' },
    recipientName: fullName,
    actionUrl: resetUrl,
    bespokeOnly: purpose === 'SET_INITIAL',
  });

  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: mail.fromName,
    category: 'password-reset',
    // Queued only on a temporary failure (#2944): a link that has expired is
    // not worth delivering, so the queue lets it go when the token does.
    notAfter: new Date(Date.now() + RESET_TOKEN_TTL_MS[purpose]),
    locale: resolved,
    subject: mail.subject,
    html: mail.html,
  });
}

// Magic-link sign-in (#1959). LOCALE and WORLD follow the password-reset mail
// above for the same reasons: the mail goes to an existing account, so its own
// stored language decides, and the link must open in the product the ACCOUNT
// lives in — a sign-in link into the other product would sign nobody in.
// `token` is the raw value, which exists only in this mail; the row behind it
// holds a hash (src/lib/magicLinkToken.ts).
export async function sendMagicLinkEmail({
  to,
  token,
  fullName,
  orgId,
  locale,
}: {
  to: string;
  token: string;
  fullName?: string | null;
  orgId?: string | null;
  locale?: string | null;
}) {
  const signInUrl = `${await appUrlFor(orgId)}/auth/magic/complete?token=${token}`;
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const M = getDictionary(resolved).notifications.magicLinkEmail;

  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: brand.name,
    // Essential (account_security group): a sign-in link the person just asked
    // for is never a preference someone can have opted out of.
    category: 'security',
    locale: resolved,
    subject: M.subject.replace('{brand}', brand.name),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading.replace('{brand}', brand.name)))}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(M.body.replace('{brand}', brand.name))}</p>
        ${ctaBlock(brand, signInUrl, esc(M.cta))}
        <p style="color: #6b7280; font-size: 14px;">
          ${esc(M.expiry)}
        </p>
        <p style="color: #6b7280; font-size: 12px;">
          ${esc(M.copyLink)} ${signInUrl}
        </p>
      </div>
    `,
  });
}

// LOCALE (#1720): address verification always follows an existing account, so
// the language is that account's `User.preferredLanguage` — passed in by every
// caller, never read from the browser (the public resend path answers the same
// way for an address that does not exist, so the requester may not be the
// account owner). At sign-up the row is seconds old and the column is usually
// still null; registration through an invitation seeds it from
// `InvitationToken.locale`, and anything still unset falls back to the
// deployment default in resolveLocale().
export async function sendVerificationEmail({ to, ...signUp }: VerificationMail & { to: string }) {
  const mail = await renderVerification(signUp);
  return sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId: signUp.orgId,
    fromName: mail.fromName,
    category: 'verification',
    locale: mail.locale,
    subject: mail.subject,
    html: mail.html,
  });
}

interface VerificationMail {
  token: string;
  fullName?: string | null;
  orgId?: string | null;
  /** The account's User.preferredLanguage. */
  locale?: string | null;
}

/** `reminder` is for src/lib/jobs/verificationReminders.ts. */
export async function renderVerification({ token, fullName, orgId, locale, reminder }: VerificationMail & { reminder?: boolean }) {
  // WORLDS (#2590): same rule as the reset link — the account's own product.
  const verifyUrl = `${await appUrlFor(orgId)}/auth/verify?token=${token}`;
  // The org's own wording when it wrote one (#3399); the link is the renderer's.
  const { renderNotificationEmail } = await import('@/lib/notifications/emailRender');
  return renderNotificationEmail({
    eventKey: 'account.verification',
    locale: resolveLocale(locale),
    orgId,
    params: { name: fullName ?? '' },
    recipientName: fullName,
    actionUrl: verifyUrl,
    reminder,
  });
}

// Account role converted by an admin (#1252). Deliberately NOT gated on
// emailAllowed(): the conversion signs the person out of every device — an
// account-level notice like a password reset, not an opt-out-able digest.
export async function sendRoleChangeEmail({
  fullName,
  newRole,
  userId,
  locale,
  orgId,
}: {
  fullName: string;
  newRole: 'MENTOR' | 'MENTEE';
  userId: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlFor(orgId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).roleChangeEmail;
  const mentor = newRole === 'MENTOR';
  const mail = {
    locale: loc,
    fromName: brand.name,
    subject: mentor ? M.subjectMentor : M.subjectMentee,
    category: 'account',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, mentor ? M.headingMentor : M.headingMentee)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(mentor ? M.bodyMentor : M.bodyMentee)}</p>
        ${ctaBlock(brand, `${base}/auth/signin`, M.cta)}
      </div>
    `,
  };
  // Essential (account_security): the router asks no preference and holds it for no quiet hour.
  await notifyEvent(userId, mentor ? 'role_changed.toMentor' : 'role_changed.toMentee', {}, { channels: ['email'], orgId: orgId ?? null, email: mail });
}

// A webhook was auto-disabled after a failure streak (#1695,
// src/lib/webhookDelivery.ts). Sent once per disable, to the org's admins,
// as an operator alert: the integration is silently down until they act.
export async function sendWebhookDisabledEmail({
  to,
  fullName,
  url,
  reason,
  locale,
  orgId,
  userId,
}: {
  to: string;
  fullName?: string | null;
  url: string;
  reason: string;
  locale?: string | null;
  orgId: string;
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).webhookDisabledEmail;
  return sendEmail({
    to,
    userId,
    orgId,
    category: 'ops-alert',
    locale,
    fromName: brand.name,
    subject: M.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(fullName ? M.greeting.replace('{name}', fullName) : M.greetingNoName)}</p>
        <p>${esc(M.body.replace('{url}', url).replace('{reason}', reason))}</p>
        <p>${esc(M.action)}</p>
        ${ctaBlock(brand, `${base}/admin/integrations?tab=api`, esc(M.cta))}
      </div>
    `,
  });
}

export async function sendSsoCertificateExpiryEmail({
  to,
  fullName,
  orgName,
  notAfter,
  daysLeft,
  fingerprint,
  locale,
  orgId,
  userId,
}: {
  to: string;
  fullName?: string | null;
  orgName: string;
  notAfter: Date;
  daysLeft: number;
  fingerprint: string;
  locale?: string | null;
  orgId: string;
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).ssoCertExpiryEmail;
  const date = new Intl.DateTimeFormat(dateLocale(loc), { dateStyle: 'medium', timeZone: 'UTC' }).format(notAfter);
  const fill = (t: string) => t.replace('{org}', orgName).replace('{date}', date).replace('{days}', String(daysLeft));
  return sendEmail({
    to,
    userId,
    orgId,
    category: 'sso-certificate',
    locale,
    fromName: brand.name,
    subject: fill(M.subject),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(fullName ? M.greeting.replace('{name}', fullName) : M.greetingNoName)}</p>
        <p>${esc(fill(M.body))}</p>
        <p>${esc(M.action)}</p>
        <p style="color:#666;font-size:12px;font-family:monospace;">${esc(M.fingerprint.replace('{fingerprint}', fingerprint))}</p>
        ${ctaBlock(brand, `${base}/admin/organizations`, esc(M.cta))}
      </div>
    `,
  });
}

// The account owner's copy of an admin 2FA reset (#1543). Sent from the reset
// route, not left to a preference: their second factor is gone and somebody else
// removed it, so this is a disclosure rather than a notification — the same
// class as "an administrator accessed your account". It names the administrator,
// because "who did this" is the only question the owner actually has, and that
// is what turns an insider reset into something they can dispute.
export async function sendTwoFactorResetEmail({
  to,
  fullName,
  adminName,
  locale,
  orgId,
}: {
  to: string;
  fullName?: string | null;
  adminName: string;
  /** The account's User.preferredLanguage — the target's language, not the admin's (#1720). */
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in. No userId here, so `orgId` is the whole answer (none ⇒ the default product).
  const base = await appUrlFor(orgId);
  const resolved = resolveLocale(locale);
  const M = getDictionary(resolved).twoFactorResetEmail;
  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: brand.name,
    category: 'account',
    locale: resolved,
    subject: M.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(M.body.replace('{admin}', adminName))}</p>
        <p>${esc(M.reenrol)}</p>
        ${ctaBlock(brand, `${base}/account`, M.cta)}
        <p style="color: #6b7280; font-size: 14px;">${esc(M.notYou)}</p>
      </div>
    `,
  });
}
