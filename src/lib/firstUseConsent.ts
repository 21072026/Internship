import { prisma } from '@/lib/prisma';
import { isPendingActivation } from '@/lib/menteeAccount';

/**
 * Whether the person choosing a password still has to accept the privacy notice.
 *
 * An account somebody else opened (a mentor, an admin, the /apply form) carries
 * no `consentAt`, and the retention review reads nothing else: without this the
 * person's data was never up for review. A person who registered has accepted
 * already, and an ordinary "forgot password" never asks.
 */
export async function consentDueFor(user: { id: string; password: string; consentAt: Date | null }): Promise<boolean> {
  if (user.consentAt) return false;
  if (isPendingActivation(user)) return true;
  return (await prisma.passwordResetToken.count({ where: { userId: user.id, purpose: 'SET_INITIAL' } })) > 0;
}

/** The auditable half of that answer, the record a registration writes. For a transaction. */
export function recordPrivacyConsent(userId: string, version: string, at: Date) {
  return prisma.userConsent.upsert({
    where: { userId_type: { userId, type: 'PRIVACY_POLICY' } },
    create: { userId, type: 'PRIVACY_POLICY', version, grantedAt: at },
    update: { version, grantedAt: at, revokedAt: null },
  });
}
