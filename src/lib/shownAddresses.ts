// Records of people as a list route returns them, each with the address that
// reaches them: a marketing lead's row holds a generated stand-in
// (src/lib/leadEmail.ts). Blank when there is none. Server-only.
import { prisma } from '@/lib/prisma';
import { LEAD_ADDRESS_SELECT, leadAddress } from '@/lib/leadContact';
import { realEmail } from '@/lib/leadEmail';

export async function withRealEmails<T extends { id: string; email: string }>(records: readonly T[]): Promise<T[]> {
  const standIns = [...new Set(records.filter((r) => realEmail(r.email) === null).map((r) => r.id))];
  if (standIns.length === 0) return [...records];
  const people = await prisma.user.findMany({ where: { id: { in: standIns } }, select: { id: true, ...LEAD_ADDRESS_SELECT } });
  const real = new Map(people.map((p) => [p.id, leadAddress(p)]));
  return records.map((r) => ({ ...r, email: realEmail(r.email, real.get(r.id)) ?? '' }));
}
