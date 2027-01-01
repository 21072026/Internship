import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { cancelMeetingRows } from '@/lib/meetingCancel';
import { noticeMeetingsCancelled } from '@/lib/meetingChangeNotices';

// What a pairing still has on the calendar when it ends. Its meetings stay
// scheduled by themselves (a goodbye call may be planned on purpose), so the
// two sides kept being reminded of meetings with somebody they no longer work
// with. Whoever ends the pairing now sees how many there are and decides.

/** One pairing is not expected to have more on the calendar; the rest stays for a second look. */
const MAX_ROWS = 100;

/**
 * The pair's own meetings still to come. An interview is not one of them: it is
 * with a company, and it has its own way to be called off. A standing 1:1 needs
 * nothing here, it ends with its pairing (#4279).
 */
function pairMeetingsToCome(relationId: string, now: Date): Prisma.MeetingWhereInput {
  return {
    relationId,
    status: 'SCHEDULED',
    endedAt: null,
    scheduledAt: { gt: now },
    interviewRequest: { is: null },
    interviewPanel: { is: null },
  };
}

/** For a relation the caller has already been let into. */
export function countPairMeetingsToCome(relationId: string): Promise<number> {
  return prisma.meeting.count({ where: pairMeetingsToCome(relationId, new Date()) });
}

/** Call them all off through the one cancel path and tell the two sides and their guests. Answers how many. */
export async function callOffPairMeetings(relation: { id: string; orgId: string | null }, actorId: string): Promise<number> {
  const now = new Date();
  const rows = await prisma.meeting.findMany({
    where: pairMeetingsToCome(relation.id, now),
    orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
    take: MAX_ROWS,
    select: { id: true },
  });
  if (rows.length === 0) return 0;
  const ids = rows.map((r) => r.id);
  await cancelMeetingRows({ ids, actorId, reason: null, now, orgId: relation.orgId });
  await prisma.auditLog.create({
    data: { actorId, action: 'meeting.cancel', targetId: ids[0], orgId: relation.orgId, detail: JSON.stringify({ relationId: relation.id, rows: ids.length, scope: 'pair_ended' }) },
  });
  // One call per meeting: a notice names one meeting and takes that one off a calendar.
  for (const id of ids) await noticeMeetingsCancelled([id], actorId, null);
  return ids.length;
}
