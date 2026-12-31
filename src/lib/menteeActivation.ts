// Turning a mentee record into a login: the link its owner sets a first
// password with. Server-only. The one-person form (PATCH
// /api/mentor/mentees/[id]) and the list action (POST
// /api/admin/candidates/bulk, sendAccess) both send through here; who may ask,
// and that the record has never had a password, is checked by the caller.
import { createPasswordResetToken } from '@/lib/passwordReset';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { sendPasswordResetEmail } from '@/services/emailService';
import { logger } from '@/lib/logger';

export async function sendActivationLink(
  person: { id: string; email: string; fullName: string; orgId: string | null; preferredLanguage: string | null },
  /** The sender's language: a record that has never been an account has not chosen one. */
  fallbackLocale: string | null | undefined,
): Promise<{ emailSent: boolean; setPasswordUrl: string }> {
  const token = await createPasswordResetToken(person.id, 'SET_INITIAL');
  const setPasswordUrl = `${await appOriginForOrg(person.orgId)}/auth/reset?token=${token}`;
  try {
    const outcome = await sendPasswordResetEmail({
      to: person.email,
      token,
      fullName: person.fullName,
      purpose: 'SET_INITIAL',
      orgId: person.orgId,
      locale: person.preferredLanguage ?? fallbackLocale,
    });
    return { emailSent: mailIsOnItsWay(outcome), setPasswordUrl };
  } catch (error) {
    logger.error('Mentee activation email failed', { error });
    return { emailSent: false, setPasswordUrl };
  }
}
