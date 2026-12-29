// The partner's payout notice (docs/affiliate-module.md "Payout notice"): one line
// in the portal's bell per recorded payout, to the partner it paid.
//
// Called after the payout is committed and the admin has their answer
// (POST /api/admin/affiliate/payouts), so nothing here may throw: the transfer
// happened whether or not the notice lands, and the portal shows it either way.
// A payout taken over by the migration or the data import is history, not news —
// those writers do not call this. In-app only: no e-mail leaves for a payout.
// The dedupe key is the payout, so a repeated call cannot tell twice. The line
// never carries bank details, a customer or a payment.

import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { logger } from '@/lib/logger';
import { formatMinorAmount } from '@/lib/money';
import { notifyEvent } from '@/lib/notifications/router';
import { prisma } from '@/lib/prisma';

/** True when the notice was handed to the router; false when there is nobody to tell or it failed. */
export async function sendAffiliatePayoutNotice(orgId: string, payoutId: string): Promise<boolean> {
  try {
    const payout = await prisma.affiliatePayout.findFirst({
      where: { id: payoutId, orgId },
      select: {
        amountMinor: true,
        currency: true,
        partner: { select: { accountErasedAt: true, user: { select: { id: true, preferredLanguage: true } } } },
      },
    });
    // No portal account (yet), or an erased one: nobody to tell. A suspended or
    // terminated partner still hears about money that was sent to it.
    const user = payout?.partner.user;
    if (!payout || !user || payout.partner.accountErasedAt) return false;

    const locale: Locale = isLocale(user.preferredLanguage ?? undefined) ? (user.preferredLanguage as Locale) : defaultLocale;
    await notifyEvent(user.id, 'affiliate.payoutRecorded', { amount: formatMinorAmount(payout.amountMinor, payout.currency, locale) }, {
      channels: ['inApp'],
      orgId,
      dedupeKey: `affiliate-payout:${payoutId}`,
    });
    return true;
  } catch (e) {
    logger.error('affiliate payout notice failed', { orgId, payoutId, error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
