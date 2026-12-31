import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { isSyntheticInviteEmail } from '@/lib/invitationStatus';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { renderInvitation, sendEmail } from '@/services/emailService';

// The `invitation-reminders` job: an invitation ends after seven days, and an
// invitee who missed the first mail never heard of it again. Whoever has not
// registered gets ONE more mail when at most two days are left.
//
// INTERNSHIP organizations only: mail to the people of a sales organization is
// an operator's decision, never a schedule's.
//
// CLAIM FIRST, THEN SEND (src/lib/jobs/trialReminders.ts): the stamp is one
// conditional update, so a rerun or a second worker finds nothing to send, and
// a mail that fails is lost rather than doubled.

const HOUR_MS = 60 * 60 * 1000;
/** Two days, plus the hours a daily run can be late. */
const BEFORE_END_MS = 60 * HOUR_MS;
/** Less than this and the mail would arrive with a dead link. */
const USABLE_MS = 6 * HOUR_MS;
/** One tick, all organizations: the sending domain is shared. The rest waits for tomorrow. */
export const INVITATION_REMINDER_MAX_PER_RUN = 100;

export async function runInvitationReminders(
  opts: { orgIds?: string[]; now?: Date } = {},
): Promise<{ due: number; sent: number; skipped: number; failed: number }> {
  const now = opts.now ?? new Date();
  const orgs = await prisma.organization.findMany({
    where: { vertical: 'INTERNSHIP', archivedAt: null, ...(opts.orgIds ? { id: { in: opts.orgIds } } : {}) },
    select: { id: true },
  });
  const rows = await prisma.invitationToken.findMany({
    where: {
      orgId: { in: orgs.map((o) => o.id) },
      email: { not: null },
      // A partner's invitation is sent from the partner screen only.
      role: { not: 'AFFILIATE' },
      used: false,
      registeredAt: null,
      revokedAt: null,
      reminderSentAt: null,
      expiresAt: { gt: new Date(now.getTime() + USABLE_MS), lte: new Date(now.getTime() + BEFORE_END_MS) },
    },
    orderBy: { expiresAt: 'asc' },
    take: INVITATION_REMINDER_MAX_PER_RUN,
    select: { id: true, email: true, token: true, role: true, orgId: true, locale: true, expiresAt: true },
  });

  const result = { due: rows.length, sent: 0, skipped: 0, failed: 0 };
  for (const row of rows) {
    const email = row.email!;
    const claimed = await prisma.invitationToken.updateMany({
      where: { id: row.id, reminderSentAt: null, used: false, revokedAt: null },
      data: { reminderSentAt: now },
    });
    // Another worker took it, the address is made up, or the person came in by another door.
    if (claimed.count === 0 || isSyntheticInviteEmail(email) || (await emailTakenInOrgWorld(email, row.orgId))) {
      result.skipped += 1;
      continue;
    }
    try {
      const mail = await renderInvitation({ token: row.token, role: row.role, orgId: row.orgId, locale: row.locale, endsOn: row.expiresAt });
      await sendEmail({
        to: email,
        orgId: row.orgId,
        fromName: mail.fromName,
        // no-user-row: the invitee has no account yet, so there is no preference to read.
        category: 'invitation-reminder',
        lane: 'BULK',
        locale: mail.locale,
        subject: mail.subject,
        html: mail.html,
      });
      result.sent += 1;
    } catch (error) {
      result.failed += 1;
      logger.error('Invitation reminder failed to send', { orgId: row.orgId, error: String(error) });
    }
  }
  return result;
}
