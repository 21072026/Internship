import { prisma } from '@/lib/prisma';
import { startOfUtcDay } from '@/lib/calendarDay';
import { worldOrgWhere, worldUserWhere } from '@/lib/userWorld';
import { notifyEvent } from '@/lib/notifications/router';

const DAY_MS = 86_400_000;
/** The reminder goes out once the "decide by" day is at most this many days away. */
export const OFFER_REMINDER_DAYS = 2;

/**
 * The one reminder a candidate gets before an unanswered offer lapses: the
 * `reminders.offerDeadline` job, every morning. Not to somebody who got the
 * offer within the last day, and never for a day that is already over.
 *
 * Platform-wide like `expireOffers()` (src/lib/offerNotify.ts), and for
 * internship organizations only: what reaches a marketing lead is decided by a
 * person there. The dedupe key names the offer and its last day, so a rerun
 * repeats nothing.
 */
export async function remindOfferDeadlines(now = new Date()): Promise<{ checked: number; reminded: number }> {
  const today = startOfUtcDay(now);
  const due = await prisma.offer.findMany({
    where: {
      status: 'SENT',
      sentAt: { lt: new Date(now.getTime() - DAY_MS) },
      expiresAt: { gte: today, lt: new Date(today.getTime() + (OFFER_REMINDER_DAYS + 1) * DAY_MS) },
      OR: [{ orgId: null }, { org: { is: worldOrgWhere('INTERNSHIP') } }],
      relation: { mentee: { AND: [worldUserWhere('INTERNSHIP'), { isActive: true }] } },
    },
    select: { id: true, position: true, expiresAt: true, relation: { select: { orgId: true, menteeId: true } } },
  });
  let reminded = 0;
  for (const offer of due) {
    const date = offer.expiresAt!.toISOString().slice(0, 10);
    const told = await notifyEvent(offer.relation.menteeId, 'offer_sent.reminder', { position: offer.position, date }, {
      orgId: offer.relation.orgId,
      dedupeKey: `offer-reminder:${offer.id}:${date}`,
    });
    if (told.sent + told.queued > 0) reminded += 1;
  }
  return { checked: due.length, reminded };
}
