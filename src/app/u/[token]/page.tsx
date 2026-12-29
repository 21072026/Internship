import { locales, type Locale } from '@/i18n/config';
import { requestDictionary } from '@/i18n/server';
import { UnsubscribeClient, type UnsubscribeTexts } from './UnsubscribeClient';

// The page is read signed out, so the locale it must render in only arrives
// with the API answer. Its own two namespaces therefore travel in every
// language — and nothing else does: importing the dictionary in the client
// component put all of it, in all languages, into the browser bundle.
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const texts = Object.fromEntries(
    await Promise.all(
      locales.map(async (l) => {
        const { unsubscribe, emailGroups } = (await requestDictionary(l)).t;
        return [l, { unsubscribe, emailGroups }] as const;
      }),
    ),
  ) as Record<Locale, UnsubscribeTexts>;
  return <UnsubscribeClient token={token} texts={texts} />;
}
