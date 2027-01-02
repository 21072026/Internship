// Who still has questions of a profile form open, and the admin's reminder to them. Server-only.

import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { liveVersion, latestAnswersByKey } from '@/lib/forms/definitionRule';
import { owesAnswers } from '@/lib/forms/answerRule';
import { notBenched } from '@/lib/participantState';
import { notifyEvent } from '@/lib/notifications/router';

const ROLES: Record<string, Role[]> = { MENTEE: ['MENTEE'], MENTOR: ['MENTOR'], BOTH: ['MENTEE', 'MENTOR'] };

/**
 * The people who can still answer and have not. Only a PROFILE form: registration,
 * onboarding and a mentorship request are screens nobody comes back to. Left alone:
 * closed and paused accounts, a mentee whose mentoring is over, and a dormant first
 * contact, who gets its two mails and no third (docs/dormant-first-contacts.md).
 */
export async function peopleOwingAnswers(definitionId: string): Promise<string[]> {
  const opened = await prisma.formDefinition.findUniqueOrThrow({ where: { id: definitionId }, select: { orgId: true, key: true } });
  const live = liveVersion(
    await prisma.formDefinition.findMany({
      where: { orgId: opened.orgId, key: opened.key, publishedAt: { not: null }, archivedAt: null },
      select: { version: true, publishedAt: true, archivedAt: true, surface: true, audience: true, fields: { where: { archivedAt: null }, select: { key: true, required: true } } },
    }),
  );
  if (live?.surface !== 'PROFILE' || live.fields.length === 0) return [];
  const [people, rows] = await Promise.all([
    prisma.user.findMany({
      where: {
        orgId: opened.orgId,
        isActive: true,
        role: { in: ROLES[live.audience] ?? [] },
        ...notBenched(),
        OR: [{ role: 'MENTOR' }, { menteeRelations: { none: {} } }, { menteeRelations: { some: { status: 'ACTIVE' }, none: { dormantSince: { not: null } } } }],
      },
      select: { id: true },
    }),
    prisma.formResponse.findMany({ where: { orgId: opened.orgId, definition: { orgId: opened.orgId, key: opened.key } }, select: { userId: true, fieldKey: true, value: true, updatedAt: true } }),
  ]);
  const byPerson = new Map<string, typeof rows>();
  for (const r of rows) byPerson.set(r.userId, [...(byPerson.get(r.userId) ?? []), r]);
  return people.map((p) => p.id).filter((id) => owesAnswers(live.fields, Object.fromEntries([...latestAnswersByKey(byPerson.get(id) ?? [])].map(([key, r]) => [key, r.value]))));
}

/** One notice per person, at most one a day for the same form, however often it is pressed. */
export async function remindOwingAnswers(definitionId: string, now = new Date()): Promise<{ owing: number; reminded: number }> {
  const { orgId, key } = await prisma.formDefinition.findUniqueOrThrow({ where: { id: definitionId }, select: { orgId: true, key: true } });
  const people = await peopleOwingAnswers(definitionId);
  let reminded = 0;
  for (const id of people) {
    const sent = await notifyEvent(id, 'form.remind', {}, { orgId, dedupeKey: `form-remind:${key}:${now.toISOString().slice(0, 10)}` });
    if (sent.sent + sent.queued > 0) reminded += 1;
  }
  return { owing: people.length, reminded };
}
