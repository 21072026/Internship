// A note on an account (#4162): the rule, dependency-free, so a unit test loads
// it under plain Node.
//
// A call with the company itself — its switchboard, its bookkeeping — belongs
// to no lead, and `InteractionLog` hangs off one. This is where it goes. It is
// deliberately NOT a contact with a lead: a record's last contact, the
// first-contact stage advance, the interaction counts and the billing meter never
// read it. The company list does: "last contact" there is the company's.

export const ACCOUNT_NOTE_KINDS = ['NOTE', 'CALL', 'EMAIL', 'MEETING'] as const;
/** The kinds that were a contact with the company; a plain note is not one. */
export const ACCOUNT_CONTACT_KINDS = ['CALL', 'EMAIL', 'MEETING'] as const;
export type AccountNoteKind = (typeof ACCOUNT_NOTE_KINDS)[number];

export type ParsedAccountNote =
  | { ok: true; kind: AccountNoteKind; body: string; happenedAt: Date }
  | { ok: false; code: 'empty' | 'too_long' | 'invalid_kind' | 'invalid_date' | 'date_in_future' };

/** A minute of clock difference between the browser and the server is not "the future". */
const CLOCK_SKEW_MS = 60_000;

/** The words, what kind of thing it was and when — now, when the body names no time. */
export function parseAccountNote(raw: unknown, now: Date, maxLength: number): ParsedAccountNote {
  const input = (raw && typeof raw === 'object' ? raw : {}) as { kind?: unknown; body?: unknown; happenedAt?: unknown };
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!body) return { ok: false, code: 'empty' };
  if (body.length > maxLength) return { ok: false, code: 'too_long' };
  const kind = input.kind ?? 'NOTE';
  if (!(ACCOUNT_NOTE_KINDS as readonly unknown[]).includes(kind)) return { ok: false, code: 'invalid_kind' };
  if (input.happenedAt == null) return { ok: true, kind: kind as AccountNoteKind, body, happenedAt: now };
  const happenedAt = typeof input.happenedAt === 'string' ? new Date(input.happenedAt) : new Date(NaN);
  if (Number.isNaN(happenedAt.getTime()) || happenedAt.getUTCFullYear() < 2000) return { ok: false, code: 'invalid_date' };
  if (happenedAt.getTime() > now.getTime() + CLOCK_SKEW_MS) return { ok: false, code: 'date_in_future' };
  return { ok: true, kind: kind as AccountNoteKind, body, happenedAt };
}

export interface AccountNoteFacts {
  /** They look after the account or have a record of their own at it (myAccountsWhere). */
  mine: boolean;
  /** An admin with `company.write`, or the sales dispatcher. */
  manages: boolean;
  /** An admin who may read accounts, or a reader the org lets see a colleague's record in full. */
  readsAll: boolean;
}

export function mayWriteAccountNote(facts: AccountNoteFacts): boolean {
  return facts.mine || facts.manages;
}

export function mayReadAccountNotes(facts: AccountNoteFacts): boolean {
  return mayWriteAccountNote(facts) || facts.readsAll;
}

/** The author takes back their own while they may still write here; whoever manages the account, any. */
export function mayDeleteAccountNote(facts: AccountNoteFacts, note: { authorId: string | null }, userId: string): boolean {
  return facts.manages || (facts.mine && note.authorId === userId);
}

/** Words belong to whoever wrote them: the author corrects their own, nobody else's. An erased note stays empty. */
export function mayEditAccountNote(facts: AccountNoteFacts, note: { authorId: string | null; body: string }, userId: string): boolean {
  return mayWriteAccountNote(facts) && note.authorId === userId && note.body !== '';
}

/** A company's last contact: the later of the one with its records and the one with itself. */
export function laterContact(a: Date | undefined, b: Date | undefined): Date | null {
  if (!a || !b) return a ?? b ?? null;
  return a > b ? a : b;
}
