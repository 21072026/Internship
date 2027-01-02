import { NextResponse } from 'next/server';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { ruleOccurrences, SERIES_RULE_SELECT } from '@/lib/meetingSeriesOccurrences';
import { rangeEnd, rangeStart } from '@/lib/dateRange';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { resolveOrgId } from '@/lib/orgScope';
import { isStageOverdue } from '@/lib/stageClock';
import { interviewRequestActorWhere } from '@/lib/interviewRequests';
import { eventLinkFor } from '@/lib/groupEvents';
import { getLocale } from '@/i18n/server';
import { reportRelationScope } from '@/lib/programScopeRule';
import { todosOnCalendar } from '@/lib/todoCalendar';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Widest window a single request may ask for, so month-hopping can't pull a decade. */
const MAX_RANGE_DAYS = 400;
/**
 * The non-admin roles with a calendar, spelled out (#2005) — the allowlist idiom
 * of GET /api/meetings. An unlisted role (SOURCE, AFFILIATE, anything added later)
 * is refused, never dropped into the mentee branch to "see nothing" by luck. An
 * admin is judged by the permission layer (#1571).
 */
const CALENDAR_ROLES = ['MENTOR', 'MENTEE', 'COMPANY'] as const;

// The window on screen. Omitting both bounds keeps the pre-#1110 contract —
// every stored event the caller can see, unfiltered — because API clients (and
// the deadline e2e, which plants a 2020 deadline) rely on it. A recurring rule
// still has to be expanded over *some* finite span, so it gets a default one.
function parseRange(url: URL) {
  const now = new Date();
  // A date-only bound names a whole day (#1501): a week view whose `to` is
  // Sunday has to include Sunday's events, not stop at Sunday 00:00.
  const from = rangeStart(url.searchParams.get('from'));
  let to = rangeEnd(url.searchParams.get('to'));
  if (from && to && to < from) to = new Date(from.getTime() + DAY_MS);
  if (from && to && to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    to = new Date(from.getTime() + MAX_RANGE_DAYS * DAY_MS);
  }
  return {
    from,
    to,
    seriesFrom: from ?? new Date(now.getTime() - 90 * DAY_MS),
    seriesTo: to ?? new Date(now.getTime() + 275 * DAY_MS),
  };
}

// GET ?from=&to= — calendar events visible to the caller, scoped by role, inside
// the requested window. Returns a flat list the month/week/day/agenda views bucket
// by day themselves.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(CALENDAR_ROLES, 'program.read', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, admin, grants } = gate;

  return await withTenantScope(session, async () => {
  const { id, role } = session.user;
  // A COMPANY sees its own interview schedule and nothing else (#2005): the
  // meetings scheduled from ITS interview requests (#1844), inside its own
  // org. No mentor↔mentee meeting, no stage deadline, no logged interaction
  // and no project call — those belong to the pair and the programme. A
  // company login without a company assignment has no schedule at all.
  // The filter is the interview rule's own COMPANY branch, not a copy of it.
  const isCompany = role === 'COMPANY';
  const companyOrgId = resolveOrgId(session);
  const interviewWhere =
    isCompany && companyOrgId
      ? interviewRequestActorWhere({ role, userId: id, orgId: companyOrgId, companyId: session.user.companyId })
      : null;
  if (isCompany && !interviewWhere) return NextResponse.json({ events: [], from: null, to: null });
  const { from, to, seriesFrom, seriesTo } = parseRange(new URL(request.url));
  // An absent bound means "no bound" — see parseRange.
  const inWindow = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  // Every role's scope is narrowed to the caller's tenant (#2542 follow-up).
  // An ADMIN's used to be `{}` — with MT_ENFORCE_ISOLATION off that was every
  // tenant's meetings, deadlines and logged meetings, and every tenant's
  // recurring project calls through the series query below. Meeting,
  // InteractionLog and MeetingSeries carry no orgId: their tenant is the
  // relation's or the project's, which is where the filter goes.
  const tenant = await tenantWhere(session);
  // …and a PROGRAM_ADMIN's to its programmes (#1577): `grants` is set for that tier only.
  const wholeOrg = admin && !grants;
  const roleRelWhere: Prisma.MentorshipRelationWhereInput =
    admin ? (reportRelationScope(grants) ?? {}) : role === 'MENTOR' ? { mentorId: id } : { menteeId: id };
  const relWhere = withinTenant<Prisma.MentorshipRelationWhereInput>(roleRelWhere, tenant);

  // "Overdue" is the one stage-clock rule (#1724) fed the caller's tenant's own
  // stages (#1884), not three default keys a renamed pipeline does not have.
  const locale = await getLocale();
  const stages = await resolvePipelineStages(resolveOrgId(session), locale);

  // Group sessions (#1856): the ones this person hosts or holds a confirmed
  // place at — an admin sees every live session of the org. Never a company's,
  // never a cancelled one, never a draft for anyone but its host.
  const eventsOrgId = resolveOrgId(session);
  const groupEventsQuery =
    isCompany || !eventsOrgId
      ? Promise.resolve([])
      : prisma.programEvent.findMany({
          where: {
            orgId: eventsOrgId,
            cancelledAt: null,
            ...(from || to ? { startsAt: inWindow } : {}),
            OR:
              wholeOrg
                ? [{ publishedAt: { not: null } }, { hostId: id }]
                : [{ hostId: id }, { publishedAt: { not: null }, registrations: { some: { userId: id, state: 'REGISTERED' } } }],
          },
          select: { id: true, title: true, startsAt: true, durationMinutes: true, host: { select: { fullName: true } } },
          orderBy: { startsAt: 'asc' },
          take: 500,
        });

  const [meetings, relations, loggedMeetings, series, groupEvents, todos] = await Promise.all([
    prisma.meeting.findMany({
      // `relationId: { not: null }` — since #1051 a meeting may instead hang off
      // a project or a conversation. Those are always time-less (instant rooms),
      // so they'd be dropped by the scheduledAt filter below anyway; excluding
      // them here keeps `relation` non-null for the mapping.
      //
      // `seriesId: null` — a recurring project meeting is rendered from its rule
      // (below), once per occurrence. Rows generated by the old materialising
      // series generator are the ghosts this excludes: one per mentee, stuck at
      // whatever time the rule used to have, surviving the series' cancellation
      // (#1110). Cancelling or moving a series now deletes them for good.
      //
      // `status: 'SCHEDULED'` — a cancelled meeting (#1980) is off the calendar;
      // the row survives for its notes and its interaction log, not to keep
      // holding a slot nobody is coming to.
      where: {
        relationId: { not: null },
        seriesId: null,
        status: 'SCHEDULED',
        scheduledAt: { not: null, ...inWindow },
        ...(isCompany
          ? {
              relation: withinTenant<Prisma.MentorshipRelationWhereInput>({}, tenant),
              interviewRequest: { is: interviewWhere! },
            }
          : { relation: relWhere }),
      },
      include: { relation: { include: { mentee: { select: { fullName: true } }, mentor: { select: { fullName: true } } } } },
      orderBy: { scheduledAt: 'asc' },
    }),
    isCompany
      ? Promise.resolve([])
      : prisma.mentorshipRelation.findMany({
          where: { AND: [relWhere, { stageDeadline: { not: null, ...inWindow } }] },
          include: { mentee: { select: { fullName: true } } },
        }),
    // Logged "Meeting" interactions are past meetings a mentor recorded without
    // going through the scheduling flow — surface them so the calendar isn't
    // empty when the team logs meetings as interactions instead.
    //
    // `meetingId: null` — a log written automatically from a scheduled meeting
    // (#1489) describes the row already listed above; without this the same
    // meeting would sit on the calendar twice. A log whose meeting was later
    // deleted has meetingId back to null (SetNull) and returns here, which is
    // right: it is then the only remaining record of that meeting.
    isCompany
      ? Promise.resolve([])
      : prisma.interactionLog.findMany({
          where: { type: 'Meeting', meetingId: null, ...(from || to ? { date: inWindow } : {}), relation: relWhere },
          include: { relation: { include: { mentee: { select: { fullName: true } }, mentor: { select: { fullName: true } } } } },
          orderBy: { date: 'asc' },
        }),
    // The recurring project meetings this user is expected at: every active rule
    // on a project they are a member of, or that one of their relations carries.
    // A standing 1:1 (#2013) hangs off a relation instead: both of its
    // participants see it, scoped exactly like the relation's own meetings.
    isCompany
      ? Promise.resolve([])
      : prisma.meetingSeries.findMany({
      where: {
        active: true,
        OR: [
          {
            projectId: { not: null },
            project: {
              is: withinTenant<Prisma.ProjectWhereInput>(
                wholeOrg
                  ? RUNNING_PROJECT_WHERE
                  : {
                      ...RUNNING_PROJECT_WHERE,
                      OR: [
                        { members: { some: { userId: id } } },
                        { relations: { some: { AND: [roleRelWhere, { status: 'ACTIVE' }] } } },
                      ],
                    },
                tenant,
              ),
            },
          },
          // …and only while the mentorship runs, like the banner and the reminders (#4279).
          { relationId: { not: null }, relation: { is: { AND: [relWhere, { status: 'ACTIVE' }] } } },
        ],
      },
      select: {
        id: true,
        title: true,
        ...SERIES_RULE_SELECT,
        durationMinutes: true,
        fixedLink: true,
        projectId: true,
        relationId: true,
        project: { select: { name: true } },
        relation: { select: { mentee: { select: { fullName: true } }, mentor: { select: { fullName: true } } } },
      },
    }),
    groupEventsQuery,
    isCompany ? Promise.resolve([]) : todosOnCalendar(id, from, to, locale),
  ]);

  // The OTHER person: a mentee's calendar full of their own name says nothing (#4282).
  const otherName = (rel: { mentee: { fullName: string }; mentor: { fullName: string } }) =>
    role === 'MENTEE' ? rel.mentor.fullName : rel.mentee.fullName;

  const events = [
    ...todos,
    // No-time meetings (nullable scheduledAt) don't belong on a calendar.
    ...meetings.filter((m) => m.scheduledAt && m.relation).map((m) => ({
      id: `meeting-${m.id}`,
      type: 'meeting' as const,
      title: m.title,
      who: otherName(m.relation!),
      date: m.scheduledAt!.toISOString(),
      // How long it runs, for the .ics download (#2005); null = the one default.
      durationMinutes: m.durationMinutes ?? null,
      link: m.meetLink ?? null,
    })),
    // One entry per occurrence of the rule — not one per attendee. The weekly
    // project call is a single event and shows its own title; the project name
    // is the context line, where a one-to-one meeting shows the mentee's name.
    ...series.flatMap((s) =>
      ruleOccurrences(s, seriesFrom, seriesTo).map((when) => ({
        id: `series-${s.id}-${when.toISOString()}`,
        type: 'series' as const,
        title: s.title,
        // A standing 1:1 names the other participant, like a one-off meeting.
        who:
          s.project?.name ??
          (s.relation ? otherName(s.relation) : null) ??
          s.title,
        date: when.toISOString(),
        durationMinutes: s.durationMinutes ?? null,
        link: s.fixedLink ?? null,
        projectId: s.projectId,
      }))
    ),
    ...loggedMeetings.map((i) => ({
      id: `logged-${i.id}`,
      type: 'logged' as const,
      title: i.notes.slice(0, 80) || 'Meeting',
      who: otherName(i.relation),
      date: i.date.toISOString(),
      link:
        admin
          ? `/admin/candidates/${i.relation.menteeId}`
          : role === 'MENTOR'
            ? `/mentor/mentees/${i.relationId}`
            : null,
    })),
    // The session's own page, not the call link: the join link is the
    // events API's to hand out (confirmed registrants only).
    ...groupEvents.map((e) => ({
      id: `group-${e.id}`,
      type: 'group' as const,
      title: e.title,
      who: e.host.fullName,
      date: e.startsAt.toISOString(),
      durationMinutes: e.durationMinutes,
      link: eventLinkFor(role, e.id),
    })),
    ...relations.map((r) => ({
      id: `deadline-${r.id}`,
      type: 'deadline' as const,
      // The stage as this tenant and this reader's language call it. A mentee's
      // own deadline is named by the stage alone, not by their own name.
      ...(role === 'MENTEE'
        ? { title: '', who: stageLabel(stages, r.pipelineStatus, locale) }
        : { title: stageLabel(stages, r.pipelineStatus, locale), who: r.mentee.fullName }),
      date: r.stageDeadline!.toISOString(),
      overdue: isStageOverdue({ stageDeadline: r.stageDeadline, pipelineStatus: r.pipelineStatus }, stages),
      // A mentee sees their own deadline but has no admin page to land on
      // (#915) — a dead /admin link would 403/redirect.
      // A mentor's own page for the pair, for the same reason (#4282).
      link:
        role === 'MENTEE'
          ? '/portal/journey'
          : admin
            ? `/admin/candidates/${r.menteeId}`
            : `/mentor/mentees/${r.id}`,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return NextResponse.json({ events, from: from?.toISOString() ?? null, to: to?.toISOString() ?? null });
  });
}
