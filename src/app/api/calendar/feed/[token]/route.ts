import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { buildFeedIcs, feedFilename } from '@/lib/ics';
import { parseWallClockInZone } from '@/lib/timezone';
import { enforceRateLimit } from '@/lib/rateLimit';
import { ruleOccurrences, SERIES_RULE_SELECT } from '@/lib/meetingSeriesOccurrences';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { orgWhere, withinTenant } from '@/lib/tenantFilter';
import { defaultOrgId } from '@/lib/defaultOrg';
import { productNameForOrg } from '@/lib/orgBrand';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import { programGrantsFor } from '@/lib/authzScope';
import { reportRelationScope } from '@/lib/programScopeRule';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Overall event cap, kept from #915 and applied to the whole fan-out, not per query. */
const MAX_EVENTS = 500;
/** How long a stage-deadline marker occupies in a subscribed calendar. */
const DEADLINE_EVENT_MINUTES = 30;

/** The day of an instant stored as a date (UTC midnight), or undefined for a real moment. */
const storedDay = (at: Date) => (at.getTime() % DAY_MS === 0 ? at.toISOString().slice(0, 10) : undefined);

// GET — personal ICS subscription feed (#915). Public by design (calendar apps
// can't log in); the unguessable per-user token from /api/account/ics-feed is
// the credential and can be rotated/revoked there. Deliberately PII-minimal:
// each event carries a title and a time, nothing else — no join links, no
// participant names — so a leaked URL exposes as little as possible.
//
// Since #2015 the feed carries everything the in-app calendar shows, scoped by
// role exactly as /api/calendar-events does: relation meetings, project and
// conversation meetings the user belongs to, recurring series occurrences and
// stage deadlines. The title-and-time-only rule survives that widening — the
// selects below deliberately fetch no name, no link and no project.
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const limited = enforceRateLimit(request, 'ics-feed', { limit: 60, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;

  const { token } = await params;
  const user = await prisma.user.findUnique({ where: { icsFeedToken: token }, select: { id: true, role: true, orgId: true, timezone: true } });
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // The feed owner's tenant, by hand. The route has no session, so no tenant
  // context is bound and the Prisma middleware scopes nothing — and Meeting /
  // MeetingSeries are not tenant-registered anyway. Without this an ADMIN's
  // `relWhere = {}` subscribed them to every organization's meetings and
  // deadlines, the other product's included. A user whose `orgId` is still NULL
  // is the default org's (orgWhere's own rule), never unscoped.
  const orgId = user.orgId ?? (await defaultOrgId());
  const tenant = await orgWhere(orgId);

  // A window from 30 days back (context) to everything scheduled ahead. A
  // recurring rule has no last occurrence, so its expansion needs a finite
  // upper edge — the same 275-day default /api/calendar-events expands over.
  const since = new Date(Date.now() - 30 * DAY_MS);
  const until = new Date(Date.now() + 275 * DAY_MS);
  // A MENTOR is matched on *both* sides, not just `mentorId`: promoting a mentee
  // to mentor flips User.role in place and keeps every relation they hold as a
  // mentee, and the feed before #2015 matched either side for everyone. Scoping
  // to `mentorId` alone would silently drop their own internship meetings and
  // deadline from a calendar they had already subscribed to.
  // An ADMIN the tenant — a PROGRAM_ADMIN its programmes, as in the app (#1577).
  const reach = reportRelationScope((await programGrantsFor({ ...user, orgId })) ?? undefined) as Prisma.MentorshipRelationWhereInput | undefined;
  const roleRelWhere: Prisma.MentorshipRelationWhereInput =
    user.role === 'ADMIN'
      ? reach
        ? { OR: [reach, { mentorId: user.id }, { menteeId: user.id }] }
        : {}
      : user.role === 'MENTOR'
        ? { OR: [{ mentorId: user.id }, { menteeId: user.id }] }
        : { menteeId: user.id };
  const relWhere = withinTenant<Prisma.MentorshipRelationWhereInput>(roleRelWhere, tenant);

  // A sales rep's follow-up days (#3778): the day each of their own open records
  // is due a next step, the same items the sales calendar shows. Only where the
  // sales surface exists — an internship mentor's feed is unchanged.
  const salesFeed = hasSalesSurface(user.role, await shellCapabilities(orgId));

  const [meetings, teamMeetings, series, relations, followUps, groupSessions] = await Promise.all([
    // The user's own meetings, on either side of a relation. `seriesId: null`
    // drops the rows the old materialising generator left behind — the
    // occurrence is rendered from the rule below, and listing both double-books
    // the day (the same exclusion /api/calendar-events makes, #1110).
    prisma.meeting.findMany({
      // `status: 'SCHEDULED'` — a cancelled meeting (#1980) leaves the feed, so
      // a subscribed client drops it on the next refresh instead of holding a
      // slot nobody is coming to.
      where: {
        relationId: { not: null },
        seriesId: null,
        status: 'SCHEDULED',
        scheduledAt: { not: null, gte: since },
        relation: withinTenant(relWhere, tenant),
      },
      select: { id: true, title: true, scheduledAt: true, durationMinutes: true },
      orderBy: { scheduledAt: 'asc' },
      take: MAX_EVENTS,
    }),
    // Meetings that hang off a project or a conversation instead of a relation
    // (#1051) — membership is the scoping here, since there is no mentor/mentee
    // side to filter on.
    prisma.meeting.findMany({
      where: {
        scheduledAt: { not: null, gte: since },
        status: 'SCHEDULED',
        OR: [
          { project: { members: { some: { userId: user.id } } } },
          { conversation: { participants: { some: { userId: user.id } } } },
        ],
      },
      select: { id: true, title: true, scheduledAt: true, durationMinutes: true },
      orderBy: { scheduledAt: 'asc' },
      take: MAX_EVENTS,
    }),
    // The recurring project meetings this user is expected at, scoped as in
    // /api/calendar-events. `fixedLink` and the project name are deliberately
    // not selected: neither may reach the feed.
    prisma.meetingSeries.findMany({
      where: {
        active: true,
        OR: [
          {
            projectId: { not: null },
            project: {
              is: withinTenant<Prisma.ProjectWhereInput>(
                user.role === 'ADMIN' && !reach
                  ? RUNNING_PROJECT_WHERE
                  : {
                      ...RUNNING_PROJECT_WHERE,
                      OR: [
                        { members: { some: { userId: user.id } } },
                        { relations: { some: { AND: [roleRelWhere, { status: 'ACTIVE' }] } } },
                      ],
                    },
                tenant,
              ),
            },
          },
          // A standing 1:1 (#2013), scoped like the relation's own meetings.
          // …and only while the mentorship runs, like the banner and the reminders (#4279).
          { relationId: { not: null }, relation: { is: { ...relWhere, status: 'ACTIVE' } } },
        ],
      },
      select: { id: true, title: true, ...SERIES_RULE_SELECT, durationMinutes: true },
      // Deliberately uncapped: one rule expands into hundreds of occurrences, so
      // a cap here would drop whole recurring calls rather than trim the tail —
      // the MAX_EVENTS budget is applied once, to the merged event list below.
      orderBy: { createdAt: 'asc' },
    }),
    // Stage deadlines. No mentee relation is selected at all, so a participant
    // name cannot leak into the title by accident.
    prisma.mentorshipRelation.findMany({
      where: withinTenant({ ...relWhere, stageDeadline: { not: null, gte: since } }, tenant),
      select: { id: true, pipelineStatus: true, stageDeadline: true },
      // Soonest first, so a cap that bites keeps the deadlines that matter. An
      // ADMIN's `relWhere` is `{}`, so without an order MySQL would hand back an
      // arbitrary 500 rows and a deadline three days out could lose to one six
      // months out.
      orderBy: { stageDeadline: 'asc' },
      take: MAX_EVENTS,
    }),
    // Follow-ups: the rep's OWN records (`mentorId`), the day only — no lead
    // name, no note, the title-and-time rule above.
    salesFeed
      ? prisma.mentorshipRelation.findMany({
          where: withinTenant<Prisma.MentorshipRelationWhereInput>({ mentorId: user.id, status: 'ACTIVE', nextActionAt: { not: null, gte: since } }, tenant),
          select: { id: true, nextActionAt: true, nextActionTime: true },
          orderBy: { nextActionAt: 'asc' },
          take: MAX_EVENTS,
        })
      : Promise.resolve([]),
    // Group sessions (#4222), the in-app calendar's rule: hosted, or a confirmed
    // place; an admin sees every published one. Never a cancelled one.
    user.role === 'ADMIN' || user.role === 'MENTOR' || user.role === 'MENTEE'
      ? prisma.programEvent.findMany({
          where: {
            orgId,
            cancelledAt: null,
            startsAt: { gte: since },
            OR: [
              { hostId: user.id },
              { publishedAt: { not: null }, ...(user.role === 'ADMIN' && !reach ? {} : { registrations: { some: { userId: user.id, state: 'REGISTERED' } } }) },
            ],
          },
          select: { id: true, title: true, startsAt: true, durationMinutes: true },
          orderBy: { startsAt: 'asc' },
          take: MAX_EVENTS,
        })
      : Promise.resolve([]),
  ]);
  // The tenant's own stage names — a MARKETING org's funnel stages, not the
  // internship catalogue's.
  const stages = relations.length ? await resolvePipelineStages(orgId) : [];

  const events = [
    ...meetings.map((m) => ({ uid: m.id, title: m.title, start: m.scheduledAt!, durationMinutes: m.durationMinutes })),
    ...teamMeetings.map((m) => ({ uid: m.id, title: m.title, start: m.scheduledAt!, durationMinutes: m.durationMinutes })),
    // The same synthetic id /api/calendar-events (and the series invite mail)
    // uses, so a subscribed client and the app agree on which occurrence is
    // which instead of showing it twice.
    ...series.flatMap((s) =>
      ruleOccurrences(s, since, until).map((when) => ({
        uid: `series-${s.id}-${when.toISOString()}`,
        title: s.title,
        start: when,
        durationMinutes: s.durationMinutes,
      }))
    ),
    // The feed has no locale to read, so the stage label falls back to English.
    ...relations.map((r) => ({
      uid: `deadline-${r.id}`,
      title: stageLabel(stages, r.pipelineStatus),
      start: r.stageDeadline!,
      // A deadline is a moment, not a meeting: it keeps the half-hour marker it
      // always had rather than inheriting the meeting default (#1984).
      durationMinutes: DEADLINE_EVENT_MINUTES,
      // Picked as a date (stored at UTC midnight), it is that whole day.
      day: storedDay(r.stageDeadline!),
    })),
    ...groupSessions.map((g) => ({ uid: `group-${g.id}`, title: g.title, start: g.startsAt, durationMinutes: g.durationMinutes })),
    // The same synthetic id the sales calendar gives the item. A follow-up is a
    // day's reminder; one with a time is a half-hour marker on the rep's clock.
    ...followUps.map((r) => {
      const day = r.nextActionAt!.toISOString().slice(0, 10);
      const at = r.nextActionTime && user.timezone ? parseWallClockInZone(`${day}T${r.nextActionTime}`, user.timezone) : null;
      return {
        uid: `followup-${r.id}`,
        title: 'Follow-up',
        start: at ?? r.nextActionAt!,
        durationMinutes: DEADLINE_EVENT_MINUTES,
        day: at ? undefined : day,
      };
    }),
  ]
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .slice(0, MAX_EVENTS);

  // Named after the owner's product, read from the user row: a subscription is
  // fetched by a calendar app, so there is no host or session to ask. The
  // owner org's brand name, else its vertical's default (#2936).
  const product = await productNameForOrg(user.orgId);
  const ics = buildFeedIcs(product, events);
  return new NextResponse(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${feedFilename(product)}"`,
      'Cache-Control': 'private, max-age=300',
    },
  });
}
