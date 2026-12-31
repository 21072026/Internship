import { defaultLocale, type Locale } from '@/i18n/config';
import { readerLocale } from '@/i18n/requestLocale';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { prisma } from '@/lib/prisma';

// The language an account's mails are written in is `User.preferredLanguage`.
// The register, signup and application forms store it; an account made any other
// way (Google or Microsoft, single sign-on, an import, the API) has none, and its
// owner read the app in their language while every mail came in English.

/**
 * The language to store for the person behind this request, or null when there is
 * nothing to store: no language read, the default (an empty column already means
 * it, and stays open to a later link in another language), or the public demo,
 * whose accounts are shared by visitors of every language.
 */
export async function languageToRemember(): Promise<Locale | null> {
  if (IS_DEMO_MODE) return null;
  const locale = await readerLocale();
  return locale === defaultLocale ? null : locale;
}

/** On a sign-in: fill in an empty preference, never replace one. */
export async function rememberSignInLanguage(userId: string): Promise<void> {
  const locale = await languageToRemember();
  if (!locale) return;
  await prisma.user.updateMany({ where: { id: userId, preferredLanguage: null }, data: { preferredLanguage: locale } });
}
