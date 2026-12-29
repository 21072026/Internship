import { prisma } from './db';
import { newMailedToken } from '../../src/lib/mailedToken';

/**
 * The link of a mail that is not delivered in tests. Only a digest is stored,
 * so the row gets a fresh token and the raw value comes back.
 */
export async function linkTokenFor(model: 'passwordResetToken' | 'emailVerificationToken', id: string): Promise<string> {
  const { raw, stored } = newMailedToken();
  if (model === 'passwordResetToken') await prisma.passwordResetToken.update({ where: { id }, data: { token: stored } });
  else await prisma.emailVerificationToken.update({ where: { id }, data: { token: stored } });
  return raw;
}
