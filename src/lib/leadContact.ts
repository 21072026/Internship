// Who a lead is about (#4273, docs/company-contacts.md § Leads) — the ONE
// reader of `MentorshipRelation.contactId`, dependency-free.
//
//   contactId null → the account's primary contact (`Company.contact*`), as for
//                    every lead before the column;
//   contactId set  → that person of the account's address book, and never the
//                    primary: a blank address there is blank, not the primary's.
import type { ContactFields, PrimaryColumns } from './companyContactsRule';

/** The person a lead is bound to, for a Prisma `select` on the relation. */
export const LEAD_CONTACT_SELECT = { id: true, name: true, email: true, phone: true, position: true } as const;

/**
 * The contact of one lead. `name` falls back to the lead row's own name, and the
 * phone of an unbound lead to the lead row's phone (a lead typed in without an
 * account contact).
 */
export function leadContactOf(
  bound: ContactFields | null | undefined,
  company: PrimaryColumns | null | undefined,
  lead: { fullName: string; phone: string | null },
): ContactFields {
  if (bound) return { name: bound.name || lead.fullName, email: bound.email, phone: bound.phone, position: bound.position };
  return {
    name: company?.contactName ?? lead.fullName,
    email: company?.contactEmail ?? null,
    phone: company?.contactPhone ?? lead.phone,
    position: company?.contactPosition ?? null,
  };
}

/** For a `select` on the lead PERSON (User): what `leadAddress()` reads. */
export const LEAD_ADDRESS_SELECT = {
  company: { select: { contactEmail: true } },
  menteeRelations: { where: { contactId: { not: null } }, select: { contact: { select: { email: true } } }, take: 1 },
} as const;

/** The real address of a lead person: the bound contact's, else the account's primary. */
export function leadAddress(person: {
  company?: { contactEmail: string | null } | null;
  menteeRelations?: readonly { contact?: { email: string | null } | null }[];
}): string | null {
  const bound = person.menteeRelations?.find((r) => r.contact)?.contact;
  return bound ? bound.email : (person.company?.contactEmail ?? null);
}

/** Relations whose contact's column matches: the bound person's, or the primary's for an unbound lead. */
export function leadContactWhere<T>(field: 'email' | 'phone', text: T) {
  const column = field === 'email' ? 'contactEmail' : 'contactPhone';
  return [{ contact: { [field]: text } }, { contactId: null, company: { [column]: text } }];
}

/** Lead persons whose real address matches. */
export function leadAddressWhere<T>(text: T) {
  return [
    { menteeRelations: { some: { contact: { email: text } } } },
    { company: { contactEmail: text }, menteeRelations: { none: { contactId: { not: null } } } },
  ];
}
