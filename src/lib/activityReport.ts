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

// Build the activity summary for one mentee over [since, until]. `until`
// defaults to now; the mentee's own report passes a date range's end (#1909).
// "Goals open" is a current count, not a period one, so it ignores both.
export async function getMenteeActivity(
  mentee: { id: string; fullName: string; lastLoginAt: Date | null; lastSeenAt: Date | null },
  relationIds: string[],
  since: Date,
  until?: Date
): Promise<MenteeActivity> {
  const now = new Date();
  const period = { gte: since, lte: until ?? now };
  const relFilter = { relationId: { in: relationIds.length ? relationIds : ['__none__'] } };

  const [
    pv,
    topPagesRaw,
    goalsCompleted,
    goalsOpen,
    interactions,
    meetings,
    pipelineChanges,
    messagesSent,
    messagesReceived,
  ] = await Promise.all([
    prisma.pageView.aggregate({
      where: { userId: mentee.id, createdAt: period },
      _sum: { durationSec: true },
      _count: true,
    }),
    prisma.pageView.groupBy({
      by: ['path'],
      where: { userId: mentee.id, createdAt: period },
      _count: { path: true },
      _sum: { durationSec: true },
      orderBy: { _count: { path: 'desc' } },
      take: 5,
    }),
    prisma.goal.count({ where: { ...relFilter, completedAt: period } }),
    prisma.goal.count({ where: { ...relFilter, status: 'OPEN' } }),
    prisma.interactionLog.count({ where: { ...relFilter, date: period, ...CONTACT_INTERACTION_WHERE } }),
    prisma.meeting.count({ where: { ...relFilter, createdAt: period } }),
    // Real moves only (#2264): an old no-op row would be reported to the
    // mentee as a stage they moved through.
    prisma.statusChange.count({ where: { ...relFilter, ...REAL_STAGE_MOVE, createdAt: period } }),
    prisma.message.count({ where: { ...relFilter, senderId: mentee.id, createdAt: period } }),
    prisma.message.count({ where: { ...relFilter, senderId: { not: mentee.id }, createdAt: period } }),
  ]);

  const topPages: PageStat[] = topPagesRaw.map((r) => ({
    path: r.path,
    views: r._count.path,
    seconds: r._sum.durationSec ?? 0,
  }));

  const timeOnSiteSec = pv._sum.durationSec ?? 0;
  const pageViews = pv._count;
  const domainActivity = goalsCompleted + interactions + meetings + pipelineChanges + messagesSent;

  return {
    menteeId: mentee.id,
    relationId: relationIds[0] ?? null,
    menteeName: mentee.fullName,
    lastLoginAt: mentee.lastLoginAt,
    daysSinceLogin: mentee.lastLoginAt ? daysBetween(mentee.lastLoginAt, now) : null,
    lastSeenAt: mentee.lastSeenAt,
    timeOnSiteSec,
    pageViews,
    topPages,
    goalsCompleted,
    goalsOpen,
    interactions,
    meetings,
    pipelineChanges,
    messagesSent,
    messagesReceived,
    active: pageViews > 0 || domainActivity > 0,
  };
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
  const byMentee = new Map<string, { mentee: NonNullable<(typeof relations)[number]['mentee']>; relationIds: string[] }>();
  for (const r of relations) {
    if (!r.mentee) continue;
    const entry = byMentee.get(r.menteeId) ?? { mentee: r.mentee, relationIds: [] };
    entry.relationIds.push(r.id);
    byMentee.set(r.menteeId, entry);
  }
  const results = await Promise.all(
    [...byMentee.values()].map((e) => getMenteeActivity(e.mentee, e.relationIds, since))
  );
  // Most active first; ties broken by name for stable ordering.
  return results.sort((a, b) => {
    const aScore = a.pageViews + a.goalsCompleted + a.interactions + a.meetings + a.messagesSent;
    const bScore = b.pageViews + b.goalsCompleted + b.interactions + b.meetings + b.messagesSent;
    if (bScore !== aScore) return bScore - aScore;
    return a.menteeName.localeCompare(b.menteeName);
  });
}

// "1 hr 23 min" / "5 Min." / "0 dk." — compact time on site, in the reader's units.
export function formatDuration(totalSec: number, locale: string): string {
  const total = Math.round(totalSec / 60);
  const part = (n: number, unit: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(n);
  const h = Math.floor(total / 60);
  return h > 0 ? `${part(h, 'hour')} ${part(total % 60, 'minute')}` : part(total, 'minute');
}
