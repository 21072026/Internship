// The two decisions about an account with several leads (#4273), dependency-free
// and unit-tested (scripts/test/second-lead.test.mjs).

/** Are these one person? By address when both have one, else by phone key. */
export function samePerson(email: string | null, phoneKey: string, otherEmail: string | null, otherPhoneKey: string): boolean {
  if (email && otherEmail) return email.toLowerCase() === otherEmail.toLowerCase();
  return !!phoneKey && phoneKey === otherPhoneKey;
}

/**
 * Which record an ACCOUNT-level event (docs/integrations/account-events.md) is
 * about, records newest first. One open record, or none: that one, else the
 * newest closed one — as always, and also when no open record has a contact of
 * its own (two open records of one contact, from before #4273: the newest).
 * Several people's leads: the only one that is a trial
 * or a customer. When that is not exactly one, the event names nobody's lead and
 * moves nothing: `'unclear'`.
 */
export function accountEventRecord<T extends { id: string; status: string; contactId: string | null; trialStartedAt: Date | null; trialEndsAt: Date | null }>(
  records: readonly T[],
  everWon: ReadonlySet<string>,
): T | null | 'unclear' {
  const open = records.filter((r) => r.status === 'ACTIVE');
  if (open.length < 2 || open.every((r) => !r.contactId)) return open[0] ?? records[0] ?? null;
  const customers = open.filter((r) => r.trialStartedAt || r.trialEndsAt || everWon.has(r.id));
  return customers.length === 1 ? customers[0] : 'unclear';
}
