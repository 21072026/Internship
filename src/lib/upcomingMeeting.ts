import { prisma } from '@/lib/prisma';
import { parseDaysOfWeek, ruleOccurrences, SERIES_RULE_SELECT } from '@/lib/meetingSeriesOccurrences';
import { parseJaasMeetingLink } from '@/lib/meetingLink';
import { MAX_MEETING_MINUTES, meetingDurationMinutes } from '@/lib/meetingDuration';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

// "There is a meeting about to start / happening right now" (#51 follow-up).
//
// Two things can put a meeting on someone's calendar here, and the answer has to
// cover both:
//   1. a `Meeting` row — a one-off, or an occurrence generated from a series,
//      tied to a MentorshipRelation (so: its mentor and its mentee), or since
//      #1051 to a project or a conversation (so: its members / participants);
//   2. a `MeetingSeries` rule on a project — the recurring project call, which
//      every project member is expected at whether or not they have a relation
//      carrying that project.
//
// "Still going" is the meeting's own length after its start — the stored
// `durationMinutes` of the row or series, or the one default for a row written
// before it existed (src/lib/meetingDuration.ts, #1984) — unless a participant
// marked it ended (Meeting.endedAt / MeetingOccurrenceEnd), which hides it for
// everyone.
/** How early the dashboard starts announcing the next meeting. */
export const MEETING_LEAD_MINUTES = 30;

export interface UpcomingMeeting {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  meetLink: string | null;
  /** True while the meeting is inside its own duration. */
  ongoing: boolean;
  /** Its length in minutes — stored, or the default (#1984). */
  durationMinutes: number;
  /** Whole minutes until it starts; 0 once it has started. */
  minutesUntilStart: number;
  projectId: string | null;
  projectName: string | null;
  /** Who is in the JaaS room right now — null when unknown (no webhook feed). */
  live: { count: number; names: string[] } | null;
}

/** How long webhook-fed room state is trusted before it counts as stale — a
 * series' fixedLink reuses one room across occurrences, so an `active` row from
 * a missed ROOM_DESTROYED must not haunt next week's banner. */
const ROOM_STATE_FRESH_MS = 3 * 60 * 60 * 1000;

interface Candidate {
  id: string;
  title: string;
  startsAt: Date;
  durationMinutes: number;
  meetLink: string | null;
  projectId: string | null;
  projectName: string | null;
}

/**
 * The meeting to surface for this user: the one in progress if there is one,
 * otherwise the next one starting within the lead time. Null when neither.
 */
export async function getUpcomingMeeting(userId: string, now = new Date()): Promise<UpcomingMeeting | null> {
  if (!userId) return null;

  // Wide enough for the longest meeting the API accepts; each candidate is then
  // held to its OWN length below, so a 30-minute call is not offered for an hour.
  const windowStart = new Date(now.getTime() - MAX_MEETING_MINUTES * 60 * 1000);
  const windowEnd = new Date(now.getTime() + MEETING_LEAD_MINUTES * 60 * 1000);

  const [meetings, memberships, relationProjects] = await Promise.all([
    prisma.meeting.findMany({
      where: {
        scheduledAt: { gte: windowStart, lte: windowEnd },
        // Marked over by a participant — gone for everyone, not just the marker.
        endedAt: null,
        // Called off (#1980) — the banner is "there is a meeting now", and a
        // cancelled one is exactly what nobody should be told to join.
        status: 'SCHEDULED',
        // A Meeting row hangs off a relation, a project or a conversation (#1051);
        // whichever it is, the user is expected there if they are on that side of it.
        OR: [
          { relation: { OR: [{ mentorId: userId }, { menteeId: userId }] } },
          { project: { members: { some: { userId } } } },
          { conversation: { participants: { some: { userId } } } },
        ],
      },
      orderBy: { scheduledAt: 'asc' },
      select: {
        id: true,
        title: true,
        scheduledAt: true,
        durationMinutes: true,
        meetLink: true,
        projectId: true,
        project: { select: { name: true } },
        relation: { select: { projectId: true, project: { select: { name: true } } } },
      },
    }),
    prisma.projectMember.findMany({ where: { userId }, select: { projectId: true } }),
    prisma.mentorshipRelation.findMany({
      where: { OR: [{ mentorId: userId }, { menteeId: userId }], status: 'ACTIVE', projectId: { not: null } },
      select: { projectId: true },
    }),
  ]);

  const candidates: Candidate[] = meetings
    .filter((m) => m.scheduledAt)
    .map((m) => ({
      id: m.id,
      title: m.title,
      startsAt: m.scheduledAt!,
      durationMinutes: meetingDurationMinutes(m),
      meetLink: m.meetLink,
      projectId: m.projectId ?? m.relation?.projectId ?? null,
      projectName: m.project?.name ?? m.relation?.project?.name ?? null,
    }));

  const projectIds = [
    ...new Set([
      ...memberships.map((m) => m.projectId),
      ...relationProjects.map((r) => r.projectId!).filter(Boolean),
    ]),
  ];

  {
    // A project's recurring call for its team, and a standing 1:1 (#2013) for
    // the two people of its relation.
    const series = await prisma.meetingSeries.findMany({
      where: {
        active: true,
        OR: [
          ...(projectIds.length > 0 ? [{ projectId: { in: projectIds }, project: { is: RUNNING_PROJECT_WHERE } }] : []),
          { relation: { is: { status: 'ACTIVE', OR: [{ mentorId: userId }, { menteeId: userId }] } } },
        ],
      },
      select: {
        id: true,
        title: true,
        ...SERIES_RULE_SELECT,
        durationMinutes: true,
        fixedLink: true,
        projectId: true,
        project: { select: { name: true } },
      },
    });
    // Occurrence-level end marks: a synthesized occurrence has no Meeting row to
    // carry `endedAt`, so its mark lives in its own table (same key shape as
    // MeetingSeriesReminder). Ending a generated Meeting row writes both marks,
    // so this one check covers every viewer's representation of the event.
    const ends = await prisma.meetingOccurrenceEnd.findMany({
      where: { seriesId: { in: series.map((s) => s.id) }, occurrenceAt: { gte: windowStart, lte: windowEnd } },
      select: { seriesId: true, occurrenceAt: true },
    });
    const endedOccurrences = new Set(ends.map((e) => `${e.seriesId}:${e.occurrenceAt.toISOString()}`));
    for (const s of series) {
      if (parseDaysOfWeek(s.daysOfWeek).length === 0) continue;
      for (const when of ruleOccurrences(s, windowStart, windowEnd)) {
        if (endedOccurrences.has(`${s.id}:${when.toISOString()}`)) continue;
        candidates.push({
          id: `${s.id}:${when.toISOString()}`,
          title: s.title,
          startsAt: when,
          durationMinutes: meetingDurationMinutes(s),
          meetLink: s.fixedLink,
          projectId: s.projectId,
          projectName: s.project?.name ?? null,
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  // A series occurrence and the Meeting row generated from it are the same event;
  // the Meeting row was pushed first, so keep that one.
  const seen = new Set<string>();
  const unique = candidates.filter((c) => {
    const key = `${c.startsAt.toISOString()}|${c.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const ongoing = unique
    .filter((c) => c.startsAt <= now && c.startsAt.getTime() + c.durationMinutes * 60_000 > now.getTime())
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  const upcoming = unique
    .filter((c) => c.startsAt > now)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  // In progress wins over "starts in 20 minutes": it is the one you are late for.
  const pick = ongoing[0] ?? upcoming[0];
  if (!pick) return null;

  const startsAt = pick.startsAt;
  const endsAt = new Date(startsAt.getTime() + pick.durationMinutes * 60_000);
  return {
    id: pick.id,
    title: pick.title,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    meetLink: pick.meetLink,
    ongoing: startsAt <= now,
    durationMinutes: pick.durationMinutes,
    minutesUntilStart: Math.max(0, Math.ceil((startsAt.getTime() - now.getTime()) / 60000)),
    projectId: pick.projectId,
    projectName: pick.projectName,
    live: await liveRoomState(pick.meetLink, now),
  };
}

// Who is in the meeting's JaaS room right now, per the webhook feed
// (/api/webhooks/jaas). Null whenever nothing trustworthy is known — no JaaS
// link, no webhook configured, room idle, or state stale — and the banner then
// says nothing rather than guessing.
async function liveRoomState(meetLink: string | null, now: Date): Promise<UpcomingMeeting['live']> {
  const ref = parseJaasMeetingLink(meetLink);
  if (!ref) return null;
  const state = await prisma.meetingRoomState.findUnique({
    where: { room: ref.room },
    select: { active: true, participants: true, updatedAt: true },
  });
  if (!state?.active) return null;
  if (now.getTime() - state.updatedAt.getTime() > ROOM_STATE_FRESH_MS) return null;
  const list = Array.isArray(state.participants) ? state.participants : [];
  const names = list
    .map((p) => (p && typeof p === 'object' && 'name' in p && typeof p.name === 'string' ? p.name.trim() : ''))
    .filter(Boolean);
  // Count the anonymous too: an entry with no usable name is still a person.
  return { count: list.length, names };
}
