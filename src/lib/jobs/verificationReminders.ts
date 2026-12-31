import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { createEmailVerificationToken } from '@/lib/emailVerification';
import { isSyntheticInviteEmail } from '@/lib/invitationStatus';
import { renderVerification, sendEmail } from '@/services/emailService';

// The `verification-reminders` job: a sign-up is only an account once the
// address is confirmed, and that link dies after 24 hours. Whoever signed up
// and never pressed it gets ONE fresh link, the day after.
//
// NO COLUMN OF ITS OWN. Every link leaves an EmailVerificationToken row, so
// "never reminded" is "has exactly one row". Somebody who asked for a second
// link on the sign-in page has two, and is not written to either. The new row
// is made before the mail leaves, so a rerun finds nobody.
//
// INTERNSHIP organizations only: mail to the people of a sales organization is
// an operator's decision, never a schedule's.

const DAY_MS = 24 * 60 * 60 * 1000;
/** Older sign-ups are left alone: they have moved on, and a first run must not mail history. */
const WINDOW_DAYS = 4;
/** One tick, all organizations: the sending domain is shared. */
export const VERIFICATION_REMINDER_MAX_PER_RUN = 100;

export async function runVerificationReminders(
  opts: { orgIds?: string[]; now?: Date } = {},
): Promise<{ due: number; sent: number; skipped: number; failed: number }> {
  const now = opts.now ?? new Date();
  const orgs = await prisma.organization.findMany({
    where: { vertical: 'INTERNSHIP', archivedAt: null, ...(opts.orgIds ? { id: { in: opts.orgIds } } : {}) },
    select: { id: true },
  });
  const rows = await prisma.user.findMany({
    where: {
      orgId: { in: orgs.map((o) => o.id) },
      emailVerified: false,
      createdAt: { gte: new Date(now.getTime() - WINDOW_DAYS * DAY_MS), lt: new Date(now.getTime() - DAY_MS) },
      emailVerificationTokens: { some: {} },
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true, fullName: true, orgId: true, preferredLanguage: true, _count: { select: { emailVerificationTokens: true } } },
  });
  const due = rows.filter((u) => u._count.emailVerificationTokens === 1).slice(0, VERIFICATION_REMINDER_MAX_PER_RUN);

  const result = { due: due.length, sent: 0, skipped: 0, failed: 0 };
  for (const user of due) {
    if (isSyntheticInviteEmail(user.email)) {
      result.skipped += 1;
      continue;
    }
    try {
      const token = await createEmailVerificationToken(user.id);
      const mail = await renderVerification({ token, fullName: user.fullName, orgId: user.orgId, locale: user.preferredLanguage, reminder: true });
      await sendEmail({
        to: user.email,
        orgId: user.orgId,
        fromName: mail.fromName,
        // no-opt-out: it finishes the person's own sign-up and is sent once, never again.
        category: 'verification-reminder',
        locale: mail.locale,
        subject: mail.subject,
        html: mail.html,
      });
      result.sent += 1;
    } catch (error) {
      result.failed += 1;
      logger.error('Verification reminder failed to send', { orgId: user.orgId, error: String(error) });
    }
  }
  return result;
}
