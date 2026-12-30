import { prisma } from '@/lib/prisma';

/**
 * The source a SOURCE user represents (their own sourceId). Read by the
 * session's own user id, so no org filter is needed.
 */
export async function ownSourceId(userId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { sourceId: true, role: true } });
  return u?.role === 'SOURCE' ? u.sourceId : null;
}
