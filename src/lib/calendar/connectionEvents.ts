import { logger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { enabledSyncProviders } from '@/lib/calendar/provider';
import { pushMeeting } from '@/lib/googleCalendarSync';
import { pushableSelect } from '@/lib/calendar/pushable';
import { syncSeries } from '@/lib/googleCalendarSeriesSync';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

type Kind = 'GOOGLE' | 'MICROSOFT';

/** Meetings written on connect; a person with more ahead gets the nearest ones. */
const MAX_MEETINGS = 200;

/**
 * What is already planned, written to a calendar that was just connected (#4378):
 * every push site only knows what changes from now on. One provider only, and
 * only rows older than the connection — anything newer was pushed by its own
 * save, and writing it here as well would put it in the calendar twice.
 */
export async function fillCalendar(userId: string, kind: Kind, connectedAt: Date): Promise<void> {
  if (!enabledSyncProviders().some((p) => p.kind === kind)) return;
  const mine = { OR: [{ mentorId: userId }, { menteeId: userId }] };
  const meetings = await prisma.meeting.findMany({
    where: {
      createdAt: { lt: connectedAt },
      scheduledAt: { gt: new Date() },
      status: 'SCHEDULED',
      endedAt: null,
      OR: [{ createdById: userId }, { relation: mine }],
    },
    orderBy: { scheduledAt: 'asc' },
    take: MAX_MEETINGS,
    select: pushableSelect,
  });
  for (const m of meetings) await pushMeeting(m, [userId], kind);

  const series = await prisma.meetingSeries.findMany({
    where: {
      createdAt: { lt: connectedAt },
      active: true,
      OR: [{ relation: { status: 'ACTIVE', ...mine } }, { project: { ...RUNNING_PROJECT_WHERE, members: { some: { userId } } } }],
    },
  });
  for (const s of series) await syncSeries(s, { userId, kind });
}

/** How long a disconnect waits for the provider before it forgets the tokens anyway. */
const CLEAR_MS = 8_000;
const AT_ONCE = 5;

/**
 * Take what is still to come out of a calendar that is about to be disconnected
 * (#4378). Without the tokens nobody can move or cancel those events, so a
 * rescheduled meeting would stand there at its old time. What is over stays.
 * Bounded and never rejecting: a person's disconnect does not depend on a
 * provider answering.
 */
export async function clearCalendar(userId: string, kind: Kind): Promise<void> {
  const provider = enabledSyncProviders().find((p) => p.kind === kind);
  if (!provider) return;
  const deadline = Date.now() + CLEAR_MS;
  const work = async () => {
    const auth = await provider.accessTokenFor(userId);
    if (!auth) return;
    const links = await prisma.calendarEventLink.findMany({
      where: { connectionId: auth.connectionId, OR: [{ seriesId: { not: null } }, { meeting: { scheduledAt: { gt: new Date() } } }] },
      select: { externalEventId: true },
    });
    for (let i = 0; i < links.length && Date.now() < deadline; i += AT_ONCE) {
      await Promise.all(links.slice(i, i + AT_ONCE).map((l) => provider.deleteEvent(auth, auth.calendarId, l.externalEventId).catch(() => {})));
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work().catch((e) => logger.error('Calendar clear failed', { error: e })),
    new Promise<void>((resolve) => { timer = setTimeout(resolve, CLEAR_MS); }),
  ]);
  clearTimeout(timer);
}
