// Whose published work a public page lists: everybody's on our own hosts, one
// organization's on its own verified domain. Everything filtered with it is
// public already; the host only narrows what a visitor sees (hostOrgRule.ts).
// SERVER-ONLY (Prisma).
import { headers } from 'next/headers';
import { programmeForHost } from '@/lib/joinLink';
import { requestHostHeader } from '@/lib/publicHostOrg';

/** A Prisma `where` fragment for a row with an `orgId`. */
export async function publicOrgWhere(): Promise<{ orgId?: string }> {
  const programme = await programmeForHost(requestHostHeader(await headers()));
  // A tenant without a programme has none of this work, and never shows ours.
  if (!programme) return { orgId: 'none' };
  return programme.ours ? {} : { orgId: programme.id };
}
