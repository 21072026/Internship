import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { randomBytes } from 'crypto';
import { sendMeetingInviteEmail } from '@/services/emailService';
import { emit } from '@/lib/events/emit';
import { withTenantScope } from '@/lib/orgContext';
import { enforceRateLimit } from '@/lib/rateLimit';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { notify } from '@/lib/notify';
import { dictionaryFor, emailDictionary } from '@/i18n/emailDictionary';
import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { interpolate } from '@/lib/interpolate';
import { resolveMeetingContext, resolveMeetingLink, type Invitee } from '@/lib/meetingContext';
import { meetingLinkRefusal } from '@/lib/meetingRoom';
import { requireCapability } from '@/lib/capabilityGate';
import { logger } from '@/lib/logger';

// "Start a meeting now" (#1052).
//
// The difference from POST /api/meetings is not the scheduling — it is that the
// caller gets the room back in the response. The planner endpoint answers with
// `{ created }` only, so a UI wanting to show or open the link has to re-fetch
// the list; that round trip is exactly what makes "start a call with this
// person" feel slow. Here the room is always time-less (no RSVP, no reminder)
// and the link comes straight back.
//
// POST /api/meetings is untouched — its contract has other callers.
const schema = z.object({
  title: z.string().min(1).max(200),
  relationIds: z.array(z.string().min(1)).optional(),
  projectId: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Each call fans out invite emails, so it is worth a cap of its own.
  const limited = enforceRateLimit(request, 'meeting-instant', { limit: 10, windowMs: 60_000 });
  if (limited) return limited;

  return await withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { title, relationIds, projectId, conversationId } = parsed.data;
    // An instant meeting on a project is a projects-module write (#2502).
    if (projectId) {
      const capGate = await requireCapability(session.user.orgId, 'projects');
      if (capGate) return capGate;
    }

    const ctx = await resolveMeetingContext(session.user, { relationIds, projectId, conversationId });
    if (!ctx.ok) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

    // The other half of the same gate (#2504). A call started from a project's
    // group chat names only the room, so the check above — which reads the body
    // — saw no `projectId` and let it through, even though the room is a
    // projects-module object whose own creation IS gated
    // (`POST /api/conversations`). The room's project is known only once the
    // context resolves, so the gate lands here: still before the link is
    // resolved and before anything is written. A DIRECT chat carries no project
    // and is core messaging, so it is untouched.
    if (ctx.owningProjectId && ctx.owningProjectId !== projectId) {
      const capGate = await requireCapability(session.user.orgId, 'projects');
      if (capGate) return capGate;
    }

    // The head-count decides the host: the JaaS tenant while the month's
    // participant allowance still has room for this room, the public instance
    // otherwise (#2011). resolveMeetingContext already excluded the organizer
    // from the list, and the resolver adds them back when it projects.
    // There is no paste box here, so under a tenant policy that wants an
    // external room the organizer's saved personal room is what makes an
    // instant meeting possible at all (#2007).
    const resolved = await resolveMeetingLink({
      inviteeCount: ctx.invitees.length,
      orgId: session.user.orgId,
      organizerId: session.user.id,
    });
    if (!resolved.ok) return meetingLinkRefusal(resolved);
    const meetLink = resolved.link;

    // RELATION keeps the established shape — one row (and one RSVP token) per
    // relation, all sharing the room. PROJECT/CONVERSATION are a single row: the
    // invitee list is derived from membership, not from N relations.
    let meetingId: string;
    if (ctx.kind === 'RELATION') {
      const rows = await Promise.all(
        ctx.relationIds.map((relationId) =>
          prisma.meeting.create({
            data: {
              relationId,
              title,
              scheduledAt: null,
              meetLink,
              rsvpToken: randomBytes(24).toString('hex'),
              createdById: session.user.id,
            },
            select: { id: true, relationId: true, rsvpToken: true },
          })
        )
      );
      meetingId = rows[0].id;
      await inviteAll(ctx.invitees, rows, title, meetLink, session.user.name ?? null, session.user.orgId);
    } else {
      const row = await prisma.meeting.create({
        data: {
          projectId: ctx.projectId,
          conversationId: ctx.conversationId,
          title,
          scheduledAt: null,
          meetLink,
          rsvpToken: randomBytes(24).toString('hex'),
          createdById: session.user.id,
        },
        select: { id: true, relationId: true, rsvpToken: true },
      });
      meetingId = row.id;

      // A call started from a chat belongs in that chat (#1055): the people who
      // are already reading the thread shouldn't have to find the link in a
      // notification. Posted as the organizer, not as a faceless system row —
      // Message has no system flag, and "who called us in" is worth knowing.
      if (ctx.conversationId) {
        // Written as the organizer, so in the organizer's language: one row is
        // read by everybody in the thread.
        const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { preferredLanguage: true } });
        const loc: Locale = isLocale(me?.preferredLanguage ?? undefined) ? (me!.preferredLanguage as Locale) : defaultLocale;
        const copy = (await emailDictionary(loc, session.user.orgId).catch(() => dictionaryFor(loc, null))).personMail;
        const line = interpolate(copy.instantMeeting.chat, { name: session.user.name ?? copy.message.someone, title });
        await prisma.message.create({
          data: {
            conversationId: ctx.conversationId,
            senderId: session.user.id,
            body: `${line}\n${meetLink}`,
            channel: 'IN_APP',
          },
        });
      }

      await inviteAll(ctx.invitees, [row], title, meetLink, session.user.name ?? null, session.user.orgId);
    }

    await emit('meeting.scheduled', {
      title,
      scheduledAt: null,
      count: ctx.invitees.length,
      instant: true,
    }, { orgId: session.user.orgId ?? null, actor: { id: session.user.id, type: 'user' } });

    return NextResponse.json({ meetingId, meetLink, invited: ctx.invitees.length }, { status: 201 });
  });
}

type Row = { id: string; relationId: string | null; rsvpToken: string };

// Notify every invitee: always in-app, email only when they haven't opted out.
// A failure for one recipient must not sink the meeting that was already created.
async function inviteAll(
  invitees: Invitee[],
  rows: Row[],
  title: string,
  meetLink: string,
  organizer: string | null,
  // The organizer's tenant — the mail's links open its product host (#2495).
  orgId: string | null | undefined,
) {
  await Promise.all(
    invitees.map(async (inv) => {
      // In-app first — it's the channel that always works.
      await notify(
        inv.userId,
        organizer ? 'meeting.started' : 'meeting.startedGeneric',
        organizer ? { organizer, title } : { title },
        meetLink
      );
      // One check, on this mail's own group. The `emailAllowed(inv,
      // 'meetingReminders')` conjunct that used to stand in front of it reads a
      // key mapping to meeting_reminders, so an opt-out from the automated
      // reminder blast killed the invitation too — invisibly, because the
      // preference surfaces showed meeting_invites as ON. That key is now in
      // meeting_invites.legacy, so the opt-out survives where it is displayed
      // and an explicit opt-in can override it.
      if (!emailGroupAllowedForCategory(inv, 'meeting-invite')) return;
      // For a relation invite, use that relation's own token; otherwise any row
      // works (a project/chat meeting has exactly one).
      const row = inv.relationId ? rows.find((r) => r.relationId === inv.relationId) : rows[0];
      if (!row) return;
      try {
        await sendMeetingInviteEmail({
          to: inv.email,
          fullName: inv.fullName,
          title,
          scheduledAt: null,
          meetLink,
          rsvpToken: row.rsvpToken,
          timeZone: inv.timezone,
          // One mail per invitee, so the id is this invitee's — the organizer is
          // not in `invitees` and must not be charged with anyone's opt-out.
          userId: inv.userId,
          // …and the same goes for the language it is written in (#1720).
          locale: inv.preferredLanguage,
          orgId,
        });
      } catch (e) {
        logger.error('Instant meeting invite email failed', { error: e });
      }
    })
  );
}
