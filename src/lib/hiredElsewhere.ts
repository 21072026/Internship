import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * The applications still open of people who were hired for another role since,
 * longest waiting first. One sent after the hire is a new search, and one
 * somebody moved after the hire is being pursued on purpose: neither counts.
 */
export async function openApplicationsOfHired(orgId: string, menteeId?: string): Promise<{ id: string; menteeId: string; hiredAt: Date }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT a.id, a.menteeId, h.hiredAt
    FROM \`Application\` a
    JOIN (
      SELECT menteeId, MAX(decidedAt) AS hiredAt
      FROM \`Application\`
      WHERE orgId = ${orgId} AND status = 'HIRED' AND decidedAt IS NOT NULL
      ${menteeId ? Prisma.sql`AND menteeId = ${menteeId}` : Prisma.empty}
      GROUP BY menteeId
    ) h ON h.menteeId = a.menteeId
    WHERE a.orgId = ${orgId} AND a.status = 'ACTIVE' AND a.createdAt < h.hiredAt
      AND NOT EXISTS (
        SELECT 1 FROM \`ApplicationEvent\` ev WHERE ev.applicationId = a.id AND ev.createdAt > h.hiredAt
      )
    ORDER BY h.hiredAt ASC, a.id ASC
  `);
}
