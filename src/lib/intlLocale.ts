/**
 * The BCP 47 tag a stored preferredLanguage renders dates in (#1422).
 *
 * A file of its own because client components need only this: imported from
 * interviewRequests.ts it brought that file's validation library into the
 * browser with it.
 */
export function intlLocaleFor(preferredLanguage: string | null | undefined): string {
  switch (preferredLanguage) {
    case 'tr':
      return 'tr-TR';
    case 'de':
      return 'de-DE';
    default:
      return 'en-GB';
  }
}
