export const locales = ['en', 'tr', 'de'] as const;
export type Locale = (typeof locales)[number];
/** Each language by its own name, for a menu that offers them. */
export const localeNames: Record<Locale, string> = { en: 'English', tr: 'Türkçe', de: 'Deutsch' };
export const defaultLocale: Locale = 'en';
export const LOCALE_COOKIE = 'locale';

export function isLocale(v: string | null | undefined): v is Locale {
  return !!v && (locales as readonly string[]).includes(v);
}
