import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { CLOSED_ROLE_STATUSES } from '@/lib/applications';

/**
 * The open applications of one organization whose last offer came to nothing
 * (declined, lapsed or withdrawn), longest waiting first: somebody makes a new
 * offer or closes the application. A draft or a live offer is an answer on its
 * way; an application moved after the offer ended was the answer. An interview
 * stage on a closed role is counted with that role (`closedRoles`).
 */
export async function applicationsWithEndedOffer(orgId: string): Promise<{ id: string; offerStatus: string; position: string; endedAt: Date }[]> {
  return prisma.$queryRaw(Prisma.sql`
    SELECT a.id, o.status AS offerStatus, o.position, COALESCE(o.decidedAt, o.updatedAt) AS endedAt
    FROM \`Application\` a
    JOIN \`Requisition\` q ON q.id = a.requisitionId
    JOIN \`MentorshipRelation\` r ON r.menteeId = a.menteeId
    JOIN \`Offer\` o ON o.relationId = r.id AND o.requisitionId = a.requisitionId
    WHERE a.orgId = ${orgId} AND a.status = 'ACTIVE' AND o.orgId = ${orgId}
      AND o.status IN ('DECLINED', 'EXPIRED', 'WITHDRAWN')
      AND (a.stage = 'OFFER' OR q.status NOT IN (${Prisma.join([...CLOSED_ROLE_STATUSES])}))
      AND NOT EXISTS (
        SELECT 1 FROM \`Offer\` other
        JOIN \`MentorshipRelation\` r2 ON r2.id = other.relationId
        WHERE r2.menteeId = a.menteeId AND other.requisitionId = a.requisitionId AND other.id <> o.id
          AND (other.status IN ('DRAFT', 'SENT', 'ACCEPTED') OR other.createdAt > o.createdAt
            OR (other.createdAt = o.createdAt AND other.id > o.id))
      )
      AND NOT EXISTS (
        SELECT 1 FROM \`ApplicationEvent\` ev
        WHERE ev.applicationId = a.id AND ev.createdAt > COALESCE(o.decidedAt, o.updatedAt)
      )
    ORDER BY endedAt ASC, a.id ASC
  `);
}
