import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { CLOSED_ROLE_STATUSES } from '@/lib/applications';

const GRACE_MS = 86_400_000;

/**
 * Interviews that took place more than a day ago without a scorecard panel, and
 * nobody has said what came of them: the application is open and has not moved
 * since. Longest waiting first, one row per application. With a panel the
 * desk asks for the scores and the decision instead (src/lib/panelsToDecide.ts);
 * a closed role and an offer made since are counted or answered elsewhere.
 */
export async function interviewsWithoutResult(orgId: string, now = new Date()): Promise<{ id: string; heldAt: Date }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT a.id, MAX(r.scheduledAt) AS heldAt
    FROM \`InterviewRequest\` r
    JOIN \`Application\` a ON a.requisitionId = r.requisitionId AND a.menteeId = r.menteeId AND a.orgId = r.orgId
    JOIN \`Requisition\` q ON q.id = r.requisitionId
    WHERE r.orgId = ${orgId} AND r.status = 'SCHEDULED' AND r.panelId IS NULL
      AND a.status = 'ACTIVE' AND a.stage <> 'OFFER'
      AND q.status NOT IN (${Prisma.join([...CLOSED_ROLE_STATUSES])})
      AND NOT EXISTS (
        SELECT 1 FROM \`ApplicationEvent\` ev WHERE ev.applicationId = a.id AND ev.createdAt > r.scheduledAt
      )
      AND NOT EXISTS (
        SELECT 1 FROM \`InterviewPanel\` p WHERE p.orgId = r.orgId AND p.subjectId = r.menteeId AND p.createdAt > r.createdAt
      )
      AND NOT EXISTS (
        SELECT 1 FROM \`Offer\` o JOIN \`MentorshipRelation\` m ON m.id = o.relationId
        WHERE m.menteeId = r.menteeId AND o.requisitionId = r.requisitionId AND o.createdAt > r.scheduledAt
      )
    GROUP BY a.id
    HAVING heldAt < ${new Date(now.getTime() - GRACE_MS)}
    ORDER BY heldAt ASC, a.id ASC
  `);
}
