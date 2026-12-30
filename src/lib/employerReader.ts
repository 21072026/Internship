import 'server-only';
import { prisma } from '@/lib/prisma';
import { requestSession } from '@/lib/requestSession';
import { hasSessionCookie } from '@/lib/sessionCookie';

/**
 * Who reads a public employer page, for what it offers them: a visitor signs in
 * or registers, a candidate applies, the company's own people edit it, and for
 * everybody else (mentor, admin, another company) there is nothing to do there.
 * Presentation only: every target checks the reader itself.
 */
export type EmployerReader = 'visitor' | 'candidate' | 'owner' | 'other';

export async function employerReader(orgId: string | null, slug?: string): Promise<EmployerReader> {
  // An expired cookie is a visitor too, so the cookie alone does not decide.
  const user = (await hasSessionCookie()) ? (await requestSession())?.user : null;
  if (!user) return 'visitor';
  if (user.role === 'MENTEE') return 'candidate';
  if (user.role !== 'COMPANY' || !user.companyId || !orgId || !slug) return 'other';
  const own = await prisma.company.findFirst({ where: { id: user.companyId, orgId, slug }, select: { id: true } });
  return own ? 'owner' : 'other';
}
