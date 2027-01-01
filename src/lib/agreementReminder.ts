import { prisma } from '@/lib/prisma';
import { acceptanceReport } from '@/lib/mentoringAgreement';
import { notifyEvent } from '@/lib/notifications/router';

/**
 * Reminds everyone who has not accepted the agreement version in force. One
 * notice per person, whatever the number of their pairings (a mentor of nine is
 * not written to nine times), and at most one a day for the same version.
 */
export async function remindUnsigned(orgId: string | null, now = new Date()): Promise<{ version: string | null; missing: number; reminded: number }> {
  const report = await acceptanceReport(orgId, now);
  const waiting = new Map<string, string[]>();
  for (const r of report.relations) {
    if (!r.mentorAcceptedAt) waiting.set(r.mentorId, [...(waiting.get(r.mentorId) ?? []), r.relationId]);
    if (!r.menteeAcceptedAt) waiting.set(r.menteeId, [...(waiting.get(r.menteeId) ?? []), r.relationId]);
  }
  // Nothing to accept, or nobody left who could sign in to accept it.
  const people = report.version && waiting.size ? await prisma.user.findMany({ where: { id: { in: [...waiting.keys()] }, isActive: true }, select: { id: true } }) : [];
  let reminded = 0;
  for (const { id } of people) {
    const relationIds = waiting.get(id)!;
    const sent = await notifyEvent(id, 'agreement.remind', { count: relationIds.length, relationId: relationIds[0] }, {
      orgId,
      dedupeKey: `agreement-remind:${report.version}:${now.toISOString().slice(0, 10)}`,
    });
    if (sent.sent + sent.queued > 0) reminded += 1;
  }
  return { version: report.version, missing: people.length, reminded };
}
