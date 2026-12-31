// The mailed links that open an account by themselves: "set a new password"
// (PasswordResetToken) and "sign me in" (LoginLinkToken). Both stay in the
// mailbox they were sent to, so whatever is meant to shut somebody out of an
// account, or moves the account to another mailbox, retires them as well.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

type Db = Pick<Prisma.TransactionClient, 'passwordResetToken' | 'loginLinkToken'>;

/** Sign-in links only: "sign out everywhere" must not cancel a first-password invitation. */
export async function retireLoginLinks(userId: string, db: Pick<Db, 'loginLinkToken'> = prisma): Promise<void> {
  await db.loginLinkToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
}

/** Both kinds: the password or the e-mail address of the account has changed. */
export async function retireMailedSignInLinks(userId: string, db: Db = prisma): Promise<void> {
  await db.passwordResetToken.updateMany({ where: { userId, used: false }, data: { used: true } });
  await retireLoginLinks(userId, db);
}
