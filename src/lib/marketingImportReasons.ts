// The marketing import's row notes in the reader's language (#4371). The engine
// writes English sentences (the CLI prints them, tests pin them); the screen
// recognises each one here and fills the translated template with the same
// values. A sentence nobody listed is shown as sent, never hidden.
// scripts/test/import-file.test.mjs runs the validator and the planner's
// sentences through this list.

/** Pattern → key in `peopleImport.marketingImport.reasons`, and what its groups are. */
const RULES: [RegExp, string, ('value' | 'field' | 'fields' | 'n' | 'date' | 'stage' | 'stages')[]][] = [
  [/^name is required$/, 'nameRequired', []],
  [/^country must be an ISO.* got "(.*)"$/, 'country', ['value']],
  [/^vat_id is too short to be an identity: "(.*)"$/, 'vatShort', ['value']],
  [/^locale must be one of (.*), got "(.*)"$/, 'locale', ['n', 'value']],
  [/^stage "(.*)" is not one of this organization's pipeline stages \((.*)\)$/, 'stage', ['value', 'stages']],
  [/^monthly_transactions must be a whole number, got "(.*)"$/, 'transactions', ['value']],
  [/^mrr is not in euros: "(.*)"$/, 'mrrCurrency', ['value']],
  [/^mrr (?:is not a number|must not be negative|is too large): "(.*)"$/, 'mrr', ['value']],
  [/^channel "(.*)" is not a known sales channel \((.*)\)$/, 'channel', ['value', 'n']],
  [/^(contact_email|owner_email) is not an address: "(.*)"$/, 'email', ['field', 'value']],
  [/^contact_email is on a reserved stand-in domain: "(.*)"$/, 'standIn', ['value']],
  [/^(\w+) must be an ISO date .* got "(.*)"$/, 'date', ['field', 'value']],
  [/^trial_ends_at is before trial_started_at$/, 'trialOrder', []],
  [/^trial_ends_at would be before trial_started_at(?: \(.*\))?$/, 'trialOrderStored', []],
  [/^contract_ends_at is only for a \w+ row \(got stage "(.*)"\)$/, 'contractStage', ['value']],
  [/^(\w+) is longer than (\d+) characters$/, 'tooLong', ['field', 'n']],
  [/^external_id "(.*)" is carried by (\d+) accounts of this organization — .*$/, 'externalMany', ['value', 'n']],
  [/^external_id "(.*)" and vat_id name two different accounts(?: \(conflicts with an earlier row of this file\))?$/, 'externalVat', ['value']],
  [/^external_id "(.*)" differs from the external id "(.*)" of the account this row matches(?: \(conflicts with an earlier row of this file\))?$/, 'externalDiffers', ['value', 'n']],
  [/^external_id "(.*)" is given to row (\d+) with a different vat_id$/, 'externalRowVat', ['value', 'n']],
  [/^external_id "(.*)" differs from the external_id row (\d+) gives the same account$/, 'externalRow', ['value', 'n']],
  [/^external_id "(.*)" is already given to a different account by row (\d+)$/, 'externalTaken', ['value', 'n']],
  [/^duplicate account in file \(first seen at row (\d+)\)$/, 'duplicate', ['n']],
  [/^duplicate account in file \(matches (\d+) earlier rows by name; .*\)$/, 'duplicateMany', ['n']],
  [/^ambiguous: (\d+) existing accounts are named "(.*)" — .*$/, 'ambiguous', ['n', 'value']],
  [/^(.*) already has an active owner in this organization — .*$/, 'otherOwner', ['value']],
  [/^left alone: (.*)$/, 'leftAlone', ['fields']],
  [/^(.*) not stored: the row places no funnel record$/, 'datesNotStored', ['fields']],
  [/^stage "(.*)" not placed: the row has no primary contact e-mail$/, 'noContact', ['stage']],
  [/^stage "(.*)" not placed: owner_email "(.*)" is not a user of this organization$/, 'unknownOwner', ['stage', 'n']],
  [/^stage "(.*)" not placed: contact (.*) is already the lead of row (\d+)$/, 'contactTwice', ['stage', 'date', 'n']],
  [/^trial_ends_at is blank: the default trial window applies \((\d+) days from trial_started_at\)$/, 'trialDefaultStart', ['n']],
  [/^trial_ends_at is blank: the default trial window applies \((\d+) days from the import day\)$/, 'trialDefault', ['n']],
  [/^the record is in TRIAL_ACTIVE with no trial end.*$/, 'trialNoEnd', []],
  [/^(?:trial_ends_at|the default trial window) is in the past \((.*)\): .*$/, 'trialPast', ['date']],
];

export interface ReasonWords {
  reasons: Record<string, string>;
  /** Field name → what the mapping calls it (`importFile.accountFields`). */
  fields: Record<string, string>;
  /** Parts of a change that are not a column of the file. */
  parts: Record<string, string>;
  /** Stage key → its name in this pipeline; the engine's note lists keys. */
  stages?: Record<string, string>;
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
export function importFieldLabel(name: string, words: ReasonWords): string {
  if (words.parts[name]) return words.parts[name];
  const bare = name.replace(/^(?:lead|funnelRecord)\./, '');
  const field = SAME_AS[bare] ?? camel(bare);
  return words.fields[field] ?? name;
}

export const importFieldLabels = (names: readonly string[], words: ReasonWords) =>
  [...new Set(names.map((n) => importFieldLabel(n, words)))].join(', ');

function one(reason: string, words: ReasonWords): string | null {
  for (const [re, key, groups] of RULES) {
    const m = re.exec(reason);
    const template = m && words.reasons[key];
    if (!m || !template) continue;
    const filled: Record<string, string> = {};
    groups.forEach((g, i) => {
      const v = m[i + 1] ?? '';
      const stageName = (key: string) => words.stages?.[key] ?? key;
      if (g === 'stage') filled.value = stageName(v);
      else if (g === 'stages') filled.n = v.split(', ').map(stageName).join(', ');
      else filled[g] = g === 'field' ? importFieldLabel(v, words) : g === 'fields' ? importFieldLabels(v.split(', '), words) : v;
    });
    return template.replace(/\{(\w+)\}/g, (all, name: string) => filled[name] ?? all);
  }
  return null;
}

export function importReasonText(reason: string, words: ReasonWords): string {
  // Warnings are joined with "; ", which one refusal also has inside it.
  const pieces = reason.split('; ');
  const translated = pieces.map((p) => one(p, words));
  if (translated.every((p) => p !== null)) return translated.join(' ');
  return one(reason, words) ?? pieces.map((p, i) => translated[i] ?? p).join('; ');
}
