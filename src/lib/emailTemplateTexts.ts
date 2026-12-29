// The e-mail templates of the targeted composer in every language, for the
// server pages that mount it (/admin/email, /mentor/email).
import { locales, type Locale } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';

export type EmailTemplateTexts = Record<Locale, Record<string, { subject: string; body: string }>>;

export function emailTemplateTexts(): EmailTemplateTexts {
  return Object.fromEntries(
    locales.map((l) => [
      l,
      Object.fromEntries(Object.entries(getDictionary(l).emailTemplates).map(([key, { subject, body }]) => [key, { subject, body }])),
    ]),
  ) as EmailTemplateTexts;
}
