import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * The interview panels of one organization that wait for a decision, longest
 * waiting first: every score is in (or the panel was closed), no outcome is
 * recorded, and the candidate still has an open application that nobody has
 * moved since — a stage moved by hand was the decision. A newer panel for the
 * same candidate replaces an older one.
 *
 * Raw, because "every member has a submitted scorecard of their own" compares
 * two tables row by row, which a Prisma `where` cannot say. `isPanelComplete()`
 * (src/lib/interviewPanel.ts) is the same rule for one loaded panel.
 */
export async function panelsToDecide(orgId: string): Promise<{ id: string; readyAt: Date }[]> {
  return prisma.$queryRaw<{ id: string; readyAt: Date }[]>(Prisma.sql`
    SELECT ready.id, ready.readyAt
    FROM (
      SELECT p.id, p.subjectId,
        COALESCE(p.closedAt, (SELECT MAX(e.submittedAt) FROM \`Evaluation\` e WHERE e.panelId = p.id)) AS readyAt
      FROM \`InterviewPanel\` p
      WHERE p.orgId = ${orgId}
        AND p.outcome IS NULL
        AND (
          p.closedAt IS NOT NULL
          OR (
            EXISTS (SELECT 1 FROM \`InterviewPanelMember\` m WHERE m.panelId = p.id)
            AND NOT EXISTS (
              SELECT 1 FROM \`InterviewPanelMember\` m
              WHERE m.panelId = p.id
                AND NOT EXISTS (
                  SELECT 1 FROM \`Evaluation\` e
                  WHERE e.panelId = p.id AND e.authorId = m.userId AND e.submittedAt IS NOT NULL
                )
            )
          )
        )
        AND NOT EXISTS (
          SELECT 1 FROM \`InterviewPanel\` newer
          WHERE newer.orgId = p.orgId AND newer.subjectId = p.subjectId AND newer.createdAt > p.createdAt
        )
    ) ready
    WHERE EXISTS (
      SELECT 1 FROM \`Application\` a
      WHERE a.orgId = ${orgId} AND a.menteeId = ready.subjectId AND a.status = 'ACTIVE'
        AND NOT EXISTS (
          SELECT 1 FROM \`ApplicationEvent\` ev WHERE ev.applicationId = a.id AND ev.createdAt > ready.readyAt
        )
    )
    ORDER BY ready.readyAt ASC, ready.id ASC
  `);
}

/** The Prisma half of "this interview was not called off", for a panel `where`. */
export const NOT_CALLED_OFF = {
  NOT: [{ interviewRequest: { is: { status: 'CANCELLED' } } }, { meeting: { is: { status: 'CANCELLED' as const } } }],
};

/** An interviewer has this long after the interview before the desk calls the score late. */
const SCORE_GRACE_MS = 86_400_000;

/**
 * The interview panels of one organization whose interview is more than a day
 * ago and that still miss somebody's scorecard, longest waiting first. Same two
 * limits as above: the newest panel of the candidate, and a candidate who still
 * has an open application. Without a date the panel counts from the day it was
 * convened. An interview that was called off waits for nobody.
 */
export async function panelsMissingScores(orgId: string, now = new Date()): Promise<{ id: string; since: Date; missing: number }[]> {
  const rows = await prisma.$queryRaw<{ id: string; since: Date; missing: bigint }[]>(Prisma.sql`
    SELECT p.id, COALESCE(p.scheduledAt, p.createdAt) AS since, COUNT(*) AS missing
    FROM \`InterviewPanel\` p
    JOIN \`InterviewPanelMember\` m ON m.panelId = p.id
    LEFT JOIN \`InterviewRequest\` r ON r.panelId = p.id
    LEFT JOIN \`Meeting\` mt ON mt.id = p.meetingId
    WHERE p.orgId = ${orgId}
      AND p.closedAt IS NULL
      AND (r.status IS NULL OR r.status <> 'CANCELLED')
      AND (mt.status IS NULL OR mt.status <> 'CANCELLED')
      AND COALESCE(p.scheduledAt, p.createdAt) < ${new Date(now.getTime() - SCORE_GRACE_MS)}
      AND NOT EXISTS (
        SELECT 1 FROM \`Evaluation\` e
        WHERE e.panelId = p.id AND e.authorId = m.userId AND e.submittedAt IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM \`InterviewPanel\` newer
        WHERE newer.orgId = p.orgId AND newer.subjectId = p.subjectId AND newer.createdAt > p.createdAt
      )
      AND EXISTS (
        SELECT 1 FROM \`Application\` a
        WHERE a.orgId = ${orgId} AND a.menteeId = p.subjectId AND a.status = 'ACTIVE'
      )
    GROUP BY p.id, since
    ORDER BY since ASC, p.id ASC
  `);
  return rows.map((r) => ({ ...r, missing: Number(r.missing) }));
}
