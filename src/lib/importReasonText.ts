// The row notes of the account import and the Klaviyo sync, and the reason a
// roster feed was paused, in the reader's language.
//
// The engines write their reasons in English: they also land in the CLI report,
// in stored runs and in the log, and a file is planned once for every reader. So
// the wording is chosen where it is READ, from the shape of the sentence. The
// file's own values and column names inside it are carried over untouched. A
// sentence with no entry (a database error, a run stored by an older build) is
// shown as it was written, never hidden.
//
// Client-safe and dependency-free. `scripts/test/import-reason-text.test.mjs`
// reads the engines' source and fails on a reason that has no entry here.

/** `[dictionary key, the sentence, …names]`: the n-th group fills the n-th placeholder. */
const REASONS: ReadonlyArray<readonly [key: string, pattern: RegExp, ...names: string[]]> = [
  // Marketing accounts: the row itself (makeMarketingValidator)
  ['nameRequired', /^name is required$/],
  ['countryCode', /^country must be an ISO-3166-1 alpha-2 code, got "(.*)"$/, 'value'],
  ['vatShort', /^vat_id is too short to be an identity: "(.*)"$/, 'value'],
  ['localeUnknown', /^locale must be one of (.*?), got "(.*)"$/, 'list', 'value'],
  ['stageUnknown', /^stage "(.*)" is not one of this organization's pipeline stages \((.*)\)$/, 'value', 'list'],
  ['transactionsWhole', /^monthly_transactions must be a whole number, got "(.*)"$/, 'value'],
  ['mrrCurrency', /^mrr is not in euros: "(.*)"$/, 'value'],
  ['mrrNumber', /^mrr is not a number: "(.*)"$/, 'value'],
  ['mrrNegative', /^mrr must not be negative: "(.*)"$/, 'value'],
  ['mrrLarge', /^mrr is too large: "(.*)"$/, 'value'],
  ['channelUnknown', /^channel "(.*)" is not a known sales channel \((.*)\)$/, 'value', 'list'],
  ['emailInvalid', /^(contact_email|owner_email) is not an address: "(.*)"$/, 'field', 'value'],
  ['emailReserved', /^contact_email is on a reserved stand-in domain: "(.*)"$/, 'value'],
  ['dateInvalid', /^(\w+) must be an ISO date \(YYYY-MM-DD, or a date-time with a zone\) between (\S+) and (\S+), got "(.*)"$/, 'field', 'from', 'to', 'value'],
  ['trialOrder', /^trial_ends_at is before trial_started_at$/],
  ['contractStage', /^contract_ends_at is only for a (\S+) row \(got stage "(.*)"\)$/, 'stage', 'value'],
  ['tooLong', /^(\w+) is longer than (\d+) characters$/, 'field', 'max'],
  // …against the accounts that exist and the rows before it (diffMarketingAccounts)
  ['externalShared', /^external_id "(.*)" is carried by (\d+) accounts of this organization — merge them in the app first$/, 'value', 'count'],
  ['externalVsVat', /^external_id "(.*)" and vat_id name two different accounts$/, 'value'],
  ['externalDiffers', /^external_id "(.*)" differs from the external id "(.*)" of the account this row matches$/, 'value', 'other'],
  ['externalOtherVat', /^external_id "(.*)" is given to row (\d+) with a different vat_id$/, 'value', 'row'],
  ['externalDiffersRow', /^external_id "(.*)" differs from the external_id row (\d+) gives the same account$/, 'value', 'row'],
  ['externalTaken', /^external_id "(.*)" is already given to a different account by row (\d+)$/, 'value', 'row'],
  ['extraContact', /^added as another contact of the account in row (\d+)$/, 'row'],
  ['extraNoAccount', /^the account of row (\d+) was not written$/, 'row'],
  ['duplicateRow', /^duplicate account in file \(first seen at row (\d+)\)$/, 'row'],
  ['duplicateName', /^duplicate account in file \(matches (\d+) earlier rows by name; add a country or vat_id\)$/, 'count'],
  ['ambiguous', /^ambiguous: (\d+) existing accounts are named "(.*)" — add a country or vat_id column$/, 'count', 'value'],
  // …and its funnel record (planFunnel)
  ['notStored', /^([\w, ]+) not stored: the row places no funnel record$/, 'fields'],
  ['stageNoEmail', /^stage "(.*)" not placed: the row has no primary contact e-mail$/, 'value'],
  ['stageNoContact', /^stage "(.*)" not placed: the row has no contact e-mail and no phone number$/, 'value'],
  ['stageOtherContact', /^stage "(.*)" not placed: the account has a contact with an e-mail address, and the row names none$/, 'value'],
  ['stageOwnerUnknown', /^stage "(.*)" not placed: owner_email "(.*)" is not a user of this organization$/, 'value', 'owner'],
  ['stageContactTaken', /^stage "(.*)" not placed: contact (\S+) is already the lead of row (\d+)$/, 'value', 'contact', 'row'],
  ['valueLeftAlone', /^left alone: estimated value \(mrr\)$/],
  ['trialKeeps', /^trial_ends_at would be before trial_started_at \(the record keeps its (.*); fix the file or run with overwrite\)$/, 'fields'],
  ['trialWouldInvert', /^trial_ends_at would be before trial_started_at$/],
  ['trialFromStart', /^trial_ends_at is blank: the default trial window applies \((\d+) days from trial_started_at\)$/, 'days'],
  ['trialFromToday', /^trial_ends_at is blank: the default trial window applies \((\d+) days from the import day\)$/, 'days'],
  ['trialNoEnd', /^the record is in TRIAL_ACTIVE with no trial end and trial_ends_at is blank: no trial reminder will be sent until one is set$/],
  ['trialPast', /^trial_ends_at is in the past \((\S+)\): the record will move to TRIAL_EXPIRED on the next sweep$/, 'date'],
  ['trialWindowPast', /^the default trial window is in the past \((\S+)\): the record will move to TRIAL_EXPIRED on the next sweep$/, 'date'],
  ['otherOwner', /^(.+) already has an active owner in this organization — transfer the record instead of importing it \(already_mentored\)$/, 'contact'],
  // Klaviyo sync (mapProfile, planning, the writer)
  ['profileNoId', /^profile without a usable id$/],
  ['profileWrongType', /^not a profile \((.*)\)$/, 'value'],
  ['profileEmpty', /^profile carries no address, phone or name$/],
  ['profileTwice', /^the same profile appears twice in one page$/],
  ['profileMatchedNew', /^matched an account this sync creates$/],
  ['profileNameTaken', /^an account of this name already exists for another contact$/],
  ['profileLater', /^not placed in this run; the next sync reads it again$/],
  ['profileUnreadable', /^unreadable profile$/],
  // Roster feed: why the schedule stopped (rosterFeedRunner)
  ['feedPaused', /^Paused after (\d+) failed runs in a row\. Last error: ([\s\S]*)$/, 'count', 'error'],
  // Any of them: a value the app holds that the file does not overwrite
  ['leftAlone', /^left alone: (.+)$/, 'fields'],
];

/** A row diff appends this to a conflict it found inside the file itself. */
const IN_FILE = ' (conflicts with an earlier row of this file)';

/** How a screen names what the engine writes as a key; without it the key stays. */
export interface ReasonNames {
  /** A list of changed columns ("funnelRecord.trialEndsAt, country"). */
  fields?: (names: string[]) => string;
  /** One stage key. */
  stage?: (key: string) => string;
}

/** The words of a file's stage column that no stage of the organization has, each once, as the file writes them. */
export function unknownStageWords(reasons: readonly (string | undefined)[]): string[] {
  const pattern = REASONS.find(([key]) => key === 'stageUnknown')![1];
  const words = new Map<string, string>();
  for (const reason of reasons) {
    const word = reason && pattern.exec(reason)?.[1];
    if (word && !words.has(word.toLowerCase())) words.set(word.toLowerCase(), word);
  }
  return [...words.values()];
}

/** Which stage keys a sentence holds: `value`, `stage` and, for the refusal, the allowed `list`. */
const STAGE_NOTES = new Set(['stageUnknown', 'stageNoEmail', 'stageNoContact', 'stageOtherContact', 'stageOwnerUnknown', 'stageContactTaken', 'contractStage']);

function named(key: string, name: string, raw: string, names: ReasonNames): string {
  if (name === 'fields' && names.fields) return names.fields(raw.split(', '));
  if (STAGE_NOTES.has(key) && names.stage && ['value', 'stage', 'list'].includes(name)) return raw.split(', ').map(names.stage).join(', ');
  return raw;
}

function one(sentence: string, copy: Record<string, string>, show: ReasonNames): string | null {
  for (const [key, pattern, ...names] of REASONS) {
    const match = pattern.exec(sentence);
    const text = match && copy[key];
    // One pass, so a value that itself looks like a placeholder stays a value.
    if (match && text) return text.replace(/\{(\w+)\}/g, (all, name: string) => {
      const raw = match[names.indexOf(name) + 1 || match.length];
      return raw === undefined ? all : named(key, name, raw, show);
    });
  }
  return null;
}

/** `reason` in the words of `copy` (`t.importReasons`), or unchanged when unknown. `show` names columns and stages. */
export function importReasonText(reason: string, copy: Record<string, string>, show: ReasonNames = {}): string {
  const inFile = reason.endsWith(IN_FILE);
  const sentence = inFile ? reason.slice(0, -IN_FILE.length) : reason;
  const whole = one(sentence, copy, show);
  // A row that still lands joins its notes with "; ". The whole sentence is tried
  // first because a single refusal may carry a semicolon of its own; "left alone"
  // is the one open-ended pattern, so a joined note is always split.
  if (whole !== null && !(sentence.startsWith('left alone: ') && sentence.includes('; '))) {
    return inFile ? `${whole} ${copy.inFile}` : whole;
  }
  const parts = sentence.split('; ');
  return parts.length > 1 ? parts.map((part) => one(part, copy, show) ?? part).join('; ') : reason;
}
