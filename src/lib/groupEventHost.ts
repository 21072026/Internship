import type { Session } from 'next-auth';
import { sessionCan } from '@/lib/authz';
import { prisma } from '@/lib/prisma';

/**
 * Who an admin names as the host of a group session: an active admin or mentor
 * of the organization. `undefined` when nobody else is named, or the caller may
 * not name one (a mentor hosts their own); `null` for an unknown person.
 */
export async function namedHost(session: Session, orgId: string | null, wanted: string | null | undefined, current: string): Promise<string | null | undefined> {
  if (!wanted || wanted === current || !(await sessionCan(session, 'program.write'))) return undefined;
  const host = await prisma.user.findFirst({ where: { id: wanted, orgId, role: { in: ['ADMIN', 'MENTOR'] }, isActive: true }, select: { id: true } });
  return host?.id ?? null;
}
