import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { notifyEvent } from '@/lib/notifications/router';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { verticalFor } from '@/lib/verticalContext';

// The two ends of "your account is waiting for a quick review". The sign-in
// page promises a mail the moment the account is opened, so opening it sends
// one; and whoever has to open it hears of it by mail, not only from the bell.

/**
 * A sign-up nobody has decided on. `pendingApproval` alone is not enough: it is
 * also set on an unconfirmed account an admin switched off (accountActivation.ts).
 */
export const WAITING_FOR_REVIEW = { isActive: false, pendingApproval: true, deactivatedBy: null } as const;

/** Which of these accounts wait for a decision AND can sign in once they get it. Ask before the write. */
export async function waitingForReview(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.user.findMany({ where: { id: { in: userIds }, ...WAITING_FOR_REVIEW, emailVerified: true }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** The mail the sign-in page promised. Never to a lead or customer of a sales organization: none of them signs in. Never throws. */
export async function tellAccountOpened(userId: string): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true, role: true, isActive: true } });
    if (!user?.isActive) return;
    if (user.role !== 'ADMIN' && user.role !== 'MENTOR' && user.orgId && (await verticalFor(user.orgId)) === 'MARKETING') return;
    await notifyEvent(userId, 'signup.approved', {}, { orgId: user.orgId, dedupeKey: `signup-approved:${userId}` });
  } catch (error) {
    logger.error('Account-opened notice failed', { error });
  }
}

/** `mailOnly` where the bell rang already, at the registration. Never throws. */
export async function tellReviewers(user: { id: string; fullName: string; orgId: string | null }, { mailOnly = false } = {}): Promise<void> {
  try {
    await notifyEvent(await tenantAdminIds(user.orgId), 'signup.pendingApproval', { name: user.fullName }, {
      orgId: user.orgId,
      dedupeKey: `signup-pending:${user.id}`,
      ...(mailOnly ? { channels: ['email' as const] } : {}),
    });
  } catch (error) {
    logger.error('Pending sign-up notice failed', { error });
  }
}
