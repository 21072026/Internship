import { prisma } from '@/lib/prisma';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { inquiryReceivedCapKey } from '@/lib/contactPermissionTokens';
import { logger } from '@/lib/logger';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { orgSupportEmail } from '@/lib/orgSupportEmail';
import { emailDictionary } from '@/i18n/emailDictionary';
import { brandHeader, emailBrand, resolveLocale } from '@/services/email/layout';
import { sendEmail } from '@/services/emailService';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "We received your request", to whoever filled in the enquiry form of an
 * INTERNSHIP host. A sales organization never sends it: mail to a lead there is
 * an operator's decision, so the caller's vertical is checked here and the
 * category is held by the outbound rule as well.
 *
 * The form is anonymous, so the address may be a stranger's: one mail per
 * address per UTC day (a primary-key insert, like the double opt-in's), and
 * nothing the sender typed is in it.
 */
export async function sendInquiryReceipt(input: {
  email: string;
  locale: string | null;
  orgId: string | null;
  vertical: string;
  now?: Date;
}): Promise<'sent' | 'capped' | 'failed' | 'not_this_product'> {
  if (input.vertical !== 'INTERNSHIP') return 'not_this_product';
  const now = input.now ?? new Date();
  const key = inquiryReceivedCapKey(input.email, now);
  await prisma.contactConfirmationMailCap
    .deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 2 * DAY_MS) } } })
    .catch(() => {});
  try {
    await prisma.contactConfirmationMailCap.create({ data: { key } });
  } catch (e) {
    if (isUniqueViolation(e)) return 'capped';
    throw e;
  }
  const delivered = await sendReceipt(input).catch((e) => {
    logger.error('Enquiry receipt mail failed', { error: e });
    return 'FAILED' as const;
  });
  if (delivered === 'SENT' || delivered === 'QUEUED') return 'sent';
  // Nothing left, so the day's mail is not spent.
  await prisma.contactConfirmationMailCap.deleteMany({ where: { key } }).catch(() => {});
  return 'failed';
}

async function sendReceipt({ email, locale, orgId }: { email: string; locale: string | null; orgId: string | null }) {
  const brand = await emailBrand(orgId);
  const M = (await emailDictionary(resolveLocale(locale), orgId)).inquiryReceivedEmail;
  const replyTo = (await orgSupportEmail(orgId)) ?? undefined;
  return sendEmail({
    to: email,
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
