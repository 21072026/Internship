import type { PrerenderedEmail } from '@/lib/notifications/adapters/types';
import { getDictionary } from '@/i18n/dictionaries';
import { emailDictionary } from '@/i18n/emailDictionary';
import type { Locale } from '@/i18n/config';
import { notifyEvent } from '@/lib/notifications/router';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { emailBrand, resolveLocale, brandHeader, ctaBlock, dateLocale } from './layout';
import { sendEmail } from './send';
import { appUrlForRecipient } from './links';

export async function sendMentorApplicationReceivedEmail({
  to,
  fullName,
  locale,
  orgId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  await sendEmail({
    to,
    // no-user-row: the applicant is a MentorApplication and nothing else yet —
    // no User row exists to hold a preference, so there is nothing to
    // unsubscribe and no footer is emitted (see `userId` in sendEmail).
    // The applicant's org, so the outbound rule sees who owns the mail.
    orgId,
    category: 'mentor-application-received',
    locale,
    fromName: brand.name,
    subject: M.received.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.received.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.received.body)}</p>
      </div>
    `,
  });
}

export async function sendMentorApplicationUnderReviewEmail({
  to,
  fullName,
  locale,
  orgId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  await sendEmail({
    to,
    // no-user-row: same recipient as the acknowledgement above — an application
    // under review still has no account behind it, so there is no preference to
    // read and no unsubscribe token to mint.
    // The applicant's org, so the outbound rule (#3771) sees who owns the mail.
    orgId,
    category: 'mentor-application-received',
    locale,
    fromName: brand.name,
    subject: M.underReview.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.underReview.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.underReview.body)}</p>
      </div>
    `,
  });
}

// `registerUrl` set → no account existed yet, an invitation token was created
// (mirrors sendInvitationEmail's link). Omitted → an existing account was
// promoted to MENTOR in place, so the CTA is just "sign in".
export async function sendMentorApplicationApprovedEmail({
  to,
  fullName,
  locale,
  orgId,
  registerUrl,
  userId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
  registerUrl?: string | null;
  // Set only on the "existing account promoted in place" path — the invited
  // path has no User row yet, so that copy ships without a footer. The invited
  // caller carries the `no-user-row:` marker itself: a marker here would exempt
  // every call site of this sender at once, including the promoted one, which is
  // the opposite of what the scan is for.
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  const isNewAccount = !!registerUrl;
  // WORLDS (#2590): a supplied `registerUrl` was built by the caller from the
  // applicant's org and is used as given. The "sign in" fallback (an existing
  // account promoted in place) is the promoted account's own product — its org,
  // or the account behind `userId` when the caller did not pass the org.
  const signInUrl = registerUrl ? null : `${await appUrlForRecipient(orgId, userId)}/auth/signin`;
  await sendEmail({
    to,
    userId,
    category: 'mentor-application',
    locale,
    fromName: brand.name,
    subject: M.approved.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.approved.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(isNewAccount ? M.approved.bodyNewAccount : M.approved.bodyExistingAccount)}</p>
        ${ctaBlock(brand, registerUrl || signInUrl!, isNewAccount ? M.approved.ctaRegister : M.approved.ctaSignIn)}
      </div>
    `,
  });
}

// The rejection *reason* an admin records is internal-only (never sent here) —
// the applicant gets a generic, kind decline instead.
export async function sendMentorApplicationRejectedEmail({
  to,
  fullName,
  locale,
  orgId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  await sendEmail({
    to,
    // no-user-row: a declined application never became a User row, so there is
    // nothing to unsubscribe from — and this is the last mail it will ever
    // produce, which is the one case where that is self-evidently fine.
    // The applicant's org, so the outbound rule (#3771) sees who owns the mail.
    orgId,
    category: 'mentor-application',
    locale,
    fromName: brand.name,
    subject: M.rejected.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.rejected.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.rejected.body)}</p>
      </div>
    `,
  });
}

// --- Offers (#809) -----------------------------------------------------------

function formatOfferDate(d: Date | null | undefined, locale: Locale): string | null {
  if (!d) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(d);
}

// RENDER, NOT SEND (#1944): the offer mails are handed to the notification
// router as a PrerenderedEmail (`notifyEvent(…, { email })`), which sends them
// byte-for-byte once it has said yes — so the offer events gain the ledger, the
// channel matrix, quiet hours and chat without a word of the mail changing.
export async function renderOfferSentEmail({
  fullName,
  position,
  companyName,
  startDate,
  expiresAt,
  locale,
  orgId,
  userId,
}: {
  fullName: string;
  position: string;
  companyName?: string | null;
  startDate?: Date | null;
  expiresAt?: Date | null;
  locale?: string | null;
  orgId?: string | null;
  userId?: string | null;
}): Promise<PrerenderedEmail> {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).offerEmail;
  const start = formatOfferDate(startDate, loc);
  const expires = formatOfferDate(expiresAt, loc);
  return {
    category: 'offer',
    locale: locale ?? null,
    fromName: brand.name,
    subject: M.sent.subject.replace('{position}', position),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.sent.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.sent.body.replace('{position}', position).replace('{company}', companyName ? ` (${companyName})` : ''))}</p>
        ${start ? `<p><strong>${esc(M.startDate)}:</strong> ${esc(start)}</p>` : ''}
        ${expires ? `<p><strong>${esc(M.decideBy)}:</strong> ${esc(expires)}</p>` : ''}
        ${ctaBlock(brand, `${base}/portal`, M.sent.cta)}
      </div>
    `,
  };
}

// The trial reminder mail (#2415, copy from #2412, story #2392).
//
// Lives here rather than in the job for the reason `renderOfferSentEmail` does:
// the org brand header, the CTA block, `esc()` and `appUrl()` are this module's,
// and a second copy of them in src/lib/jobs would drift. The job keeps the
// DECISION (who, when, which threshold, and both preference gates); this
// function only renders and sends — the same split lib/offerNotify.ts already
// uses.
//
// ONE BODY, THREE SUBJECTS: the dictionary carries `subject7`/`subject3`/
// `subject0` over a single shared body, so the three marks cannot drift apart.
// The subject's number is always true because the selector fires on the exact
// calendar day (src/lib/trialReminderRule.ts), never as a catch-up on a later
// one. An unknown threshold falls back to the closest mark below it rather than
// inventing a fourth subject.
//
// Category `stage-deadline` — deliberately an EXISTING one (task_reminders in
// src/lib/emailGroups.ts). A trial reminder is the same kind of mail as the
// stage-deadline nudge ("this record needs you before a date"), and somebody who
// muted one meant to mute both. No new category, no new preference key.
export async function sendTrialReminderEmail({
  fullName,
  companyName,
  trialEndsAt,
  threshold,
  link,
  locale,
  orgId,
  userId,
}: {
  fullName: string;
  /** The account the trial belongs to. A proper noun — never translated. */
  companyName: string;
  trialEndsAt: Date;
  threshold: number;
  /** Deep link to the funnel record, already resolved for the recipient's role. */
  link: string;
  locale?: string | null;
  orgId?: string | null;
  userId: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = getDictionary(loc).trials;
  const subject = threshold >= 7 ? M.subject7 : threshold >= 3 ? M.subject3 : M.subject0;
  const endsOn = new Intl.DateTimeFormat(dateLocale(loc), { dateStyle: 'medium', timeZone: 'UTC' }).format(trialEndsAt);
  // Through the router (#1711): the copy built here, sent as-is.
  await notifyEvent(userId, 'trial.endingSoon', { company: companyName, days: String(threshold) }, {
    channels: ['email'],
    orgId: orgId ?? null,
    // One reminder per (trial end, threshold): a second tick — another replica,
    // a retried job — is absorbed by the ledger instead of queuing a twin.
    dedupeKey: `trial:${trialEndsAt.toISOString().slice(0, 10)}:${threshold}`,
    email: {
      category: 'stage-deadline',
      locale,
      fromName: brand.name,
      subject: subject.replace('{company}', companyName),
      html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.body.replace('{company}', companyName).replace('{date}', endsOn))}</p>
        <p style="color:#666;font-size:13px;">${esc(M.hint)}</p>
        ${ctaBlock(brand, `${base}${link}`, esc(M.cta))}
      </div>
    `,
    },
  });
}

export async function renderOfferDecisionEmail({
  fullName,
  menteeName,
  menteeId,
  position,
  outcome,
  locale,
  orgId,
  userId,
}: {
  fullName: string;
  menteeName: string;
  menteeId: string;
  position: string;
  outcome: 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  locale?: string | null;
  orgId?: string | null;
  userId?: string | null;
}): Promise<PrerenderedEmail> {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const M = (await emailDictionary(resolveLocale(locale), orgId)).offerEmail;
  const copy = outcome === 'ACCEPTED' ? M.accepted : outcome === 'DECLINED' ? M.declined : M.expired;
  return {
    category: 'offer',
    locale: locale ?? null,
    fromName: brand.name,
    subject: copy.subject.replace('{mentee}', menteeName),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, copy.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(copy.body.replace('{mentee}', menteeName).replace('{position}', position))}</p>
        ${ctaBlock(brand, `${base}/admin/candidates/${menteeId}`, M.cta)}
      </div>
    `,
  };
}
