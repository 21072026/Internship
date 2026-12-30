// "Please transfer it back": the mail and the portal line a partner gets when an
// ADMIN opens a repayment request (docs/affiliate-module.md § Refunds, #3475).
//
// The admin reads exactly this mail before it goes out: the preview and the send
// build it with the same function. A request that opens by itself (the partnership
// ended) mails nobody, and there is no resend or bulk send. Called after the request
// is committed, so nothing here may throw. Without a portal account there is no
// address: the admin's screen says so before the request is made.

import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { emailDictionary } from '@/i18n/emailDictionary';
import { intlLocaleFor } from '@/lib/interviewRequests';
import { logger } from '@/lib/logger';
import { formatMinorAmount } from '@/lib/money';
import { notifyEvent } from '@/lib/notifications/router';
import { prisma } from '@/lib/prisma';
import { appUrlFor, brandHeader, ctaBlock, emailBrand, esc } from '@/services/emailService';

export const REPAYMENT_NOTICE_CATEGORY = 'affiliate-repayment';

export interface RepaymentTerms {
  amountMinor: number;
  currency: string;
  dueAt: Date;
  instructions: string | null;
}

/** The mail as text (what the preview shows) and its parts; null when there is nobody to mail. */
export async function repaymentMail(orgId: string, partnerId: string, terms: RepaymentTerms) {
  const partner = await prisma.affiliatePartner.findFirst({
    where: { id: partnerId, orgId },
    select: { accountErasedAt: true, user: { select: { id: true, email: true, fullName: true, preferredLanguage: true } } },
  });
  const user = partner?.user;
  if (!user || partner.accountErasedAt) return null;
  const locale: Locale = isLocale(user.preferredLanguage ?? undefined) ? (user.preferredLanguage as Locale) : defaultLocale;
  const M = (await emailDictionary(locale, orgId)).affiliateRepaymentEmail;
  const amount = formatMinorAmount(terms.amountMinor, terms.currency, locale);
  const due = new Intl.DateTimeFormat(intlLocaleFor(locale), { dateStyle: 'long', timeZone: 'UTC' }).format(terms.dueAt);
  const fill = (s: string) => s.replace('{amount}', () => amount).replace('{due}', () => due).replace('{name}', () => user.fullName);
  return {
    userId: user.id,
    to: user.email,
    locale,
    amount,
    due,
    subject: fill(M.subject),
    lines: [fill(M.greeting), fill(M.body), fill(M.due), ...(terms.instructions ? [`${M.instructions} ${terms.instructions}`] : [M.noInstructions])],
    cta: M.cta,
  };
}

/** True when the notice was handed to the router. */
export async function sendRepaymentNotice(orgId: string, requestId: string): Promise<boolean> {
  try {
    const request = await prisma.affiliateRepaymentRequest.findFirst({
      where: { id: requestId, orgId },
      select: { partnerId: true, amountMinor: true, currency: true, dueAt: true, instructions: true, createdById: true },
    });
    if (!request?.createdById) return false;
    const mail = await repaymentMail(orgId, request.partnerId, request);
    if (!mail) return false;
    const brand = await emailBrand(orgId);
    const base = await appUrlFor(orgId);
    await notifyEvent(mail.userId, 'affiliate.repaymentRequested', { amount: mail.amount, due: mail.due }, {
      channels: ['inApp', 'email'],
      orgId,
      dedupeKey: `affiliate-repayment:${requestId}`,
      email: {
        category: REPAYMENT_NOTICE_CATEGORY,
        locale: mail.locale,
        fromName: brand.name,
        subject: mail.subject,
        html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(mail.subject))}
        ${mail.lines.map((l) => `<p style="white-space:pre-line;">${esc(l)}</p>`).join('\n        ')}
        ${ctaBlock(brand, `${base}/affiliate/payouts`, esc(mail.cta))}
      </div>
    `,
      },
    });
    return true;
  } catch (e) {
    logger.error('affiliate repayment notice failed', { orgId, requestId, error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
