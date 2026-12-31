// Which address a screen shows for a person (client-safe, no imports).
//
// A marketing lead's user row carries a generated stand-in address on the
// `import.local` domain — it can never sign in or be mailed — and its REAL
// address sits on its account (`Company.contactEmail`). A screen that lists
// people shows the real one; the stand-in is an implementation detail.
const STAND_IN_SUFFIX = '@import.local';

/** The address that reaches the person, or null: a stand-in without a real one behind it is nobody's mailbox. */
export function realEmail(email: string, accountContactEmail?: string | null): string | null {
  return email.toLowerCase().endsWith(STAND_IN_SUFFIX) ? accountContactEmail || null : email;
}
