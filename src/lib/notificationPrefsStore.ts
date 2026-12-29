import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

// The ONE read-modify-write of `User.notificationPrefs`.
//
// The column is a single JSON blob shared by surfaces that know nothing of each
// other: the category switches and e-mail groups on /account, the channel matrix
// and quiet hours, the footer link, a mail client's one-click POST and the
// newsletter link. Each of them reads the blob, changes its own key and writes
// the whole thing back. Without a lock, two of those overlapping both read the
// old blob and the second write erases the first one's key — an unsubscribe the
// person saw succeed and that never took effect. A plain transaction does not
// prevent it: InnoDB's REPEATABLE READ gives both a snapshot, not a turn.
//
// So the row is locked first (`SELECT … FOR UPDATE`), and the blob is read after
// that, inside the same transaction: the second writer waits, then reads what the
// first one wrote.

export type PrefsBlob = Record<string, unknown>;

/** A stored value that is not a plain object means "nothing recorded". */
export function prefsBlob(raw: unknown): PrefsBlob {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as PrefsBlob) } : {};
}

/** Take the row's lock. Call it before the first read of the transaction. */
export async function lockUserPrefs(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM \`User\` WHERE id = ${userId} FOR UPDATE`;
}

/**
 * Change some keys of one account's preferences. `change` gets a copy of the
 * stored blob and returns the new one. Null when the account does not exist.
 */
export async function updateNotificationPrefs(
  userId: string,
  change: (prefs: PrefsBlob) => PrefsBlob,
): Promise<{ email: string; emailNotifications: boolean; notificationPrefs: unknown } | null> {
  return prisma.$transaction(async (tx) => {
    await lockUserPrefs(tx, userId);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { notificationPrefs: true } });
    if (!user) return null;
    return tx.user.update({
      where: { id: userId },
      data: { notificationPrefs: { ...change(prefsBlob(user.notificationPrefs)) } as Prisma.InputJsonValue },
      select: { email: true, emailNotifications: true, notificationPrefs: true },
    });
  });
}
