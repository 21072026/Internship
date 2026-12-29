import { prisma } from '@/lib/prisma';

/**
 * Toggle or change one person's reaction on a message. One reaction per person
 * and message: the same emoji again takes it back, another one replaces it.
 * Returns whether the reaction is on afterwards.
 *
 * The emoji is compared here and never in SQL. The column's collation
 * (utf8mb4_unicode_ci) gives every character outside the BMP the same weight,
 * so in MySQL '👍' = '🎉' is TRUE: a lookup by the (message, user, emoji) key
 * found the OLD reaction, and changing it removed it instead.
 *
 * Who may react is the caller's check.
 */
export async function toggleMessageReaction(messageId: string, userId: string, emoji: string): Promise<boolean> {
  const mine = await prisma.messageReaction.findMany({ where: { messageId, userId }, select: { emoji: true } });
  const remove = prisma.messageReaction.deleteMany({ where: { messageId, userId } });
  if (mine.some((r) => r.emoji === emoji)) {
    await remove;
    return false;
  }
  await prisma.$transaction([remove, prisma.messageReaction.create({ data: { messageId, userId, emoji } })]);
  return true;
}
