import { prisma } from '@/lib/prisma';
import { notify } from '@/lib/notify';
import { notificationLink } from '@/lib/notificationLink';

/**
 * Tell a person that something is theirs now. Nobody hears about what they gave
 * to themselves, and an account that is switched off is not written to.
 */
export async function noticeOwner(
  userId: string | null | undefined,
  actorId: string,
  what: { kind: 'project'; id: string; name: string } | { kind: 'requisition'; id: string; title: string },
): Promise<void> {
  if (!userId || userId === actorId) return;
  const person = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
  if (!person?.isActive) return;
  if (what.kind === 'project') {
    await notify(userId, 'project.ownerAssigned', { project: what.name }, notificationLink(person.role, 'project', { projectId: what.id }));
  } else {
    await notify(userId, 'requisition.ownerAssigned', { title: what.title }, notificationLink(person.role, 'requisition', { requisitionId: what.id }));
  }
}
