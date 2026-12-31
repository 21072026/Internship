import { prisma } from '@/lib/prisma';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { inquiryReceivedCapKey } from '@/lib/contactPermissionTokens';
import { logger } from '@/lib/logger';
import { sendInquiryReceivedEmail } from '@/services/emailService';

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
  const delivered = await sendInquiryReceivedEmail({ to: input.email, locale: input.locale, orgId: input.orgId }).catch((e) => {
    logger.error('Enquiry receipt mail failed', { error: e });
    return 'FAILED' as const;
  });
  if (delivered === 'SENT' || delivered === 'QUEUED') return 'sent';
  // Nothing left, so the day's mail is not spent.
  await prisma.contactConfirmationMailCap.deleteMany({ where: { key } }).catch(() => {});
  return 'failed';
}
