import { orgSupportEmail } from '@/lib/orgSupportEmail';
import { getDictionary } from '@/i18n/dictionaries';
import { emailDictionary } from '@/i18n/emailDictionary';
import { mailHtml } from '@/lib/mailText';
import { interpolate } from '@/lib/interpolate';
import { notifyEvent } from '@/lib/notifications/router';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { emailBrand, assignedEmailLocale, brandHeader, resolveLocale, ctaBlock } from './layout';
import { appUrlFor } from './links';
import { sendEmail, type EmailDeliveryResult } from './send';

// --- Public profile contact form (#668) -------------------------------------
// An outside enquiry (e.g. a recruiter) is the most time-sensitive thing a
// profile owner can receive, and it was in-app only. Reply-To is set to the
// sender so the owner can answer straight from their inbox.

export async function sendPublicContactEmail({
  ownerName,
  fromName,
  fromEmail,
  message,
  orgId,
  userId,
  locale,
}: {
  ownerName?: string | null;
  fromName: string;
  fromEmail: string;
  message: string;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.publicContact;
  const mail = {
    category: 'public-contact',
    locale: loc,
    fromName: brand.name,
    replyTo: fromEmail,
    subject: interpolate(M.subject, { name: fromName }),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        ${ownerName ? `<p>${mailHtml(copy.greeting, { name: ownerName })}</p>` : ''}
        <p>${mailHtml(M.body, { name: fromName, email: fromEmail }, ['name'])}</p>
        <blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message).replace(/\n/g, '<br>')}</blockquote>
        <p style="color:#6b7280;font-size:14px;">${esc(M.reply)}</p>
      </div>
    `,
  };
  await notifyEvent(userId, 'public_contact.message', { name: fromName, email: fromEmail, preview: message.slice(0, 300) }, { channels: ['email'], orgId: orgId ?? null, email: mail });
}

// A new in-app bug / feedback report (#3132), to one admin of the reporter's
// org. Category 'support-report' (group inbound_requests); staff mail, so the
// outbound approval never holds it. The description is the reporter's own
// words — escaped, and shown to the same admins who can open the report.
export async function sendSupportReportEmail({
  to,
  userId,
  locale,
  orgId,
  reportId,
  type,
  path,
  reporterName,
  reporterEmail,
  rating,
  description,
  contactAllowed,
}: {
  to: string;
  userId: string;
  locale?: string | null;
  orgId: string;
  reportId: string;
  type: 'BUG' | 'FEEDBACK';
  path: string;
  reporterName: string;
  reporterEmail: string;
  rating: number | null;
  description: string;
  contactAllowed: boolean;
}) {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const M = D.supportReportEmail;
  const link = `${await appUrlFor(orgId)}/admin/support/reports/${reportId}`;
  const kind = type === 'BUG' ? M.typeBug : M.typeFeedback;
  return await sendEmail({
    to,
    userId,
    orgId,
    category: 'support-report',
    locale: resolved,
    fromName: brand.name,
    dedupeKey: `support-report:${reportId}:${userId}`,
    subject: M.subjectNew.replace('{type}', kind).replace('{path}', path || '/'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.headingNew))}
        <p>${esc(M.from.replace('{name}', reporterName).replace('{email}', reporterEmail))}</p>
        <p>${esc(M.page)}: <code>${esc(path || '/')}</code>${rating ? ` · ${esc(M.rating)}: ${rating}/5` : ''}</p>
        <blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(description.slice(0, 2000)).replace(/\n/g, '<br>')}</blockquote>
        <p style="color:#6b7280;font-size:14px;">${esc(contactAllowed ? M.contactYes : M.contactNo)}</p>
        ${ctaBlock(brand, link, esc(M.open))}
      </div>
    `,
  });
}

// The reporter is told that their report moved (#3132) — only when an admin
// ticks "tell the reporter" AND the reporter allowed contact; the route checks
// both. Category 'support-report-update' (group direct_messages: a human on
// the support team chose to write); under outbound approval it waits like the
// e-mail copy of any other message to a lead.
export async function sendSupportReportUpdateEmail({
  to,
  userId,
  locale,
  orgId,
  status,
  note,
}: {
  to: string;
  userId: string;
  locale?: string | null;
  orgId: string;
  /** A SupportReportStatus key; labelled in the RECIPIENT's language. */
  status: string;
  note?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const M = D.supportReportEmail;
  const statusLabel = (D.adminReports as Record<string, string>)[`status${status}`] ?? status;
  return await sendEmail({
    to,
    userId,
    orgId,
    category: 'support-report-update',
    locale: resolved,
    fromName: brand.name,
    subject: M.subjectUpdate,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.headingUpdate))}
        <p>${esc(M.statusLine.replace('{status}', statusLabel))}</p>
        ${note ? `<p><strong>${esc(M.noteLabel)}</strong></p><blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(note).replace(/\n/g, '<br>')}</blockquote>` : ''}
        <p style="color:#6b7280;font-size:14px;">${esc(M.thanks)}</p>
      </div>
    `,
  });
}

// A company enquiry from the public /for-companies page, mailed to every admin.
// Reply-To is the company's address, so answering is one click — this is the
// most time-sensitive thing the public site produces.
export async function sendCompanyInquiryEmail({
  to,
  adminName,
  companyName,
  contactName,
  fromEmail,
  phone,
  openRoles,
  marketplaces,
  message,
  locale,
  orgId,
  userId,
}: {
  to: string;
  adminName?: string | null;
  companyName: string;
  contactName: string;
  fromEmail: string;
  phone?: string | null;
  openRoles?: string | null;
  // The MARKETING demo form's "marketplaces you sell on" (#2569).
  marketplaces?: string | null;
  message?: string | null;
  locale?: string | null;
  orgId?: string | null;
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).companyInquiryEmail;
  const base = await appUrlFor(orgId);
  await sendEmail({
    to,
    userId,
    category: 'company-inquiry',
    locale,
    fromName: brand.name,
    replyTo: fromEmail,
    subject: `${M.subject}: ${companyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.heading)}
        ${adminName ? `<p>${esc(M.greeting.replace('{name}', adminName))}</p>` : ''}
        <p><strong>${esc(companyName)}</strong> — ${esc(contactName)} (${esc(fromEmail)})</p>
        ${phone ? `<p>${esc(M.phone)}: ${esc(phone)}</p>` : ''}
        ${openRoles ? `<p>${esc(M.openRoles)}: ${esc(openRoles)}</p>` : ''}
        ${marketplaces ? `<p>${esc(M.marketplaces)}: ${esc(marketplaces)}</p>` : ''}
        ${message ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message).replace(/\n/g, '<br>')}</blockquote>` : ''}
        ${ctaBlock(brand, `${base}/admin/company-inquiries`, esc(M.cta))}
        <p style="color:#6b7280;font-size:14px;">${esc(M.replyHint)}</p>
      </div>
    `,
  });
}

// The receipt for the person who sent the enquiry. Called only by
// src/lib/inquiryReceipt.ts, which holds the daily limit. It repeats nothing
// they typed: the form is public, and the mail must not carry a stranger's words
// to a third person's inbox.
export async function sendInquiryReceivedEmail({ to, locale, orgId }: {
  to: string;
  locale?: string | null;
  orgId?: string | null;
}): Promise<EmailDeliveryResult> {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).inquiryReceivedEmail;
  const replyTo = (await orgSupportEmail(orgId)) ?? undefined;
  return await sendEmail({
    to,
    orgId,
    // no-user-row: the sender of a public form has no account to hold a preference.
    category: 'company-inquiry-received',
    locale,
    fromName: brand.name,
    replyTo,
    subject: M.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.heading)}
        <p>${esc(M.body.replace('{brand}', () => brand.name))}</p>
        ${replyTo ? `<p>${esc(M.reply)}</p>` : ''}
        <p style="color:#6b7280;font-size:14px;">${esc(M.ignore)}</p>
      </div>
    `,
  });
}

// The double opt-in confirmation for the demo form's product-news box (#2577).
//
// Transactional, and it must stay that way: the mail the person asked for when
// they ticked the box, carrying exactly one question. It advertises nothing —
// an advertising sentence here would itself be the unsolicited advertising
// e-mail the double opt-in exists to prevent (BGH I ZR 164/09). Category
// `consent` (essential): the recipient is not a User, so there is no preference
// to read, and the opt-out link in the body is the way out.
export async function sendContactPermissionConfirmationEmail({
  to,
  contactName,
  companyName,
  confirmUrl,
  optOutUrl,
  locale,
  orgId,
}: {
  to: string;
  contactName: string;
  companyName: string;
  confirmUrl: string;
  optOutUrl: string;
  locale?: string | null;
  orgId?: string | null;
}): Promise<EmailDeliveryResult> {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).contactPermissionEmail;
  return await sendEmail({
    to,
    // The org the enquiry was sent to (#3771): without it the outbound rule
    // read this mail as owned by no org, and a MARKETING org that blocks lead
    // mail would still have sent it.
    orgId,
    category: 'consent',
    locale,
    fromName: brand.name,
    subject: M.subject.replace('{brand}', brand.name),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.heading)}
        <p>${esc(M.greeting.replace('{name}', contactName))}</p>
        <p>${esc(M.body.replace('{brand}', brand.name).replace('{company}', companyName))}</p>
        ${ctaBlock(brand, esc(confirmUrl), esc(M.confirm))}
        <p style="color:#6b7280;font-size:14px;">${esc(M.ignore)}</p>
        <p style="color:#6b7280;font-size:14px;"><a href="${esc(optOutUrl)}" style="color:#6b7280;">${esc(M.optOut)}</a></p>
      </div>
    `,
  });
}
