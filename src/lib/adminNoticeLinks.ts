import { personHref } from '@/lib/personHref';

/**
 * Where a notice about ONE record takes an administrator: to that record, also
 * after a colleague handled it. The queue a round-up opens (`inquiryQueue`, …)
 * lists only what still waits. A name, never an address: the link is stored.
 */

/** Short enough for `Notification.link` (500) once encoded; the lists match part of a name.
 *  Half an emoji, which a form can post, would make encodeURIComponent throw. */
const term = (name: string) => encodeURIComponent(Array.from(name.trim()).slice(0, 30).join('').replace(/[\ud800-\udfff]/gu, '').trim());

export function inquiryHref(companyName: string): string {
  return `/admin/company-inquiries?status=ALL&search=${term(companyName)}`;
}

type Person = { id: string; role: string; fullName: string };

/** The person's own page, else their row in the user list. */
export function accountHref(person: Person, capabilities: { mentorship: boolean }): string {
  return personHref('ADMIN', person, capabilities) ?? `/admin/users?search=${term(person.fullName)}`;
}

/** The documents on the owner's page; `/admin/documents` holds the templates. */
export function documentOwnerHref(owner: Person | null): string {
  if (!owner) return '/admin/documents';
  return `${accountHref(owner, { mentorship: true })}${owner.role === 'MENTEE' ? '#documents' : ''}`;
}
