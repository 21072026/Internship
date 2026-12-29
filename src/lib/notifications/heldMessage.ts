// Is a new-message push or mail that waited for quiet hours still news (#4513)?
//
// Unlike a push sent at once, this one can be overtaken: the thread was read or
// muted meanwhile, the message was deleted, or a later message in the same
// thread waits too. A night of messages is one push per thread, the latest.
import { prisma } from '@/lib/prisma';

export type HeldMessageSkip = 'already_read' | 'muted' | 'superseded';

export async function heldMessageSkip(
  messageId: string,
  userId: string,
  channel: string,
  /** The ledger identities a push about this message can have (router.ts). */
  ledgerKeys: (messageId: string) => string[],
  now: Date = new Date(),
): Promise<HeldMessageSkip | null> {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { conversationId: true, relationId: true, readAt: true, createdAt: true, deletedForEveryoneAt: true },
  });
  if (!message || message.deletedForEveryoneAt) return 'superseded';

  if (message.conversationId) {
    // A group has no per-person `readAt`: the reader's own cursor decides.
    const seat = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: message.conversationId, userId } },
      select: { lastReadAt: true, mutedUntil: true },
    });
    if (seat?.mutedUntil && seat.mutedUntil > now) return 'muted';
    if (seat?.lastReadAt && seat.lastReadAt >= message.createdAt) return 'already_read';
  } else if (message.readAt) {
    return 'already_read';
  }

  // Each mail carries its own message (#4516); a later one does not replace it.
  if (channel === 'email') return null;

  const newer = await prisma.message.findMany({
    where: {
      ...(message.conversationId ? { conversationId: message.conversationId } : { relationId: message.relationId }),
      createdAt: { gt: message.createdAt },
      senderId: { not: userId },
      deletedForEveryoneAt: null,
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true },
  });
  return (await laterPush(userId, newer, ledgerKeys)) ? 'superseded' : null;
}

/** The same question for a support message (#4525). Its `readAt` is the other side's. */
export async function heldSupportSkip(
  supportMessageId: string,
  userId: string,
  ledgerKeys: (messageId: string) => string[],
): Promise<HeldMessageSkip | null> {
  const message = await prisma.supportMessage.findUnique({
    where: { id: supportMessageId },
    select: { ticketId: true, readAt: true, createdAt: true },
  });
  if (!message) return 'superseded';
  if (message.readAt) return 'already_read';
  const newer = await prisma.supportMessage.findMany({
    where: { ticketId: message.ticketId, createdAt: { gt: message.createdAt }, senderId: { not: userId } },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true },
  });
  return (await laterPush(userId, newer, ledgerKeys)) ? 'superseded' : null;
}

/** Only a later push that is on its way or arrived replaces an earlier one. */
async function laterPush(userId: string, newer: { id: string }[], ledgerKeys: (messageId: string) => string[]): Promise<boolean> {
  if (newer.length === 0) return false;
  const count = await prisma.notificationDelivery.count({
    where: { userId, dedupeKey: { in: newer.flatMap((m) => ledgerKeys(m.id)) }, status: { in: ['QUEUED', 'SENT'] } },
  });
  return count > 0;
}
