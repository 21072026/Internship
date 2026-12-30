// One text exists in several versions, each in several locales, and one locale of
// a version is the binding one. Which row a reader is shown is the same rule for
// the contributor terms and for a programme's mentoring agreement. Pure.

export interface VersionedTextRow {
  key: string;
  version: string;
  locale: string;
  isAuthoritative: boolean;
  body: string;
  effectiveFrom: Date;
}

export interface ActiveVersionedText extends VersionedTextRow {
  /** The locale that actually binds, when the reader is shown a translation. */
  authoritativeLocale: string | null;
}

/**
 * The text in force from `rows` (already in force, newest first), preferring the
 * reader's locale and falling back to the authoritative text rather than to
 * nothing: being shown the binding English is correct; being shown an empty page
 * because no Turkish translation exists is not.
 */
export function pickActiveText(rows: readonly VersionedTextRow[], locale: string): ActiveVersionedText | null {
  if (rows.length === 0) return null;

  // Newest effective version wins; within it, pick the reader's locale.
  const newest = rows[0];
  const sameVersion = rows.filter((r) => r.version === newest.version);
  const authoritative = sameVersion.find((r) => r.isAuthoritative) ?? null;
  const chosen = sameVersion.find((r) => r.locale === locale) ?? authoritative ?? newest;

  return {
    key: chosen.key,
    version: chosen.version,
    locale: chosen.locale,
    isAuthoritative: chosen.isAuthoritative,
    body: chosen.body,
    effectiveFrom: chosen.effectiveFrom,
    authoritativeLocale: authoritative && authoritative.locale !== chosen.locale ? authoritative.locale : null,
  };
}
