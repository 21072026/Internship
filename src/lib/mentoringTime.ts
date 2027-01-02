import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { meetingEnd } from '@/lib/meetingDuration';
import { mentoringTime, type MentorTime, type TimeEntry } from '@/lib/mentoringTimeRule';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';

const ABSENT = ['NO_SHOW', 'LATE_CANCEL', 'EXCUSED'] as const;

/**
 * The time each mentor gave in a period, most first. What counts as having taken place:
 *   - a meeting with a mentee that is over, was not called off, and whose mentee
 *     is not recorded as absent (an interview is the company's, not mentoring);
 *   - a date of a recurring meeting once somebody ended it here or recorded that
 *     the mentee was there: the rule alone says when it was due, not that it was held;
 *   - a published group session that is over, for its host.
 * The length is the planned one.
 */
export async function mentoringTimeByMentor(
  tenant: TenantWhere,
  { range, person, now = new Date() }: { range?: { gte?: Date; lte?: Date } | null; person?: Prisma.UserWhereInput; now?: Date },
): Promise<(MentorTime & { mentor: string; mentees: number })[]> {
  const relation = withinTenant<Prisma.MentorshipRelationWhereInput>(person ? { mentor: { is: person } } : {}, tenant);
  const when = { ...(range ?? {}), lt: now };
  const pair = { select: { mentorId: true, menteeId: true } };
  const [meetings, attended, ended, logged, sessions] = await Promise.all([
    prisma.meeting.findMany({
      where: { seriesId: null, status: { not: 'CANCELLED' }, scheduledAt: when, interviewRequest: { is: null }, relation: { is: relation } },
      select: {
        scheduledAt: true, durationMinutes: true, endedAt: true, batchKey: true, relation: pair,
        attendance: { where: { state: { in: [...ABSENT] } }, select: { userId: true } },
      },
    }),
    prisma.meetingAttendance.findMany({
      where: withinTenant<Prisma.MeetingAttendanceWhereInput>({ seriesId: { not: null }, occurrenceAt: when, series: { is: { relation: { is: relation } } } }, tenant),
      select: { state: true, userId: true, seriesId: true, occurrenceAt: true, series: { select: { durationMinutes: true, relation: pair } } },
    }),
    prisma.meetingOccurrenceEnd.findMany({
      where: { occurrenceAt: when, series: { is: { relation: { is: relation } } } },
      select: { seriesId: true, occurrenceAt: true, series: { select: { durationMinutes: true, relation: pair } } },
    }),
    prisma.interactionLog.findMany({
      where: { type: 'Meeting', outcome: 'REACHED', meetingId: null, date: when, relation: { is: relation } },
      select: { relation: pair },
    }),
    prisma.programEvent.findMany({
      where: withinTenant<Prisma.ProgramEventWhereInput>({ publishedAt: { not: null }, cancelledAt: null, startsAt: when, ...(person ? { host: { is: person } } : {}) }, tenant),
      select: { hostId: true, startsAt: true, durationMinutes: true },
    }),
  ]);

  const mentees = new Map<string, Set<string>>();
  const entries: TimeEntry[] = [];
  const met = (pairOf: { mentorId: string; menteeId: string }, entry: Omit<TimeEntry, 'mentorId'>) => {
    entries.push({ mentorId: pairOf.mentorId, ...entry });
    mentees.set(pairOf.mentorId, (mentees.get(pairOf.mentorId) ?? new Set()).add(pairOf.menteeId));
  };
  for (const m of meetings) {
    if (!m.relation || !m.scheduledAt) continue;
    if (!m.endedAt && meetingEnd(m.scheduledAt, m) > now) continue;
    if (m.attendance.some((a) => a.userId === m.relation!.menteeId)) continue;
    met(m.relation, { kind: 'meeting', durationMinutes: m.durationMinutes, sitting: m.batchKey });
  }
  const absent = new Set<string>();
  const dates = new Map<string, (typeof ended)[number]>();
  const dateKey = (d: { seriesId: string | null; occurrenceAt: Date | null }) => `${d.seriesId}:${d.occurrenceAt?.toISOString()}`;
  for (const a of attended) {
    if (a.userId !== a.series?.relation?.menteeId || !a.seriesId || !a.occurrenceAt) continue;
    if (a.state === 'ATTENDED') dates.set(dateKey(a), { seriesId: a.seriesId, occurrenceAt: a.occurrenceAt, series: a.series });
    else absent.add(dateKey(a));
  }
  for (const e of ended) dates.set(dateKey(e), e);
  for (const [key, date] of dates) {
    if (date.series.relation && !absent.has(key)) met(date.series.relation, { kind: 'meeting', durationMinutes: date.series.durationMinutes });
  }
  for (const l of logged) met(l.relation, { kind: 'logged' });
  for (const s of sessions) if (meetingEnd(s.startsAt, s) <= now) entries.push({ mentorId: s.hostId, kind: 'session', durationMinutes: s.durationMinutes });

  const time = mentoringTime(entries);
  const people = await prisma.user.findMany({
    where: withinTenant<Prisma.UserWhereInput>({ id: { in: [...time.keys()] } }, tenant),
    select: { id: true, fullName: true },
  });
  return people
    .map((p) => ({ mentor: p.fullName, mentees: mentees.get(p.id)?.size ?? 0, ...time.get(p.id)! }))
    .sort((a, b) => b.hours - a.hours || b.meetings - a.meetings || a.mentor.localeCompare(b.mentor));
}
