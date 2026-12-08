// A partner's customer by NAME, not only by number (#4079). PURE.
//
// Two sources, one display rule:
// - `sourceName` — what the upstream source system calls the account: the event's
//   `contact.company_name`. Deliberately NOT the contact person's name: the partner
//   reads this, and a person's name would put a private individual on a partner's
//   screen (the rule the admin label has followed since #3352). Written by the
//   account-event ingest on every event that carries a company name (and later by
//   the unified import), so a rename on the product side arrives here too.
// - `partnerLabel` — an admin's own wording (#3352). It always wins: an admin who
//   wrote "Acme (Berlin shop)" meant it.
// Both the admin screens and the partner portal show `customerLabel()`; a
// customer with neither still shows its reference alone.

export const CUSTOMER_NAME_MAX = 160;

/** The company name an event's contact gives the account, or null. */
export function customerNameFrom(contact: { company_name?: string | null } | null | undefined): string | null {
  const company = (contact?.company_name ?? '').replace(/\s+/g, ' ').trim();
  return company ? company.slice(0, CUSTOMER_NAME_MAX) : null;
}

/** What a screen shows next to the reference: the admin's label, else the source's name. */
export function customerLabel(c: { partnerLabel: string | null; sourceName: string | null }): string | null {
  return c.partnerLabel ?? c.sourceName ?? null;
}
