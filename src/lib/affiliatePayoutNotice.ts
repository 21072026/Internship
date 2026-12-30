// The partner's payout notice (docs/affiliate-module.md "Payout notice"): one line
// in the portal's bell and one mail per recorded payout, to the partner it paid.
//
// Called after the payout is committed and the admin has their answer
// (POST /api/admin/affiliate/payouts), so nothing here may throw: the transfer
// happened whether or not the notice lands, and the portal shows it either way.
// A payout taken over by the migration or the data import is history, not news —
// those writers do not call this. The dedupe key is the payout, so a repeated call
// cannot tell twice. Neither text carries bank details, a customer or a payment.

import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { emailDictionary } from '@/i18n/emailDictionary';
import { intlLocaleFor } from '@/lib/interviewRequests';
import { logger } from '@/lib/logger';
import { formatMinorAmount } from '@/lib/money';
import { notifyEvent } from '@/lib/notifications/router';
import { prisma } from '@/lib/prisma';
import { appUrlFor, brandHeader, ctaBlock, emailBrand, esc } from '@/services/emailService';

export const PAYOUT_NOTICE_CATEGORY = 'affiliate-payout';

/** True when the notice was handed to the router; false when there is nobody to tell or it failed. */
export async function sendAffiliatePayoutNotice(orgId: string, payoutId: string): Promise<boolean> {
  try {
    const payout = await prisma.affiliatePayout.findFirst({
      where: { id: payoutId, orgId },
      select: {
        amountMinor: true,
        deductedMinor: true,
        currency: true,
        paidAt: true,
        reference: true,
        partner: { select: { accountErasedAt: true, user: { select: { id: true, fullName: true, preferredLanguage: true } } } },
        _count: { select: { commissions: true } },
      },
    });
    // No portal account (yet), or an erased one: nobody to tell. A suspended or
    // terminated partner still hears about money that was sent to it.
    const user = payout?.partner.user;
    if (!payout || !user || payout.partner.accountErasedAt) return false;
    // Everything went against the partner's debt (#3475): no money was sent, so there
    // is no transfer to announce. The portal shows the payout with its deduction.
    if (payout.amountMinor === 0) return false;

    const locale: Locale = isLocale(user.preferredLanguage ?? undefined) ? (user.preferredLanguage as Locale) : defaultLocale;
    const brand = await emailBrand(orgId);
    const base = await appUrlFor(orgId);
    const M = (await emailDictionary(locale, orgId)).affiliatePayoutEmail;
    const amount = formatMinorAmount(payout.amountMinor, payout.currency, locale);
    // The transfer day is stored as a UTC midnight, and the portal prints it the same way.
    const date = new Intl.DateTimeFormat(intlLocaleFor(locale), { dateStyle: 'long', timeZone: 'UTC' }).format(payout.paidAt);
    const subject = M.subject.replace('{amount}', () => amount);
    const line = (text: string) => `<p style="margin:4px 0;">${esc(text)}</p>`;

    await notifyEvent(user.id, 'affiliate.payoutRecorded', { amount }, {
      channels: ['inApp', 'email'],
      orgId,
      dedupeKey: `affiliate-payout:${payoutId}`,
      email: {
        category: PAYOUT_NOTICE_CATEGORY,
        locale,
        fromName: brand.name,
        subject,
        html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(subject))}
        <p>${esc(M.greeting.replace('{name}', () => user.fullName))}</p>
        <p>${esc(M.body.replace('{amount}', () => amount).replace('{count}', () => String(payout._count.commissions)))}</p>
        ${line(M.date.replace('{date}', () => date))}
        ${payout.deductedMinor > 0 ? line(M.deducted.replace('{amount}', () => formatMinorAmount(payout.deductedMinor, payout.currency, locale))) : ''}
        ${payout.reference ? line(M.reference.replace('{reference}', () => payout.reference as string)) : ''}
        ${ctaBlock(brand, `${base}/affiliate/payouts/${encodeURIComponent(payoutId)}`, esc(M.cta))}
      </div>
    `,
      },
    });
    return true;
  } catch (e) {
    logger.error('affiliate payout notice failed', { orgId, payoutId, error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
