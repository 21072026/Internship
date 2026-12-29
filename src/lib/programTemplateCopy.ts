import { programTemplate } from './programTemplates';

/** The localized name/description pair a picker shows for one template. */
export interface ProgramTemplateCopy {
  name: string;
  desc: string;
}

/**
 * A template's name and description in the reader's language. Kept out of
 * programTemplates.ts on purpose: that module reaches every signed-in page
 * through the stage labels (#4445), and names and descriptions are UI copy that
 * lives in the dictionary (`programTemplates.items`, EN/TR/DE, parity enforced by
 * `npm run check:i18n`), exactly like `featureCatalog`. Structurally typed so
 * both the server `Dictionary` and the client one satisfy it.
 */
export function programTemplateCopy(
  dict: { programTemplates: { items: Record<string, ProgramTemplateCopy> } },
  key: string
): ProgramTemplateCopy | null {
  // Resolve the template first, so this helper and `programTemplate()` can
  // never disagree — and so a prototype member name ("constructor",
  // "toString") cannot index its way out of the plain dictionary object and
  // return an inherited function where the signature promises null.
  if (!programTemplate(key)) return null;
  return Object.prototype.hasOwnProperty.call(dict.programTemplates.items, key)
    ? dict.programTemplates.items[key] ?? null
    : null;
}
