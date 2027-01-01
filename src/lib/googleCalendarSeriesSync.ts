import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { anyCalendarSyncEnabled, CALENDAR_SYNC_PROVIDERS, enabledSyncProviders, type SeriesEvent } from '@/lib/calendar/provider';
import { CALENDAR_WITHDRAW_MS } from '@/lib/googleCalendarSync';
import { nextRuleOccurrence, parseDaysOfWeek } from '@/lib/meetingSeriesOccurrences';
import { lastMeetingDay, type SeriesCadence } from '@/lib/seriesRule';
import { resolveTimeZone } from '@/lib/timezone';
import { weekdays } from '@/lib/seriesRrule';
import { productNameForOrg } from '@/lib/orgBrand';
import { forgetBusy } from '@/lib/calendarFreeBusy';
import { logger } from '@/lib/logger';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

/**
 * A recurring meeting on its people's own calendars (#2654) — Google, and since
 * #4362 Microsoft 365, through the CalendarSyncProvider interface. The file keeps
 * its historical name, like googleCalendarSync.ts.
 *
 * A `MeetingSeries` is a rule, not rows (#1110): its occurrences are expanded on
 * the fly and have no `Meeting` row, so `pushMeeting()` had nothing to push and
 * a weekly project call never reached anybody's calendar. The mirror is ONE
 * recurring event per connected calendar, and it is keyed by
 * `CalendarEventLink.seriesId`. Occurrences are NEVER materialised to
 * make this work, because that is the ghost-row bug #1110 removed.
 *
 * `syncSeries()` reconciles, it does not just push. The audience is the
 * project's members (or, for a standing 1:1, #2013, the relation's two people), and a series can change project, lose members or be
 * cancelled, so every call brings the calendars to the series' current state:
 * an active series is POSTed (or PATCHed on the event it already made) for
 * every connected member, and every other link is withdrawn.
 *
 * The same promise as the one-off mirror (googleCalendarSync.ts): a no-op unless
 * the integration is switched on and the person connected, and a failure is
 * recorded on the connection and never surfaces to whoever saved the series.
 */

export interface SyncableSeries extends SeriesCadence {
  id: string;
  projectId: string | null;
  /** A standing 1:1 (#2013): the audience is the relation's two people. */
  relationId?: string | null;
  title: string;
  daysOfWeek: unknown;
  timeOfDay: string;
  timeZone: string | null;
  durationMinutes: number | null;
  fixedLink: string | null;
  active: boolean;
}

/** The series as one event, or null when it has nothing left to repeat. */
function eventOf(series: SyncableSeries): SeriesEvent | null {
  const days = weekdays(series.daysOfWeek);
  // The next REAL occurrence (#2013): a meeting week of the cadence, before its
  // end — or none, and the calendars are withdrawn below.
  const first = series.active && days.length > 0 ? nextRuleOccurrence(series) : null;
  if (!first) return null;
  return {
    title: series.title,
    first,
    durationMinutes: series.durationMinutes,
    timeZone: resolveTimeZone(series.timeZone),
    link: series.fixedLink,
    days,
    intervalWeeks: Math.max(1, Math.trunc(Number(series.intervalWeeks ?? 1)) || 1),
    lastDay: lastMeetingDay(parseDaysOfWeek(series.daysOfWeek), series),
  };
}

async function audienceOf(series: SyncableSeries): Promise<string[]> {
  if (series.relationId) {
    // Only while the pairing is live: a completed relation's 1:1 is withdrawn
    // from both calendars by the reconcile below, like a cancelled series.
    const relation = await prisma.mentorshipRelation.findFirst({
      where: { id: series.relationId, status: 'ACTIVE' },
      select: { mentorId: true, menteeId: true },
    });
    return relation ? [...new Set([relation.mentorId, relation.menteeId])] : [];
  }
  if (!series.projectId) return [];
  // A closed project meets no more: its event is withdrawn like a completed relation's.
  const members = await prisma.projectMember.findMany({
    where: { projectId: series.projectId, project: { is: RUNNING_PROJECT_WHERE } },
    select: { userId: true },
  });
  return [...new Set(members.map((m) => m.userId))];
}

type StaleLink = { id: string; externalEventId: string; connection: { userId: string; calendarId: string; provider: string } };

async function deleteLink(link: StaleLink) {
  const provider = CALENDAR_SYNC_PROVIDERS.find((p) => p.kind === link.connection.provider);
  const auth = await provider?.accessTokenFor(link.connection.userId);
  if (provider && auth) {
    await provider.deleteEvent(auth, link.connection.calendarId, link.externalEventId).catch(() => {});
    forgetBusy(auth.connectionId);
  }
  // Dropped either way, for the reason removeMeeting() gives: a link to an
  // event we can no longer reach is worse than no link.
  await prisma.calendarEventLink.delete({ where: { id: link.id } }).catch(() => {});
}

/**
 * Bring every connected calendar to the series' current state. Returns how many
 * events were written (created or updated). `only` writes one person's calendar at
 * one provider and withdraws nothing: a calendar that was just connected.
 */
export async function syncSeries(series: SyncableSeries, only?: { userId: string; kind: string }): Promise<number> {
  const providers = enabledSyncProviders().filter((p) => !only || p.kind === only.kind);
  if (providers.length === 0) return 0;

  const event = eventOf(series);
  const audience = (event ? await audienceOf(series) : []).filter((id) => !only || id === only.userId);

  let pushed = 0;
  const kept = new Set<string>();
  for (const userId of audience) {
    // Named per RECIPIENT: the event lands in that person's calendar and must
    // name the product their account lives in (docs/worlds.md).
    let product: string | null = null;
    for (const provider of providers) {
      const auth = await provider.accessTokenFor(userId);
      if (!auth) continue;
      kept.add(auth.connectionId);
      if (product === null) {
        const owner = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
        product = await productNameForOrg(owner?.orgId);
      }

      const link = await prisma.calendarEventLink.findUnique({
        where: { seriesId_connectionId: { seriesId: series.id, connectionId: auth.connectionId } },
      });
      const res = await provider.writeSeries(auth, event!, product, link?.externalEventId ?? null).catch(() => null);
      forgetBusy(auth.connectionId);
      if (!res || !res.ok) {
        await provider.noteError(auth.connectionId, res?.status ? `Calendar write failed (${res.status})` : 'Calendar write failed');
        // A remembered event the provider no longer has: forget it, so the next
        // sync creates a fresh one instead of patching a ghost.
        if (res?.status === 404 && link) {
          await prisma.calendarEventLink.delete({ where: { id: link.id } }).catch(() => {});
        }
        continue;
      }

      const eventId = res.eventId ?? link?.externalEventId;
      if (eventId) {
        await prisma.calendarEventLink.upsert({
          where: { seriesId_connectionId: { seriesId: series.id, connectionId: auth.connectionId } },
          update: { externalEventId: eventId, pushedAt: new Date() },
          create: { seriesId: series.id, connectionId: auth.connectionId, externalEventId: eventId },
        });
      }
      await prisma.calendarConnection
        .update({ where: { id: auth.connectionId }, data: { lastSyncAt: new Date(), lastError: null } })
        .catch(() => {});
      pushed++;
    }
  }

  if (only) return pushed;

  // Everyone the series no longer reaches: cancelled, moved to another project,
  // removed from this one, or a rule with no weekday left. Only of a provider
  // that is switched on — the others could not be told.
  const stale = await prisma.calendarEventLink.findMany({
    where: {
      seriesId: series.id,
      connection: { provider: { in: providers.map((p) => p.kind) } },
      ...(kept.size > 0 ? { connectionId: { notIn: [...kept] } } : {}),
    },
    include: { connection: { select: { userId: true, calendarId: true, provider: true } } },
  });
  for (const link of stale) await deleteLink(link);

  return pushed;
}

/**
 * The same reconciliation, bounded by `timeoutMs` and never rejecting. The
 * series save awaits it only on a cancel (a DELETE, or a PUT to inactive), so
 * the withdrawal has run before the caller answers, as `withdrawMeetings()`
 * does. A calendar that does not answer never makes a save hang.
 */
export async function syncSeriesBounded(series: SyncableSeries, timeoutMs = CALENDAR_WITHDRAW_MS): Promise<void> {
  if (!anyCalendarSyncEnabled()) return;
  const work = syncSeries(series).catch((e) => logger.error('Calendar series sync failed', { error: e }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  await Promise.race([work, deadline]);
  if (timer) clearTimeout(timer);
}

/** Fire-and-forget, for a create or a schedule change: the save never waits on a provider. */
export function syncSeriesInBackground(series: SyncableSeries): void {
  if (!anyCalendarSyncEnabled()) return;
  void syncSeries(series).catch((e) => logger.error('Calendar series sync failed', { error: e }));
}

/**
 * Reconcile the active series of a relation or a project after its PEOPLE
 * changed (#4347): the audience is read live, so a leaver's event is withdrawn
 * and a joiner gets one. Also after a project was closed or opened again.
 */
export async function syncSeriesOf(where: Pick<Prisma.MeetingSeriesWhereInput, 'relationId' | 'projectId'>): Promise<void> {
  if (!anyCalendarSyncEnabled()) return;
  for (const series of await prisma.meetingSeries.findMany({ where: { ...where, active: true } })) await syncSeries(series);
}

/** The same for a project's member change; the request never waits on a provider. */
export function syncProjectSeriesInBackground(projectId: string): void {
  void syncSeriesOf({ projectId }).catch((e) => logger.error('Calendar series sync failed', { error: e }));
}
