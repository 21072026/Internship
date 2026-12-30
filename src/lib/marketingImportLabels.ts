// What the account import calls a changed column (#4371): the engine reports
// "funnelRecord.trialEndsAt" or "trial_ends_at", the screen shows the name the
// column mapping uses. The sentences around them are `importReasonText()`.

export interface ImportFieldWords {
  /** Field name → what the mapping calls it (`importFile.accountFields`). */
  fields: Record<string, string>;
  /** Parts of a change that are not a column of the file. */
  parts: Record<string, string>;
}

// The records' own names for what the file calls something else.
const SAME_AS: Record<string, string> = {
  fullName: 'contactName',
  email: 'contactEmail',
  phone: 'contactPhone',
  preferredLanguage: 'locale',
  referralSource: 'source',
  pipelineStatus: 'stage',
  startDate: 'customerSince',
  'estimated value (mrr)': 'mrr',
  value: 'mrr',
};

const camel = (s: string) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());

/** "funnelRecord.trialEndsAt", "trial_ends_at" and "trialEndsAt" are one column to the reader. */
export function importFieldLabel(name: string, words: ImportFieldWords): string {
  if (words.parts[name]) return words.parts[name];
  const bare = name.replace(/^(?:lead|funnelRecord)\./, '');
  const field = SAME_AS[bare] ?? camel(bare);
  return words.fields[field] ?? name;
}

export const importFieldLabels = (names: readonly string[], words: ImportFieldWords) =>
  [...new Set(names.map((n) => importFieldLabel(n, words)))].join(', ');
