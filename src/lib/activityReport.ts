import type { Prisma } from '@prisma/client';
import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import { prisma } from '@/lib/prisma';
import { menteeRelationWhere } from '@/lib/menteeRelation';
import { REAL_STAGE_MOVE } from '@/lib/stageChange';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';

// Detailed mentee activity report. Aggregates, for a time window, the signals
// that answer "what has this mentee (and their mentor) been doing": login
// recency, time on site + pages visited (consent-gated PageView data), completed
// goals/todos, interactions logged, meetings, pipeline moves and messages.
//
// Used by both the in-app report pages and the daily email digest.

export interface PageStat {
  path: string;
  views: number;
  seconds: number;
}

export interface MenteeActivity {
  menteeId: string;
  /** The pairing the numbers were read through: a mentor's record page takes this id. */
  relationId: string | null;
  menteeName: string;
  lastLoginAt: Date | null;
  daysSinceLogin: number | null;
  lastSeenAt: Date | null;
  // Consent-gated web analytics (zero when the mentee hasn't opted in).
  timeOnSiteSec: number;
  pageViews: number;
  topPages: PageStat[];
  // Domain activity in the window.
  goalsCompleted: number;
  goalsOpen: number;
  interactions: number;
  meetings: number;
  pipelineChanges: number;
  messagesSent: number;
  messagesReceived: number;
  // Convenience flag for the "inactive" highlight.
  active: boolean;
}

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
}

interface Subject {
  mentee: { id: string; fullName: string; lastLoginAt: Date | null; lastSeenAt: Date | null };
  relationIds: string[];
}

// The activity summaries over [since, until]. `until` defaults to now; the
// mentee's own report passes a date range's end (#1909). "Goals open" is a
// current count, not a period one, so it ignores both. The number of queries is
// fixed: counted per person, 1,800 mentees took 16,000 of them and the whole
// application waited.
async function summarize(subjects: Subject[], since: Date, until?: Date): Promise<MenteeActivity[]> {
  if (subjects.length === 0) return [];
  const now = new Date();
  const period = { gte: since, lte: until ?? now };
  const inRelations = { relationId: { in: subjects.flatMap((s) => s.relationIds) } };

  const [paths, goalsCompleted, goalsOpen, interactions, meetings, pipelineChanges, messages] = await Promise.all([
    prisma.pageView.groupBy({
      by: ['userId', 'path'],
      where: { userId: { in: subjects.map((s) => s.mentee.id) }, createdAt: period },
      _count: { _all: true },
      _sum: { durationSec: true },
    }),
    prisma.goal.groupBy({ by: ['relationId'], where: { ...inRelations, completedAt: period }, _count: { _all: true } }),
    prisma.goal.groupBy({ by: ['relationId'], where: { ...inRelations, status: 'OPEN' }, _count: { _all: true } }),
    prisma.interactionLog.groupBy({ by: ['relationId'], where: { ...inRelations, date: period, ...CONTACT_INTERACTION_WHERE }, _count: { _all: true } }),
    prisma.meeting.groupBy({ by: ['relationId'], where: { ...inRelations, createdAt: period }, _count: { _all: true } }),
    // Real moves only (#2264): an old no-op row would be reported to the
    // mentee as a stage they moved through.
    prisma.statusChange.groupBy({ by: ['relationId'], where: { ...inRelations, ...REAL_STAGE_MOVE, createdAt: period }, _count: { _all: true } }),
    prisma.message.groupBy({ by: ['relationId', 'senderId'], where: { ...inRelations, createdAt: period }, _count: { _all: true } }),
  ]);

  const pathsOf = new Map<string, PageStat[]>();
  for (const r of paths) {
    const list = pathsOf.get(r.userId) ?? [];
    list.push({ path: r.path, views: r._count._all, seconds: r._sum.durationSec ?? 0 });
    pathsOf.set(r.userId, list);
  }
  type Counted = { relationId: string | null; _count: { _all: number } };
  const perRelation = (rows: Counted[]) => {
    const counts = new Map<string | null, number>();
    for (const r of rows) counts.set(r.relationId, (counts.get(r.relationId) ?? 0) + r._count._all);
    return (s: Subject) => s.relationIds.reduce((n, id) => n + (counts.get(id) ?? 0), 0);
  };
  const menteeOf = new Map(subjects.flatMap((s) => s.relationIds.map((id) => [id, s.mentee.id] as const)));
  const own = (r: { relationId: string | null; senderId: string }) => r.relationId !== null && r.senderId === menteeOf.get(r.relationId);
  const count = {
    goalsCompleted: perRelation(goalsCompleted),
    goalsOpen: perRelation(goalsOpen),
    interactions: perRelation(interactions),
    meetings: perRelation(meetings),
    pipelineChanges: perRelation(pipelineChanges),
    messagesSent: perRelation(messages.filter(own)),
    messagesReceived: perRelation(messages.filter((r) => !own(r))),
  };

  return subjects.map((s) => {
    const { mentee } = s;
    const visited = (pathsOf.get(mentee.id) ?? []).sort((a, b) => b.views - a.views || a.path.localeCompare(b.path));
    const pageViews = visited.reduce((n, v) => n + v.views, 0);
    const numbers = {
      goalsCompleted: count.goalsCompleted(s),
      goalsOpen: count.goalsOpen(s),
      interactions: count.interactions(s),
      meetings: count.meetings(s),
      pipelineChanges: count.pipelineChanges(s),
      messagesSent: count.messagesSent(s),
      messagesReceived: count.messagesReceived(s),
    };
    return {
      menteeId: mentee.id,
      relationId: s.relationIds[0] ?? null,
      menteeName: mentee.fullName,
      lastLoginAt: mentee.lastLoginAt,
      daysSinceLogin: mentee.lastLoginAt ? daysBetween(mentee.lastLoginAt, now) : null,
      lastSeenAt: mentee.lastSeenAt,
      timeOnSiteSec: visited.reduce((n, v) => n + v.seconds, 0),
      pageViews,
      topPages: visited.slice(0, 5),
      ...numbers,
      active: pageViews + numbers.goalsCompleted + numbers.interactions + numbers.meetings + numbers.pipelineChanges + numbers.messagesSent > 0,
    };
  });
}

/** The summary of one mentee. */
export async function getMenteeActivity(mentee: Subject['mentee'], relationIds: string[], since: Date, until?: Date): Promise<MenteeActivity> {
  return (await summarize([{ mentee, relationIds }], since, until))[0];
}

// All mentees a given mentor is responsible for (active relations), each with
// their activity summary — the mentor's daily report.
export async function getMentorMenteeActivity(mentorId: string, since: Date): Promise<MenteeActivity[]> {
  const relations = await prisma.mentorshipRelation.findMany({
    where: { mentorId },
    select: {
      id: true,
      menteeId: true,
      mentee: { select: { id: true, fullName: true, lastLoginAt: true, lastSeenAt: true } },
    },
  });
  return buildForRelations(relations, since);
}

// One ORGANIZATION's view: every mentee that is part of at least one relation
// of that org — the admin's daily report. The org fragment is required, not
// optional (#2542): with the tenant middleware dormant an unscoped read is every
// tenant's mentees, and this report used to mail one product's mentee names to
// the other product's admins. Pass `tenantWhere(session)` from a request, or
// `orgWhere(orgId)` from a cron (both in src/lib/tenantFilter.ts).
export async function getSystemMenteeActivity(
  since: Date,
  tenant: TenantWhere,
  // A PROGRAM_ADMIN's relations only (#1577); `{}` reads the whole tenant.
  scope: Prisma.MentorshipRelationWhereInput = {},
): Promise<MenteeActivity[]> {
  const relations = await prisma.mentorshipRelation.findMany({
    where: withinTenant<Prisma.MentorshipRelationWhereInput>(scope, tenant),
    select: {
      id: true,
      menteeId: true,
      mentee: { select: { id: true, fullName: true, lastLoginAt: true, lastSeenAt: true } },
    },
  });
  return buildForRelations(relations, since);
}

// One mentee's own summary — the very report their mentor and admin already
// read about them (#1915). The subject is a user id resolved from the session,
// never a request parameter: a self-view that takes an id is an IDOR waiting to
// happen. Scoped with `menteeRelationWhere` so the portal's archive rule holds
// here too — a finished mentorship is still their record (#1408).
export async function getOwnMenteeActivity(userId: string, since: Date, until?: Date): Promise<MenteeActivity | null> {
  const me = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, fullName: true, lastLoginAt: true, lastSeenAt: true },
  });
  if (!me) return null;
  const relations = await prisma.mentorshipRelation.findMany({
    where: menteeRelationWhere(userId),
    select: { id: true },
  });
  return getMenteeActivity(me, relations.map((r) => r.id), since, until);
}

// Group relations by mentee (a mentee may have more than one), then summarize.
async function buildForRelations(
  relations: { id: string; menteeId: string; mentee: { id: string; fullName: string; lastLoginAt: Date | null; lastSeenAt: Date | null } | null }[],
  since: Date
): Promise<MenteeActivity[]> {
  const byMentee = new Map<string, Subject>();
  for (const r of relations) {
    if (!r.mentee) continue;
    const entry = byMentee.get(r.menteeId) ?? { mentee: r.mentee, relationIds: [] };
    entry.relationIds.push(r.id);
    byMentee.set(r.menteeId, entry);
  }
  const results = await summarize([...byMentee.values()], since);
  // Most active first; ties broken by name for stable ordering.
  return results.sort((a, b) => {
    const aScore = a.pageViews + a.goalsCompleted + a.interactions + a.meetings + a.messagesSent;
    const bScore = b.pageViews + b.goalsCompleted + b.interactions + b.meetings + b.messagesSent;
    if (bScore !== aScore) return bScore - aScore;
    return a.menteeName.localeCompare(b.menteeName);
  });
}
