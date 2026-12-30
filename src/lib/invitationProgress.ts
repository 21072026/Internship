import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withinTenant } from '@/lib/tenantFilter';

/** How far the invitations of one role got: people in, links still open, links that ran out unanswered. */
export interface InvitationProgress {
  joined: number;
  waiting: number;
  expired: number;
}

/**
 * For the first-run panel (#1751). Sending invitations changes nothing else an
 * admin can see: the people appear only once they accept, so until then the
 * dashboard read as if nothing had been done.
 */
export async function invitationProgress(role: 'MENTOR' | 'MENTEE', tenant: Parameters<typeof withinTenant>[1], now = new Date()): Promise<InvitationProgress> {
  const open = { role, used: false, revokedAt: null };
  const [joined, waiting, expired] = await Promise.all([
    prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ role, sampleData: false }, tenant) }),
    prisma.invitationToken.count({ where: withinTenant<Prisma.InvitationTokenWhereInput>({ ...open, expiresAt: { gt: now } }, tenant) }),
    prisma.invitationToken.count({ where: withinTenant<Prisma.InvitationTokenWhereInput>({ ...open, expiresAt: { lte: now } }, tenant) }),
  ]);
  return { joined, waiting, expired };
}
