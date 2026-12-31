/**
 * The address book of an account (#2442) — the Prisma-aware half. The rule
 * (one primary by construction, the swap, the duplicate test) is
 * src/lib/companyContactsRule.ts; read its header first.
 *
 * Every write runs in ONE transaction that first takes the company row's lock
 * (`SELECT … FOR UPDATE`). Two concurrent "make primary" requests therefore
 * queue instead of interleaving, and neither can read a primary the other is
 * about to replace — the swap never loses or duplicates a person. A move locks
 * both companies, in id order, so two opposite moves cannot deadlock.
 *
 * Callers are the routes under src/app/api/companies/[id]/contacts, which
 * check the session, the ADMIN role, the `companies` capability and the tenant
 * before calling in; the company handed over is one they already found inside
 * the caller's tenant. The sales lead page (#3655, src/lib/salesLeadContact.ts)
 * writes the primary through `writePrimaryContactTx()` inside its own
 * transaction, after its own ownership and tenant checks.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  PRIMARY_CONTACT_ID,
  contactAsPrimary,
  emailTaken,
  hasPrimary,
  primaryAsContact,
  primarySwap,
  type ContactFields,
  type PrimaryColumns,
} from '@/lib/companyContactsRule';
import { isUniqueViolation } from '@/lib/prismaErrors';

/** The address is already in this account's address book. */
export class ContactEmailTaken extends Error {
  constructor() {
    super('duplicate_email');
  }
}

/** A lead is about this person (#4273): removing or moving them would leave the lead showing somebody else. */
export class ContactHasLead extends Error {
  constructor() {
    super('contact_has_lead');
  }
}

export type CompanyRef = { id: string; orgId: string | null };

export const CONTACT_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} as const;

const PRIMARY_SELECT = {
  id: true,
  orgId: true,
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  contactPosition: true,
} as const;

const CLEARED_PRIMARY: PrimaryColumns = {
  contactName: null,
  contactEmail: null,
  contactPhone: null,
  contactPosition: null,
};

type Tx = Prisma.TransactionClient;

async function lock(tx: Tx, companyIds: string[]): Promise<void> {
  for (const id of [...new Set(companyIds)].sort()) {
    await tx.$queryRaw`SELECT id FROM \`Company\` WHERE id = ${id} FOR UPDATE`;
  }
}

async function bookOf(tx: Tx, companyId: string) {
  const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: PRIMARY_SELECT });
  const rows = await tx.companyContact.findMany({ where: { companyId }, select: { id: true, email: true } });
  return { company, rows };
}

/** A unique-index race the read above could not see is the same answer. */
function rethrowDuplicate(e: unknown): never {
  if (isUniqueViolation(e)) throw new ContactEmailTaken();
  throw e;
}

/** Put a person into an account: its primary when it has none, else a row. */
async function place(tx: Tx, target: { id: string; orgId: string | null } & PrimaryColumns, contact: ContactFields) {
  if (!hasPrimary(target)) {
    await tx.company.update({ where: { id: target.id }, data: contactAsPrimary(contact) });
    return PRIMARY_CONTACT_ID;
  }
  const row = await tx.companyContact.create({
    data: { ...contact, companyId: target.id, orgId: target.orgId },
    select: { id: true },
  });
  return row.id;
}

/** The primary first, then the other contacts by name. */
export async function listCompanyContacts(companyId: string) {
  const [company, rows] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: PRIMARY_SELECT }),
    prisma.companyContact.findMany({ where: { companyId }, select: CONTACT_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
  ]);
  const primary = hasPrimary(company) ? { id: PRIMARY_CONTACT_ID, isPrimary: true, ...primaryAsContact(company) } : null;
  return [...(primary ? [primary] : []), ...rows.map((r) => ({ ...r, isPrimary: false }))];
}

/**
 * Add a contact INSIDE a caller's transaction (the account import): the same
 * lock and duplicate test. Null when the account already has the address.
 */
export async function addCompanyContactTx(tx: Tx, companyId: string, contact: ContactFields): Promise<string | null> {
  await lock(tx, [companyId]);
  const book = await bookOf(tx, companyId);
  return emailTaken(contact.email, book.company, book.rows) ? null : place(tx, book.company, contact);
}

/** Add a contact. The first contact of an account becomes its primary. */
export async function createCompanyContact(company: CompanyRef, contact: ContactFields): Promise<string> {
  return prisma
    .$transaction(async (tx) => {
      await lock(tx, [company.id]);
      const book = await bookOf(tx, company.id);
      if (emailTaken(contact.email, book.company, book.rows)) throw new ContactEmailTaken();
      return place(tx, book.company, contact);
    })
    .catch(rethrowDuplicate);
}

/**
 * Write the account's primary contact INSIDE a caller's transaction (#3655): the
 * same lock and the same duplicate test as every other write here, so a caller
 * that must change something else atomically (the sales lead page also syncs the
 * lead row) still goes through this one writer. Sets the primary whether or not
 * the account had one. Throws `ContactEmailTaken` when another contact of the
 * account already holds the address. Returns the columns as they were, and
 * whether anything was written (an identical primary writes nothing).
 */
export async function writePrimaryContactTx(
  tx: Tx,
  companyId: string,
  contact: ContactFields,
): Promise<{ before: PrimaryColumns; written: boolean }> {
  await lock(tx, [companyId]);
  const book = await bookOf(tx, companyId);
  const before: PrimaryColumns = {
    contactName: book.company.contactName,
    contactEmail: book.company.contactEmail,
    contactPhone: book.company.contactPhone,
    contactPosition: book.company.contactPosition,
  };
  // The primary's own current address is not a collision with itself.
  if (emailTaken(contact.email, { ...before, contactEmail: null }, book.rows)) throw new ContactEmailTaken();
  const next = contactAsPrimary(contact);
  const same = (Object.keys(next) as (keyof PrimaryColumns)[]).every((k) => (before[k] ?? null) === (next[k] ?? null));
  if (same) return { before, written: false };
  await tx.company.update({ where: { id: companyId }, data: next });
  return { before, written: true };
}

/**
 * Write one address-book row INSIDE a caller's transaction: the contact of a
 * lead that is about this person rather than the primary (#4273). Same lock and
 * duplicate test as `writePrimaryContactTx`. Null when the row is not in this
 * account.
 */
export async function writeContactRowTx(
  tx: Tx,
  companyId: string,
  contactId: string,
  contact: ContactFields,
): Promise<{ before: ContactFields } | null> {
  await lock(tx, [companyId]);
  const book = await bookOf(tx, companyId);
  const row = await tx.companyContact.findFirst({ where: { id: contactId, companyId }, select: CONTACT_SELECT });
  if (!row) return null;
  if (emailTaken(contact.email, book.company, book.rows, contactId)) throw new ContactEmailTaken();
  await tx.companyContact.update({ where: { id: contactId }, data: contact });
  return { before: { name: row.name, email: row.email, phone: row.phone, position: row.position } };
}

/** `ContactEmailTaken` for a unique-index race too — for callers that run their own transaction. */
export const asContactEmailTaken = rethrowDuplicate;

/** Edit a contact — a row, or the primary (`PRIMARY_CONTACT_ID`). */
export async function updateCompanyContact(companyId: string, contactId: string, contact: ContactFields): Promise<boolean> {
  return prisma
    .$transaction(async (tx) => {
      await lock(tx, [companyId]);
      const book = await bookOf(tx, companyId);
      if (contactId === PRIMARY_CONTACT_ID) {
        if (!hasPrimary(book.company)) return false;
        await writePrimaryContactTx(tx, companyId, contact);
        return true;
      }
      if (!book.rows.some((r) => r.id === contactId)) return false;
      if (emailTaken(contact.email, book.company, book.rows, contactId)) throw new ContactEmailTaken();
      await tx.companyContact.update({ where: { id: contactId }, data: contact });
      return true;
    })
    .catch(rethrowDuplicate);
}

/** Remove a contact; removing the primary clears the four columns. */
export async function deleteCompanyContact(companyId: string, contactId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lock(tx, [companyId]);
    if (contactId === PRIMARY_CONTACT_ID) {
      const { company } = await bookOf(tx, companyId);
      if (!hasPrimary(company)) return false;
      await tx.company.update({ where: { id: companyId }, data: CLEARED_PRIMARY });
      return true;
    }
    if (await tx.mentorshipRelation.count({ where: { contactId, companyId } })) throw new ContactHasLead();
    const { count } = await tx.companyContact.deleteMany({ where: { id: contactId, companyId } });
    return count > 0;
  });
}

/**
 * Make a row the primary contact: the row's person moves into the columns and
 * the previous primary becomes a new row. Returns false when the row is not
 * (or no longer) in this account — e.g. a second, concurrent request for the
 * same row, which finds it already consumed by the first.
 *
 * Leads keep their person (#4273). Without a lead of its own, the new primary
 * takes over the account's leads, as always. When a lead IS about the chosen
 * person, the leads that followed the previous primary are bound to that
 * person's new row — otherwise both would show the chosen one.
 */
export async function makeContactPrimary(companyId: string, contactId: string): Promise<boolean> {
  return prisma
    .$transaction(async (tx) => {
      await lock(tx, [companyId]);
      const row = await tx.companyContact.findFirst({ where: { id: contactId, companyId }, select: CONTACT_SELECT });
      if (!row) return false;
      const { company } = await bookOf(tx, companyId);
      const { primary, demoted } = primarySwap(company, row);
      const followers = (await tx.mentorshipRelation.count({ where: { contactId: row.id } }))
        ? await tx.mentorshipRelation.findMany({ where: { companyId, contactId: null }, select: { id: true } })
        : [];
      // The chosen person's own leads fall back to null = the primary (onDelete: SetNull).
      await tx.companyContact.delete({ where: { id: row.id } });
      await tx.company.update({ where: { id: companyId }, data: primary });
      if (demoted) {
        const previous = await tx.companyContact.create({ data: { ...demoted, companyId, orgId: company.orgId }, select: { id: true } });
        if (followers.length) {
          await tx.mentorshipRelation.updateMany({ where: { id: { in: followers.map((r) => r.id) } }, data: { contactId: previous.id } });
        }
      }
      return true;
    })
    .catch(rethrowDuplicate);
}

/**
 * People change jobs: move a contact — a row, or the primary — to another
 * account of the same tenant (the route checks the tenant). At the target it
 * becomes the primary when the target has none. Returns the contact's id at
 * the target, or null when it is not in the source account.
 */
export async function moveCompanyContact(fromCompanyId: string, contactId: string, toCompanyId: string): Promise<string | null> {
  return prisma
    .$transaction(async (tx) => {
      await lock(tx, [fromCompanyId, toCompanyId]);
      const source = await bookOf(tx, fromCompanyId);
      let person: ContactFields;
      if (contactId === PRIMARY_CONTACT_ID) {
        if (!hasPrimary(source.company)) return null;
        person = primaryAsContact(source.company);
      } else {
        const row = await tx.companyContact.findFirst({ where: { id: contactId, companyId: fromCompanyId }, select: CONTACT_SELECT });
        if (!row) return null;
        if (await tx.mentorshipRelation.count({ where: { contactId } })) throw new ContactHasLead();
        person = { name: row.name, email: row.email, phone: row.phone, position: row.position };
      }
      const target = await bookOf(tx, toCompanyId);
      if (emailTaken(person.email, target.company, target.rows)) throw new ContactEmailTaken();
      // A row joining an account that already has a primary keeps its id and
      // its createdAt: the same person, re-homed.
      if (contactId !== PRIMARY_CONTACT_ID && hasPrimary(target.company)) {
        await tx.companyContact.update({
          where: { id: contactId },
          data: { companyId: toCompanyId, orgId: target.company.orgId },
        });
        return contactId;
      }
      if (contactId === PRIMARY_CONTACT_ID) {
        await tx.company.update({ where: { id: fromCompanyId }, data: CLEARED_PRIMARY });
      } else {
        await tx.companyContact.delete({ where: { id: contactId } });
      }
      return place(tx, target.company, person);
    })
    .catch(rethrowDuplicate);
}
