import { prisma } from '@/lib/prisma';
import { canPostToConversation, getConversationIfAllowed } from '@/lib/conversations';
import { projectInCallerTenant } from '@/lib/projectAccess';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import type { Session } from 'next-auth';
import type { Prisma } from '@prisma/client';
import { programGrantsFor } from '@/lib/authzScope';
import { reportRelationScope } from '@/lib/programScopeRule';

// A meeting hangs off exactly one context (#1051). MySQL can't express
// "exactly one of three columns is set" as a CHECK constraint, so the rule is
// enforced here and every write path goes through `resolveMeetingContext`.

export type MeetingContextKind = 'RELATION' | 'PROJECT' | 'CONVERSATION';

export interface MeetingContextInput {
  relationIds?: string[];
  projectId?: string;
  conversationId?: string;
}

export interface Invitee {
  userId: string;
  email: string;
  fullName: string | null;
  timezone?: string | null;
  /** The invitee's own language, for the mail (#1720) — same role as `timezone`. */
  preferredLanguage?: string | null;
  emailNotifications?: boolean | null;
  notificationPrefs?: unknown;
  // Set only for RELATION context: the relation this invitee is reached through,
  // so the caller can keep writing one Meeting row (and one RSVP token) per
  // relation, exactly as /api/meetings always has.
  relationId?: string;
}

export type ResolvedMeetingContext =
  | {
      ok: true;
      kind: MeetingContextKind;
      relationIds: string[];
      projectId: string | null;
      conversationId: string | null;
      /**
       * The project this meeting is *of*, for capability purposes only — which
       * is not the same question as `projectId` above.
       *
       * `projectId` is the meeting's own context and stays null for a
       * CONVERSATION, because a meeting hangs off exactly ONE context (#1051)
       * and writing both would break that rule. But a call started in a
       * project's group room is still a projects-module write, and the caller
       * only names the room (`conversationId`), so the gate had nothing to read
       * and never ran (#2504). This carries the owning project out to the route
       * without touching the context the row is written with.
       *
       * Null for RELATION: a mentorship 1:1 is core mentorship, not the projects
       * module, even when the relation happens to carry a project. Null for a
       * DIRECT conversation for the same reason.
       */
      owningProjectId: string | null;
      invitees: Invitee[];
    }
  | { ok: false; status: 400 | 403 | 404; error: string };

interface SessionUser {
  id: string;
  role: string;
  companyId?: string | null;
  orgId?: string | null;
}

// How many context keys the input sets. Anything but 1 is a client bug.
export function countContexts(input: MeetingContextInput): number {
  let n = 0;
  if (input.relationIds && input.relationIds.length > 0) n++;
  if (input.projectId) n++;
  if (input.conversationId) n++;
  return n;
}

// The shared video room. Jitsi needs no account and — unlike Meet/Zoom — allows
// being embedded in an iframe, which is what the in-app side panel relies on.
// Re-exported here because every write path already imports it from this module;
// the implementation (and the JaaS/public-instance choice) lives in
// @/lib/meetingRoom, and the embeddability check in @/lib/meetingLink so client
// components can import it.
export { resolveMeetingLink } from '@/lib/meetingRoom';

const INVITEE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  timezone: true,
  // #1720: the meeting mail is written per invitee (each reads the time on their
  // own clock), so it reads their language off the same row.
  preferredLanguage: true,
  emailNotifications: true,
  notificationPrefs: true,
} as const;

// Validate the context and resolve who gets invited — always server-side:
// hiding a button is not authorization.
export async function resolveMeetingContext(
  user: SessionUser,
  input: MeetingContextInput
): Promise<ResolvedMeetingContext> {
  const contexts = countContexts(input);
  if (contexts !== 1) {
    return { ok: false, status: 400, error: 'Exactly one of relationIds, projectId or conversationId is required' };
  }

  if (input.projectId) {
    // Read the project first, in the caller's tenant: ProjectMember carries no
    // org, so querying members directly would reach across tenants. Project is
    // a TENANT_MODEL, but the middleware only scopes with MT_ENFORCE_ISOLATION
    // on, so the tenant is asked explicitly (#2627) — another tenant's project
    // answers like a missing one, for an admin too.
    if (!(await projectInCallerTenant({ user }, input.projectId))) {
      return { ok: false, status: 404, error: 'Project not found' };
    }

    const members = await prisma.projectMember.findMany({
      where: { projectId: input.projectId },
      select: { userId: true, role: true, user: { select: INVITEE_SELECT } },
    });
    if (members.length === 0) {
      // Either the project doesn't exist or it has no members — same answer, so
      // a probe can't tell the two apart.
      return { ok: false, status: 404, error: 'Project not found' };
    }
    const me = members.find((m) => m.userId === user.id);
    // Admins reach every project of their tenant; otherwise only OWNER/MENTOR members may start
    // a meeting for the whole team (mentee members join, they don't summon).
    if (user.role !== 'ADMIN' && (!me || me.role === 'MENTEE')) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    return {
      ok: true,
      kind: 'PROJECT',
      relationIds: [],
      projectId: input.projectId,
      conversationId: null,
      owningProjectId: input.projectId,
      invitees: members
        .filter((m) => m.userId !== user.id)
        .map((m) => ({ userId: m.userId, ...m.user, email: m.user.email })),
    };
  }

  if (input.conversationId) {
    const participants = await prisma.conversationParticipant.findMany({
      where: { conversationId: input.conversationId },
      select: { userId: true, user: { select: INVITEE_SELECT } },
    });
    if (participants.length === 0) {
      return { ok: false, status: 404, error: 'Conversation not found' };
    }
    // Starting a call in a chat WRITES into that chat — the caller posts the
    // "📹 … started a meeting" line (#1055) — so the rule for starting one is
    // the rule for writing one, and it is asked of the conversation itself
    // rather than re-derived from participant rows here.
    //
    // Participation alone was not that rule. `Conversation.projectId` is
    // nullable with `onDelete: SetNull`, so a project's GROUP room outlives the
    // project as an orphan while every participant row survives — and both
    // messaging helpers refuse an orphan outright, for everyone. Reading it and
    // posting to it were 403 while a call in it was 201, complete with the
    // message it drops into the thread and an invite mail to every historical
    // participant (#2503). `canPostToConversation` already requires
    // participation, so the check it replaces is subsumed, not dropped: a
    // non-participant is still refused, admin or otherwise.
    const conversation = await getConversationIfAllowed(user, input.conversationId);
    if (!conversation || !(await canPostToConversation(user, conversation))) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    return {
      ok: true,
      kind: 'CONVERSATION',
      relationIds: [],
      projectId: null,
      conversationId: input.conversationId,
      // A GROUP room's project; null for a DIRECT chat, which carries none.
      owningProjectId: conversation.projectId,
      invitees: participants
        .filter((p) => p.userId !== user.id)
        .map((p) => ({ userId: p.userId, ...p.user, email: p.user.email })),
    };
  }

  const relationIds = input.relationIds ?? [];
  // Same scoping rule as /api/meetings: an admin schedules for any relation of
  // their tenant, a mentor only for their own. The tenant is a term of its own
  // (#2627): with the middleware dormant, an admin's "any" was every tenant's.
  // A PROGRAM_ADMIN its programmes' (#1577); null grants = the whole tenant.
  const grants = await programGrantsFor(user);
  const where: Prisma.MentorshipRelationWhereInput =
    user.role === 'ADMIN'
      ? { AND: [{ id: { in: relationIds } }, reportRelationScope(grants ?? undefined) ?? {}] }
      : { id: { in: relationIds }, mentorId: user.id };
  const relations = await prisma.mentorshipRelation.findMany({
    where: withinTenant(where, await tenantWhere({ user } as Session)),
    select: { id: true, mentee: { select: INVITEE_SELECT } },
  });
  if (relations.length === 0) {
    return { ok: false, status: 404, error: 'No accessible relations' };
  }
  return {
    ok: true,
    kind: 'RELATION',
    relationIds: relations.map((r) => r.id),
    projectId: null,
    conversationId: null,
    owningProjectId: null,
    invitees: relations.map((r) => ({
      userId: r.mentee.id,
      ...r.mentee,
      email: r.mentee.email,
      relationId: r.id,
    })),
  };
}
