// The wording a survey of one organization is written in (#4624), in every
// language. Server only: it reads the organization's product and its own terms.
import { locales, type Locale } from '@/i18n/config';
import { emailDictionary } from '@/i18n/emailDictionary';
import type { SurveyTexts } from '@/lib/surveyTemplateInput';

export async function orgSurveyTexts(orgId: string | null | undefined): Promise<SurveyTexts> {
  const texts = await Promise.all(locales.map(async (l: Locale) => [l, await emailDictionary(l, orgId)] as const));
  return Object.fromEntries(texts) as SurveyTexts;
}
