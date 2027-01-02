// The administration's own notes about a person (PersonNote). Server-only.
// Kept apart from RelationNote, which a mentor of the pair reads too: these are
// read by admins alone, and a person without a pair can have them.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { GrantLike } from '@/lib/programScopeRule';
import { programPeopleWhere } from '@/lib/programScopeRule';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

type TenantSession = Parameters<typeof tenantWhere>[0];

/** The person, when this admin's lists show them; anyone else reads as missing. */
export async function notedPerson(session: TenantSession, id: string, grants: readonly GrantLike[] | undefined) {
  return prisma.user.findFirst({
    where: withinTenant<Prisma.UserWhereInput>({ AND: [{ id }, grants ? programPeopleWhere(grants) : {}] }, await tenantWhere(session)),
    select: { id: true, orgId: true },
  });
}
