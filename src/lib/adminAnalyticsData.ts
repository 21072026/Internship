// The admin dashboard's aggregate analytics (pipeline funnel, mentor
// workload/outcomes, engagement, RSVP rate, trends, signup funnel), computed
// once for every reader: GET /api/admin/analytics draws them, and the
// "what changed" narrative (#2046) is grounded in exactly these numbers —
// recomputed on the server, never taken from the client.
//
// Time-scoped metrics (trends, engagement counts, RSVP) honour an optional
// from/to window (YYYY-MM-DD). Defaults to the last 6 calendar months;
// `from=all` reaches back to the first record (#4274). The
// funnel / mentor / project distributions are current pipeline state, so they
// are intentionally NOT date-filtered. The caller binds the tenant scope.

import { HAS_LOGIN_WHERE } from '@/lib/menteeAccount';
import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { buildSignupWindow, type SignupCounts } from '@/lib/signupFunnel';
import { outcomeStageKeys } from '@/lib/pipelineStages';
import { shellCapabilities } from '@/lib/shellCapabilities';
import type { Locale } from '@/i18n/config';
import { rangeEnd, rangeStart } from '@/lib/dateRange';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { interactionInTenant, meetingInTenant } from '@/lib/analyticsScope';
import { mentorWorkload as mentorWorkloadRows } from '@/lib/analyticsReports';
import { relationProgramWhere, type ProgramFilter } from '@/lib/programFilterRule';
import { programPeopleWhere, programRelationWhere, type GrantLike } from '@/lib/programScopeRule';
import type { Prisma } from '@prisma/client';
import { CURRENT_LINK_WHERE, FIRST_LINK_WHERE } from '@/lib/dealChainWhere';
import { countsAsPlacement, PLACEMENT_RELATION_WHERE } from '@/lib/placement';

export async function loadAdminAnalytics(
  session: Session,
  params: {
    from: string | null;
    to: string | null;
    program?: ProgramFilter;
    /**
     * A PROGRAM_ADMIN's grants (#1577): every number below is computed over
     * the relations — and the people — they cover, on top of the programme
     * filter. Absent for every other reader, whose numbers do not change.
     */
    scope?: readonly GrantLike[];
  },
  locale: Locale,
) {
  const now = new Date();
  // Range: default from = start of the month 5 months ago; to = now. If the
  // client sends bad/inverted dates we fall back to the default rather than 500.
  //
  // `rangeEnd` rather than a bare `new Date(…)`: the screen's presets send
  // `to` as `YYYY-MM-DD`, which parses to that day's FIRST instant, so an
  // `lte` bound used to exclude everything that happened on the day the admin
  // picked — including today, on the default view (#1501).
  const to = rangeEnd(params.to) ?? now;
  // The caller's tenant, by hand: `withTenantScope` is a passthrough with
  // MT_ENFORCE_ISOLATION off, so every count below used to sum every
  // organization on the database — a MARKETING admin's funnel, meeting and
  // signup numbers included the INTERNSHIP product's rows. Interactions and
  // meetings carry no `orgId`; they belong to their relation's (or project's)
  // tenant — src/lib/analyticsScope.ts.
  const tenant = await tenantWhere(session);
  // The programme filter (#1652). With none ('all') every `where` below is
  // byte-for-byte what it was, so the unfiltered screen is unchanged. With one,
  // relations narrow by `cohortId`, interactions and meetings follow their
  // relation — a PROJECT meeting belongs to no programme, so it drops out of a
  // filtered view rather than being guessed into one. The signup funnel is
  // about accounts, not relations, and stays tenant-wide.
  const program = params.program ?? { kind: 'all' as const };
  // A PROGRAM_ADMIN's grants narrow like a filter that is always on (#1577):
  // relations AND the grants, interactions/meetings through them, projects and
  // mentors only with a relation inside them, signups only the people they
  // reach, the programme list only the granted cohorts.
  const scope = params.scope ?? null;
  const relWhere: Prisma.MentorshipRelationWhereInput = scope
    ? { AND: [relationProgramWhere(program), programRelationWhere(scope) as Prisma.MentorshipRelationWhereInput] }
    : relationProgramWhere(program);
  const filtered = program.kind !== 'all' || scope !== null;
  const relationInScope = { relation: { is: { ...tenant, ...relWhere } } };
  const interactionScope = { ...CONTACT_INTERACTION_WHERE, ...(filtered ? relationInScope : interactionInTenant(tenant)) };
  const meetingScope = filtered ? relationInScope : meetingInTenant(tenant);

  const defaultFrom = new Date(to.getFullYear(), to.getMonth() - 5, 1);
  // `from=all` ("All time"): back to the oldest thing this screen counts. A
  // missing or malformed bound stays the six-month default.
  const first =
    params.from === 'all'
      ? await Promise.all([
          prisma.mentorshipRelation.aggregate({ where: withinTenant(relWhere, tenant), _min: { startDate: true } }),
          prisma.interactionLog.aggregate({ where: interactionScope, _min: { date: true } }),
          prisma.meeting.aggregate({ where: meetingScope, _min: { scheduledAt: true } }),
        ]).then(([r, i, m]) => [r._min.startDate, i._min.date, m._min.scheduledAt].filter((d): d is Date => d !== null))
      : [];
  let from = first.length > 0 ? new Date(Math.min(...first.map((d) => d.getTime()))) : rangeStart(params.from) ?? defaultFrom;
  if (from.getTime() > to.getTime()) from = defaultFrom;
  const inRange = { gte: from, lte: to };
  const interactionWhere = { date: inRange, ...interactionScope };
  const meetingWhere = { scheduledAt: inRange, ...meetingScope };

  // Monthly buckets spanning [from, to], oldest first, as YYYY-MM keys. At most
  // 24, the NEWEST ones, so a huge range can't produce an unwieldy chart and
  // the current month never drops out of it.
  const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const months: string[] = [];
  const cursor = new Date(to.getFullYear(), to.getMonth(), 1);
  const start = new Date(from.getFullYear(), from.getMonth(), 1);
  while (cursor.getTime() >= start.getTime() && months.length < 24) {
    months.unshift(monthKey(cursor));
    cursor.setMonth(cursor.getMonth() - 1);
  }

  const [byStage, interactions, meetings, rsvpGroups, projectRows, relDates, interactionDates] = await Promise.all([
    // The funnel is the PLACEMENT funnel (#1504): a COACHING relation's stage
    // means nothing here. Grouped by attribution too, so the hire count below
    // can leave out the hires that are not ours without a second query.
    prisma.mentorshipRelation.groupBy({
      by: ['pipelineStatus', 'employmentAttribution'],
      where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [relWhere, PLACEMENT_RELATION_WHERE, CURRENT_LINK_WHERE] }, tenant),
      _count: { _all: true },
    }),
    prisma.interactionLog.count({ where: interactionWhere }),
    prisma.meeting.count({ where: meetingWhere }),
    prisma.meeting.groupBy({ by: ['rsvp'], where: meetingWhere, _count: { _all: true } }),
    prisma.project.findMany({
      where: withinTenant({}, tenant),
      select: { name: true, _count: { select: { relations: filtered ? { where: relWhere } : true } } },
    }),
    prisma.mentorshipRelation.findMany({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [{ startDate: inRange }, relWhere, FIRST_LINK_WHERE] }, tenant), select: { startDate: true } }),
    prisma.interactionLog.findMany({ where: interactionWhere, select: { date: true } }),
  ]);

  // Signup funnel (#1191) — deliberately NOT tied to the date-range picker:
  // it answers "is the front door working RIGHT NOW?", so it always looks at
  // the last 7 and 30 days. Counted per window rather than derived from one
  // list, so a huge tenant never loads every user row just to bucket them.
  const signupWindows = await Promise.all(
    [7, 30].map(async (days) => {
      const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      // An import is not a sign-up: its records never verify, and would read as mails that stopped arriving.
      const createdIn = { createdAt: { gte: since }, ...HAS_LOGIN_WHERE };
      const people = scope ? [programPeopleWhere(scope) as Prisma.UserWhereInput] : [];
      const inTenant = (w: Prisma.UserWhereInput) => withinTenant<Prisma.UserWhereInput>(people.length ? { AND: [w, ...people] } : w, tenant);
      const [registered, verified, active] = await Promise.all([
        prisma.user.count({ where: inTenant(createdIn) }),
        prisma.user.count({ where: inTenant({ ...createdIn, emailVerified: true }) }),
        // "Active" is the end of the door: verified, enabled, and past any
        // approval hold — the state in which the account can actually be used.
        prisma.user.count({ where: inTenant({ ...createdIn, emailVerified: true, isActive: true, pendingApproval: false }) }),
      ]);
      return buildSignupWindow(days, { registered, verified, active } satisfies SignupCounts);
    })
  );

  // Monthly trend buckets.
  const newRelationsByMonth: Record<string, number> = Object.fromEntries(months.map((m) => [m, 0]));
  for (const r of relDates) { const k = monthKey(r.startDate); if (k in newRelationsByMonth) newRelationsByMonth[k]++; }
  const interactionsByMonth: Record<string, number> = Object.fromEntries(months.map((m) => [m, 0]));
  for (const it of interactionDates) { const k = monthKey(it.date); if (k in interactionsByMonth) interactionsByMonth[k]++; }
  const trends = {
    months,
    newRelations: months.map((m) => newRelationsByMonth[m]),
    interactions: months.map((m) => interactionsByMonth[m]),
  };
  const range = { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };

  const projectWorkload = projectRows
    .map((p) => ({ name: p.name, interns: p._count.relations }))
    .filter((p) => !filtered || p.interns > 0)
    .sort((a, b) => b.interns - a.interns)
    .slice(0, 10);

  const funnel: Record<string, number> = {};
  for (const s of byStage) funnel[s.pipelineStatus] = (funnel[s.pipelineStatus] ?? 0) + s._count._all;

  // What "hired" means here is the TENANT's own finished stage set (#1882) —
  // this route used to compare against the literals `HIRED_660`/`EMPLOYED_700`,
  // which a customer that renamed its pipeline does not have, so the headline
  // conversion and every mentor's outcome count read zero. For an org on the
  // built-in catalogue `finished` is exactly those two keys.
  const orgId = session.user.orgId ?? null;
  const [outcome, capabilities] = await Promise.all([
    outcomeStageKeys(orgId, locale),
    // The tenant's module set (#2423), resolved through the SAME path the
    // sidebar and the write gate use (`shellCapabilities`), so the screen can
    // hide the cards that describe a module this vertical does not carry —
    // mentor workload, RSVP, the signup funnel and match quality need
    // `mentorship`, the projects card needs `projects`. The numbers themselves
    // are still computed: they are tenant-scoped and correct, only meaningless
    // to a tenant without the module. INTERNSHIP carries every capability, so
    // its payload and screen are unchanged.
    shellCapabilities(orgId),
  ]);
  // Shared with the report registry and the scheduled subscriptions (#1905).
  const mentorWorkload = (
    await mentorWorkloadRows({ stageOrgId: orgId, tenant, locale, ...(filtered ? { relation: relWhere } : {}) }, outcome)
  ).filter((m) => !filtered || m.active > 0);
  // The selector's options: the tenant's programmes, for every reader of this
  // screen — /api/cohorts needs `program.read`, which an analytics reader may
  // not hold. Names only; nothing else about a programme leaks through here.
  const programs = capabilities.includes('mentorship')
    ? await prisma.cohort.findMany({
        where: withinTenant(scope ? { id: { in: scope.flatMap((g) => (g.cohortId ? [g.cohortId] : [])) } } : {}, tenant),
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, term: true },
      })
    : [];

  const rsvp = Object.fromEntries(rsvpGroups.map((g) => [g.rsvp, g._count._all]));
  // Acceptance rate is over those who actually responded (accepted + declined).
  // Pending invites shouldn't drag the rate down, and with no responses at all
  // the rate is null (rendered as "—") rather than a misleading 0%.
  const rsvpResponded = (rsvp.ACCEPTED || 0) + (rsvp.DECLINED || 0);
  const rsvpAcceptanceRate = rsvpResponded ? Math.round(((rsvp.ACCEPTED || 0) / rsvpResponded) * 100) : null;

  const totalRelations = byStage.reduce((n, s) => n + s._count._all, 0);
  // Ours only (#1504): a SELF_FOUND / ALREADY_EMPLOYED hire is an honest
  // outcome, not a placement. With no attribution stated anywhere this is
  // exactly the old sum.
  const hiredCount = byStage
    .filter((s) => countsAsPlacement({ pipelineStatus: s.pipelineStatus, employmentAttribution: s.employmentAttribution }, outcome.finished))
    .reduce((n, s) => n + s._count._all, 0);
  const conversionToHired = totalRelations ? Math.round((hiredCount / totalRelations) * 100) : 0;

  return {
    funnel,
    totalRelations,
    conversionToHired,
    mentorWorkload,
    projectWorkload,
    engagement: { interactions, meetings },
    rsvp: { ...rsvp, responded: rsvpResponded, acceptanceRate: rsvpAcceptanceRate },
    trends,
    range,
    signupFunnel: signupWindows,
    // So the screen can name the stage the conversion number counted, rather
    // than asserting a universal "Hired" (#1882). `finishedLabelIsCustom` is
    // false for a tenant that never renamed it, and the page then keeps its own
    // translated wording — byte-identical text for a default-catalogue tenant.
    finishedLabel: outcome.finishedLabel,
    finishedLabelIsCustom: outcome.finishedLabelIsCustom,
    // Which modules the cards above are about (#2423) — see the comment where
    // it is resolved. A consumer that finds the field missing shows everything.
    capabilities,
    programs,
    // The filter these numbers were computed under, echoed for the screen.
    program: program.kind === 'program' ? program.id : program.kind,
  };
}

export type AdminAnalytics = Awaited<ReturnType<typeof loadAdminAnalytics>>;
