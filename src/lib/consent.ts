import { prisma } from '@/lib/prisma';
import { aiTasksUnderConsent } from '@/lib/ai/tasks';
import { defaultOrgId } from '@/lib/defaultOrg';
import type { ConsentType, Prisma } from '@prisma/client';

// Reusable consent helpers (EPIC B2). A consent is active when it has been
// granted and not since revoked. Gates optional processing (e.g. AI CV parsing).

export async function hasConsent(userId: string, type: ConsentType): Promise<boolean> {
  const c = await prisma.userConsent.findUnique({
    where: { userId_type: { userId, type } },
    select: { grantedAt: true, revokedAt: true },
  });
  return !!c?.grantedAt && !c.revokedAt;
}

/**
 * Grant or withdraw. A withdrawal also deletes what was collected or generated
 * under the consent, in the same transaction (#4575): the switch means "stop
 * and forget", not "stop from here on".
 */
export async function setConsent(userId: string, type: ConsentType, granted: boolean) {
  const now = new Date();
  const [row] = await prisma.$transaction([
    prisma.userConsent.upsert({
      where: { userId_type: { userId, type } },
      create: {
        userId,
        type,
        grantedAt: granted ? now : null,
        revokedAt: granted ? null : now,
      },
      update: granted ? { grantedAt: now, revokedAt: null } : { revokedAt: now },
    }),
    ...(granted ? [] : await withdrawalOps(userId, type)),
  ]);
  return row;
}

/**
 * What exists only because this consent was given. Which AI tasks a consent
 * covers is read from the task registry, so a new task is covered by naming its
 * consent there. A row in `UserConsent` for anything else (the talent pool, the
 * mentor directory) gates a view and leaves nothing behind; a testimonial is
 * unpublished by the route.
 */
async function withdrawalOps(userId: string, type: ConsentType): Promise<Prisma.PrismaPromise<unknown>[]> {
  if (type === 'ACTIVITY_TRACKING') return [prisma.pageView.deleteMany({ where: { userId } })];
  const tasks = aiTasksUnderConsent(type);
  if (!tasks.length) return [];
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
  const orgId = user?.orgId ?? (await defaultOrgId());
  return [
    prisma.aiArtifact.deleteMany({ where: { subjectUserId: userId, taskId: { in: tasks } } }),
    // A conversation's catch-up quotes everyone in it and names no subject: the
    // org's copies go, as they do for an erasure. They are a one-day cache.
    prisma.aiArtifact.deleteMany({ where: { orgId, subjectUserId: null, taskId: { in: tasks } } }),
    ...(tasks.includes('profile_digest') ? [prisma.profileDigest.deleteMany({ where: { userId } })] : []),
  ];
}

export async function getConsents(userId: string): Promise<Record<string, boolean>> {
  const rows = await prisma.userConsent.findMany({
    where: { userId },
    select: { type: true, grantedAt: true, revokedAt: true },
  });
  const out: Record<string, boolean> = {};
  for (const r of rows) out[r.type] = !!r.grantedAt && !r.revokedAt;
  return out;
}
