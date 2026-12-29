// Who looks after an account (#4162): `Company.accountOwnerId`.
//
// Before this column an account had no owner of its own: "my accounts" meant
// "accounts one of my records points at", so an account without an open record
// belonged to nobody and disappeared from everybody's list. The column names
// one person; a record keeps its own owner (`MentorshipRelation.mentorId`),
// and handing over the one never moves the other.
//
// `myAccountsWhere` is the ONE meaning of "mine": /sales/accounts, the account
// page's own-book scope and the "my accounts" filter of GET /api/companies.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { findLeadOwner } from '@/lib/leadOwner';

/** The accounts this person looks after, or has a record of their own at. */
export function myAccountsWhere(userId: string, tenant: TenantWhere): Prisma.CompanyWhereInput {
  return { OR: [{ accountOwnerId: userId }, { mentorships: { some: withinTenant({ mentorId: userId }, tenant) } }] };
}

export type AccountOwnerOutcome =
  | { ok: true; changed: boolean; owner: { id: string; fullName: string } | null }
  | { ok: false; status: 404 | 400; code: 'not_found' | 'invalid_owner' };

/**
 * Name (or clear) the owner of one account of `orgId`. Whoever may own a lead
 * may own an account: an active ADMIN/MENTOR of the same org (findLeadOwner).
 */
export async function setAccountOwner(orgId: string, companyId: string, ownerId: string | null): Promise<AccountOwnerOutcome> {
  const company = await prisma.company.findFirst({ where: { id: companyId, orgId }, select: { accountOwnerId: true } });
  if (!company) return { ok: false, status: 404, code: 'not_found' };
  const target = ownerId ? await findLeadOwner(orgId, ownerId) : null;
  if (ownerId && !target) return { ok: false, status: 400, code: 'invalid_owner' };
  const owner = target
    ? await prisma.user.findUnique({ where: { id: target.id }, select: { id: true, fullName: true } })
    : null;
  if (company.accountOwnerId === (owner?.id ?? null)) return { ok: true, changed: false, owner };
  await prisma.company.updateMany({ where: { id: companyId, orgId }, data: { accountOwnerId: owner?.id ?? null } });
  return { ok: true, changed: true, owner };
}

/** One screen of accounts; the list page's largest page size. */
export const MAX_OWNER_BATCH = 100;

/** The same for several accounts at once; `changed` names the ones that had another owner. */
export async function setAccountOwners(
  orgId: string,
  companyIds: string[],
  ownerId: string | null,
): Promise<{ ok: true; ownerId: string | null; changed: string[] } | { ok: false; code: 'invalid_owner' }> {
  const target = ownerId ? await findLeadOwner(orgId, ownerId) : null;
  if (ownerId && !target) return { ok: false, code: 'invalid_owner' };
  const next = target?.id ?? null;
  const rows = await prisma.company.findMany({ where: { id: { in: companyIds }, orgId }, select: { id: true, accountOwnerId: true } });
  const changed = rows.filter((r) => r.accountOwnerId !== next).map((r) => r.id);
  if (changed.length > 0) await prisma.company.updateMany({ where: { id: { in: changed }, orgId }, data: { accountOwnerId: next } });
  return { ok: true, ownerId: next, changed };
}
