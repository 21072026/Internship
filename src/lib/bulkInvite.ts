// Bulk invitations (#2070) — parsing and the ONE validator.
//
// Onboarding a 300-person programme used to mean 300 trips through the
// single-address form. This module turns one paste into a per-row verdict.
//
// THE INVARIANT: the dry run and the real run share this validator, so the
// dry run's `invitable` count is exactly what the real run creates for the
// same input. The CSV importer's dry run computes its verdict a second time
// (#1432) and drifts from the run it is supposed to predict — a preview you
// cannot trust is worse than no preview. Nothing here touches the database:
// the route gathers the facts (existing users, live invitations, seats) and
// hands them in, which is also what makes the invariant testable.
//
// Pure on purpose.
import { TEXT_LIMITS } from './textLimits';
import { CANDIDATE_IMPORT_COLUMNS } from './csvImport';
import { matchColumns, type ImportColumn } from './importColumns';
import { personRoleOf } from './importWords';
import { parseDelimited, sniffDelimiter, SUPPORTED_DELIMITERS } from './importPreview';

/** One paste, hard-capped. Beyond this the report says so instead of stalling. */
export const BULK_INVITE_MAX_ROWS = 5000;
/** Paste size cap, generous enough for 5 000 CSV rows. */
export const BULK_INVITE_MAX_CHARS = 500_000;

/**
 * ADMIN is deliberately absent: an admin seat is a one-at-a-time decision,
 * never something that arrives inside a pasted spreadsheet column.
 */
export const BULK_INVITE_ROLES = ['MENTOR', 'MENTEE'] as const;
export type BulkInviteRole = (typeof BULK_INVITE_ROLES)[number];

/**
 * Reserved domains that must never receive mail: the public demo's synthetic
 * accounts and the RFC-style placeholder people paste from examples. Sending
 * to either is at best noise and at worst the demo acting as an open relay.
 */
export const BULK_INVITE_UNMAILABLE_DOMAINS = ['demo.example.com', 'sample.invalid'] as const;

export type BulkInviteStatus = 'invite' | 'skip' | 'error';

export type BulkInviteReason =
  | 'invalid_email'
  | 'email_too_long'
  | 'name_too_long'
  | 'label_too_long'
  | 'admin_not_allowed'
  | 'invalid_role'
  | 'unmailable_domain'
  | 'duplicate_in_paste'
  | 'already_user'
  | 'needs_access'
  | 'already_invited'
  | 'too_many_rows'
  | 'send_failed';

export interface BulkInviteParsedRow {
  /** 1-based, one per person, counted after the optional header row. */
  row: number;
  email: string;
  fullName: string | null;
  /** Raw per-row role cell, unvalidated. */
  role: string | null;
  label: string | null;
}

export interface BulkInviteDuplicate {
  id: string;
  fullName: string;
  matchedOn: string[];
}

/** Mirrors the CSV importer's per-row report shape (`create` → `invite`). */
export interface BulkInviteReportRow {
  row: number;
  email: string;
  role: BulkInviteRole;
  status: BulkInviteStatus;
  reason?: BulkInviteReason;
  /** Look-alike existing mentees (#841) — warn-only, the row is still invitable. */
  possibleDuplicates?: BulkInviteDuplicate[];
  /**
   * Real run only: true only when a mail actually left the app. A SKIPPED
   * transport (demo mode, or an env with no SMTP_USER) does not throw, so
   * "the send did not fail" is NOT "the invitation was delivered" (#1431) —
   * absent on a dry run, false for a created-but-unmailed invitation.
   */
  emailSent?: boolean;
  /**
   * Real run only, and only for a created-but-unmailed row: the share link.
   * GET /api/invite deliberately withholds the token of any invitation that
   * carries an email address, so this response is the only place the admin
   * can still recover the link they now have to send by hand.
   */
  registerUrl?: string;
}

export interface BulkInviteContext {
  defaultRole: BulkInviteRole;
  /** Lowercased addresses that already have an account. */
  existingUserEmails: ReadonlySet<string>;
  /** Of those, the organization's own records nobody can sign in to yet: they need the sign-in link. */
  needsAccessEmails?: ReadonlySet<string>;
  /** Lowercased addresses with an unused, unexpired invitation. */
  pendingInviteEmails: ReadonlySet<string>;
}

// Same shape the CSV importer accepts — deliberately liberal, the mail
// transport is the real judge of deliverability.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The columns of a list with a header row; the person columns go by the names the candidate import knows. */
const COLUMNS: readonly ImportColumn[] = [
  ...CANDIDATE_IMPORT_COLUMNS.filter((c) => ['fullName', 'firstName', 'lastName', 'email'].includes(c.field)),
  { field: 'role', header: 'role', aliases: ['rol', 'rolle'] },
  { field: 'label', header: 'label', aliases: ['note', 'group', 'etiket', 'not', 'grup', 'notiz', 'gruppe'] },
];

/** `Ada Lovelace <ada@example.com>` — how a mail program copies a recipient. */
function mailbox(cell: string): { email: string; fullName: string } {
  const m = /^([^<>]*)<([^<>\s]+@[^<>\s]+)>$/.exec(cell.trim());
  return m ? { email: m[2], fullName: m[1].trim() } : { email: cell.trim(), fullName: '' };
}
const isMailbox = (cell: string) => EMAIL_RE.test(mailbox(cell).email);

/** The lines of a list without a header row. */
function readLine(values: string[]): Omit<BulkInviteParsedRow, 'row'>[] {
  const filled = values.filter(Boolean);
  // Several addresses on one line: a recipient list copied from a mail program.
  if (filled.length > 1 && filled.every(isMailbox)) return filled.map((cell) => person(cell));
  // "Name, address" is as common a pair of spreadsheet columns as the reverse.
  const [a = '', b = '', role = '', label = ''] = values;
  return [!isMailbox(a) && isMailbox(b) ? person(b, a, role, label) : person(a, b, role, label)];
}

function person(cell: string, fullName = '', role = '', label = ''): Omit<BulkInviteParsedRow, 'row'> {
  const box = mailbox(cell);
  return { email: box.email, fullName: fullName || box.fullName || null, role: role || null, label: label || null };
}

export interface ParsedBulkInvite {
  rows: BulkInviteParsedRow[];
  /** True when the paste held more than BULK_INVITE_MAX_ROWS usable lines. */
  truncated: boolean;
}

/**
 * Read a pasted or uploaded list on the shared import parser: comma, semicolon
 * (a German or Turkish Excel) or tab (cells copied from a spreadsheet), a BOM,
 * CRLF and blank lines. With a header row naming the e-mail column the columns
 * are found by name, in any order; without one a line is
 * `email[,fullName,role,label]`, and a bare address list is the one-column case.
 */
export function parseBulkInvite(text: string): ParsedBulkInvite {
  // The first line may be a bare address, so the first line that HAS a separator names it.
  const line = text.split(/\r?\n/).find((l) => SUPPORTED_DELIMITERS.some((d) => l.includes(d))) ?? '';
  const table = parseDelimited(text, { delimiter: sniffDelimiter(line) });
  const at = matchColumns(table.header, COLUMNS);

  let people: Omit<BulkInviteParsedRow, 'row'>[];
  if (at.email !== null) {
    people = table.rows.map(({ values }) => {
      const cell = (field: string) => (at[field] === null ? '' : (values[at[field]] ?? '').trim());
      const name = cell('fullName') || [cell('firstName'), cell('lastName')].filter(Boolean).join(' ');
      return person(cell('email'), name, cell('role'), cell('label'));
    });
  } else {
    const first = table.header.some(Boolean) ? [table.header] : [];
    people = [...first, ...table.rows.map((r) => r.values)].flatMap(readLine);
  }

  const truncated = people.length > BULK_INVITE_MAX_ROWS;
  return { truncated, rows: people.slice(0, BULK_INVITE_MAX_ROWS).map((p, i) => ({ row: i + 1, ...p })) };
}

function resolveRole(raw: string | null, fallback: BulkInviteRole): { role: BulkInviteRole; reason?: BulkInviteReason } {
  if (!raw) return { role: fallback };
  const upper = raw.trim().toUpperCase();
  if (upper === 'ADMIN') return { role: fallback, reason: 'admin_not_allowed' };
  const role = personRoleOf(raw);
  if (role) return { role };
  return { role: fallback, reason: 'invalid_role' };
}

/**
 * The single verdict function. Called once by the dry run and once by the real
 * run — never re-derived. Row order matters: "first one wins" for a duplicate
 * inside the paste, and seats are consumed top-down.
 */
export function validateBulkInvite(
  parsed: ParsedBulkInvite,
  ctx: BulkInviteContext,
): BulkInviteReportRow[] {
  const seen = new Set<string>();
  const report: BulkInviteReportRow[] = [];

  for (const raw of parsed.rows) {
    const { role, reason: roleReason } = resolveRole(raw.role, ctx.defaultRole);
    const email = raw.email.trim();
    const key = email.toLowerCase();
    const push = (status: BulkInviteStatus, reason?: BulkInviteReason) =>
      report.push({ row: raw.row, email, role, status, ...(reason ? { reason } : {}) });

    if (roleReason) {
      push('error', roleReason);
      continue;
    }
    if (!email || !EMAIL_RE.test(email)) {
      push('error', 'invalid_email');
      continue;
    }
    if (email.length > TEXT_LIMITS.invitationEmail) {
      // Left to the column this would be a Prisma P2000 surfacing as a 500 (#1432).
      push('error', 'email_too_long');
      continue;
    }
    if (raw.fullName && raw.fullName.length > TEXT_LIMITS.invitationFullName) {
      push('error', 'name_too_long');
      continue;
    }
    if (raw.label && raw.label.length > TEXT_LIMITS.invitationLabel) {
      push('error', 'label_too_long');
      continue;
    }
    if (BULK_INVITE_UNMAILABLE_DOMAINS.some((d) => key.endsWith(`@${d}`))) {
      push('skip', 'unmailable_domain');
      continue;
    }
    if (seen.has(key)) {
      push('skip', 'duplicate_in_paste');
      continue;
    }
    seen.add(key);
    if (ctx.existingUserEmails.has(key)) {
      push('skip', ctx.needsAccessEmails?.has(key) ? 'needs_access' : 'already_user');
      continue;
    }
    if (ctx.pendingInviteEmails.has(key)) {
      push('skip', 'already_invited');
      continue;
    }
    // No seat check (#1752): a bulk invitation is MENTOR/MENTEE only, and those
    // are the free core — never counted against a plan, never refused for one.
    push('invite');
  }

  return report;
}

export interface BulkInviteSummary {
  total: number;
  invitable: number;
  skipped: number;
  errors: number;
  /** Real run: invitations whose mail was actually delivered. 0 on a dry run. */
  emailed: number;
  /**
   * Real run: invitations that exist but were never mailed (demo mode, no SMTP
   * transport). They are created, not delivered — the banner has to say so,
   * and their links are in the report because nothing else will hand them back.
   */
  unsent: number;
}

export function summarizeBulkInvite(rows: readonly BulkInviteReportRow[]): BulkInviteSummary {
  const invited = rows.filter((r) => r.status === 'invite');
  return {
    total: rows.length,
    invitable: invited.length,
    skipped: rows.filter((r) => r.status === 'skip').length,
    errors: rows.filter((r) => r.status === 'error').length,
    emailed: invited.filter((r) => r.emailSent === true).length,
    unsent: invited.filter((r) => r.emailSent === false).length,
  };
}

/**
 * Run `worker` over `items` with at most `limit` in flight.
 *
 * NOT `Promise.all` over 300 addresses: that hands the SMTP relay 300
 * simultaneous connections, which is how one paste takes the mail transport
 * (and every other email the app sends) down with it.
 */
export async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const width = Math.max(1, Math.min(limit, items.length));
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < items.length) {
        const index = next++;
        await worker(items[index]);
      }
    }),
  );
}
