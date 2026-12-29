import { prisma } from '@/lib/prisma';
import { newMailedToken } from '@/lib/mailedToken';

const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Issue a single-use email-verification token for a user, invalidating any
 * previous unused ones. Returns the raw token for the email link.
 */
export async function createEmailVerificationToken(userId: string) {
  await prisma.emailVerificationToken.updateMany({
    where: { userId, used: false },
    data: { used: true },
  });
  const { raw, stored } = newMailedToken();
  await prisma.emailVerificationToken.create({
    data: { token: stored, userId, expiresAt: new Date(Date.now() + TTL_MS) },
  });
  return raw;
}
