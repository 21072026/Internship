import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { raiseOfferEvent } from '@/lib/offerEvents';
import { notifyOfferWithdrawn } from '@/lib/offerNotify';

/**
 * The candidate withdrew, or an admin closed their application: the offer still
 * waiting for an answer is withdrawn with it. Withdrawing an offer is an admin's
 * action (canPerformAction(), src/lib/offers.ts), so an application closed by a
 * company or a mentor leaves it standing for the admin to decide.
 */
export async function withdrawOffersOfClosedApplication(applicationId: string, actorId: string): Promise<void> {
  const application = await prisma.application.findFirst({
    where: { id: applicationId, stage: { in: ['REJECTED', 'WITHDRAWN'] } },
    select: { orgId: true, requisitionId: true, menteeId: true, stage: true },
  });
  if (!application) return;
  const { orgId, requisitionId, menteeId, stage } = application;
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { role: true, email: true } });
  if (actor?.role !== 'ADMIN' && actorId !== menteeId) return;

  const open = await prisma.offer.findMany({
    where: { orgId, requisitionId, status: 'SENT', relation: { menteeId } },
    select: { id: true },
  });
  for (const { id } of open) {
    const changed = await prisma.offer.updateMany({ where: { id, orgId, status: 'SENT' }, data: { status: 'WITHDRAWN', decidedAt: new Date() } });
    if (changed.count !== 1) continue;
    await prisma.auditLog.create({ data: { actorId, action: 'offer.withdraw', targetId: id, orgId, detail: `application ${applicationId} ${stage}` } });
    await logActivity({
      action: 'offer.withdraw', actorId, actorEmail: actor?.email ?? null,
      targetType: 'offer', targetId: id, detail: `application ${stage}`, orgId,
    });
    await notifyOfferWithdrawn(id, actorId);
    await raiseOfferEvent('offer.withdrawn', { id, orgId, requisitionId, menteeId }, { id: actorId, type: 'user' });
  }
}
