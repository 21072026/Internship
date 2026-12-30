import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { inCallerTenant } from '@/lib/tenantFilter';
import { defaultOrgId } from '@/lib/defaultOrg';
import { adminDoorOpens } from '@/lib/messageAdminRule';
import { getThreadIfAllowed } from '@/lib/messaging';
import { projectInCallerTenant } from '@/lib/projectAccess';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import { isSalesStaffOf, orgOfSalesTeamKey, salesColleaguesMayMessage, salesTeamKey } from '@/lib/salesTeamMessagingRule';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { onlyReads, outsideProgram } from '@/lib/programReach';

interface SessionUser {
  id: string;
  role: string;
  // Pass `session.user` whole: a GROUP room is asked whether its project is in
  // this tenant (#2627), and a user without an org reads as the default org's.
  orgId?: string | null;
}

// ---------------------------------------------------------------------------
// Server-side messaging authorization (#768).
//
// Who a user may message is decided HERE, on the server — never by the UI alone.
// Two independent sources of permission:
//   1. project membership — both users are members of the same project;
//   2. mentorship        — a MentorshipRelation links them (mentor ↔ mentee).
// Mentorship stays an ADDITIONAL source, so the pre-existing mentorship
// messaging path (getThreadIfAllowed in src/lib/messaging.ts) is unaffected.
// ---------------------------------------------------------------------------

// Every userId that is a member of a project. ProjectMember is the canonical
// membership table (#617/#619) and covers OWNER, MENTOR and MENTEE members
// alike, so this is the full roster of people who "are in" the project.
export async function projectMemberIds(projectId: string): Promise<string[]> {
  if (!projectId) return [];
  const rows = await prisma.projectMember.findMany({
    where: { projectId },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

export async function isActiveProjectMember(userId: string, projectId: string): Promise<boolean> {
  if (!userId || !projectId) return false;
  return (await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { id: true },
  })) !== null;
}

// A project's GROUP room opens for an active member of that project — in the
// caller's own tenant (#2627). ProjectMember carries no org, so a membership
// that crosses tenants (a row written before #2622 closed the members route)
// would otherwise open another tenant's room: its roster, its history, posting.
// Refused like any room the caller may not open.
export async function groupRoomOpensFor(user: SessionUser, projectId: string): Promise<boolean> {
  if (!(await projectInCallerTenant({ user }, projectId))) return false;
  return isActiveProjectMember(user.id, projectId);
}

// Do these two users share at least one project? Resolved in a single query via
// a relation filter (a member row for A on a project that also has a member row
// for B).
export async function sharesProject(userAId: string, userBId: string): Promise<boolean> {
  if (!userAId || !userBId || userAId === userBId) return false;
  const hit = await prisma.projectMember.findFirst({
    where: { userId: userAId, project: { members: { some: { userId: userBId } } } },
    select: { id: true },
  });
  return hit !== null;
}

// Is there a mentorship between these two users, in either direction? Any
// relation counts (including COMPLETED ones) — the mentorship thread stays
// readable after the mentorship ends, and this must not be stricter than the
// existing getThreadIfAllowed behaviour.
export async function hasMentorship(userAId: string, userBId: string): Promise<boolean> {
  if (!userAId || !userBId || userAId === userBId) return false;
  const hit = await prisma.mentorshipRelation.findFirst({
    where: {
      OR: [
        { mentorId: userAId, menteeId: userBId },
        { mentorId: userBId, menteeId: userAId },
      ],
    },
    select: { id: true },
  });
  return hit !== null;
}

// May user A and user B exchange messages?
//   true  — they are members of the same project, OR a mentorship links them,
//           OR an approved company outreach links them (#1840),
//           OR either of them is an ADMIN of the OTHER one's tenant (an admin
//           reaches anyone in their own org — never across orgs, a super
//           admin's included; src/lib/messageAdminRule.ts),
//           OR they are sales colleagues: active sales staff of the SAME org in
//           a vertical with the sales surface (src/lib/salesTeamMessagingRule.ts).
//           Never a lead or a customer login, never across orgs, and never in
//           an INTERNSHIP org, whose vertical has no sales surface.
//   false — no shared project and no mentorship (unrelated users), or either id
//           does not resolve to a user.
// Self-messaging is not a thing, so a === b is false.
export async function canMessage(userAId: string, userBId: string): Promise<boolean> {
  if (!userAId || !userBId || userAId === userBId) return false;

  const users = await prisma.user.findMany({
    where: { id: { in: [userAId, userBId] } },
    select: { id: true, role: true, orgId: true, isActive: true },
  });
  // Both ids must resolve to real users.
  const a = users.find((u) => u.id === userAId);
  const b = users.find((u) => u.id === userBId);
  if (!a || !b) return false;
  // The admin door, inside the admin's own tenant only. Answered here and not
  // fallen through: a pair with an admin in it is decided by this door alone.
  if (a.role === 'ADMIN' || b.role === 'ADMIN') return adminDoorOpens(a, b, await defaultOrgId());

  // Sales colleagues (two MENTORs here: an ADMIN returned above). The vertical
  // is read only for a same-org pair, so other pairs cost nothing extra.
  if (a.orgId && a.orgId === b.orgId && a.role === 'MENTOR' && b.role === 'MENTOR') {
    if (salesColleaguesMayMessage(a, b, await shellCapabilities(a.orgId))) return true;
  }

  if (await sharesProject(userAId, userBId)) return true;
  if (await hasMentorship(userAId, userBId)) return true;
  return hasApprovedOutreach(userAId, userBId);
}

// A company user and a candidate may talk while a mentor- or admin-APPROVED
// outreach (#1840) links them — and only the company user who asked. A
// candidate's revoke (REVOKED) closes it again: every post re-asks this, so
// the company cannot write into the thread afterwards.
export async function hasApprovedOutreach(userAId: string, userBId: string): Promise<boolean> {
  const hit = await prisma.candidateOutreach.findFirst({
    where: {
      status: 'APPROVED',
      OR: [
        { requestedById: userAId, menteeId: userBId },
        { requestedById: userBId, menteeId: userAId },
      ],
    },
    select: { id: true },
  });
  return hit !== null;
}

// A conversation is accessible to its participants, or to any admin.
// Returns the conversation (with participant ids) when allowed, else null.
export async function getConversationIfAllowed(user: SessionUser, conversationId: string, opts: { write?: boolean } = {}) {
  if (!conversationId) return null;
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: {
        select: {
          userId: true,
          lastReadAt: true,
          // See messaging.ts — the chat header shows who reads what (#1164).
          user: { select: { id: true, fullName: true, preferredLanguage: true } },
        },
      },
    },
  });
  if (!conversation) return null;
  const isParticipant = conversation.participants.some((p) => p.userId === user.id);
  if (conversation.type === 'GROUP' && conversation.teamKey) {
    // The sales team room: membership is the live rule, never the stored
    // participant list — a new rep opens it at once, a deactivated one never.
    if (!(await salesTeamRoomOpensFor(user.id, conversation.teamKey))) return null;
    if (!isParticipant) {
      // First visit since they joined the team: give them the participant row
      // their read marker and mute state live on. Idempotent.
      await prisma.conversationParticipant.createMany({
        data: [{ conversationId: conversation.id, userId: user.id }],
        skipDuplicates: true,
      });
      return getConversationAfterJoin(conversation.id);
    }
    return conversation;
  }
  if (conversation.type === 'GROUP') {
    if (!conversation.projectId || !isParticipant) return null;
    return (await groupRoomOpensFor(user, conversation.projectId)) ? conversation : null;
  }
  if (isParticipant) return conversation;
  if (user.role !== 'ADMIN') return null;
  // An admin outside a DIRECT conversation (#3602): `Conversation` carries no
  // orgId, so the tenant comes from the people in it — every participant must
  // be in the caller's tenant. "Any admin" used to mean any org's admin.
  const people = await prisma.user.findMany({
    where: { id: { in: conversation.participants.map((p) => p.userId) } },
    select: { orgId: true },
  });
  if (people.length === 0) return null;
  for (const person of people) {
    if (!(await inCallerTenant(person.orgId, user.orgId))) return null;
  }
  // …an OBSERVER only to read it…
  if (opts.write && (await onlyReads(user))) return null;
  // …and a PROGRAM_ADMIN only the thread of a pair in its programmes (#1577).
  if (await outsideProgram(user, { pair: conversation.participants.map((p) => p.userId) })) return null;
  return conversation;
}

/**
 * Which of these users have muted this conversation right now (#1609,
 * src/lib/conversationState.ts). A muted thread interrupts nobody: the message
 * paths skip the push, the e-mail mirror and the bell for these ids, and the
 * unread digest skips their lines. No conversation (a legacy relation-only
 * thread) means nobody can have muted it.
 */
export async function mutedParticipants(conversationId: string | null | undefined, userIds: string[], now = new Date()): Promise<Set<string>> {
  if (!conversationId || userIds.length === 0) return new Set();
  const rows = await prisma.conversationParticipant.findMany({
    where: { conversationId, userId: { in: userIds }, mutedUntil: { gt: now } },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}

// The participants to notify when someone posts to a conversation (everyone but
// the sender). The conversation-layer counterpart of otherParticipant().
export async function otherConversationParticipants(
  conversation: { type?: string; projectId?: string | null; teamKey?: string | null; participants: { userId: string }[] },
  senderId: string,
): Promise<string[]> {
  const participantIds = [...new Set(conversation.participants.map((p) => p.userId))].filter((id) => id !== senderId);
  // The sales team room: whoever is on the team NOW, whether or not they have
  // opened the room yet — and nobody who has left it.
  const teamOrgId = orgOfSalesTeamKey(conversation.teamKey);
  if (teamOrgId) return (await salesTeamStaffIds(teamOrgId)).filter((id) => id !== senderId);
  if (conversation.type !== 'GROUP' || !conversation.projectId || participantIds.length === 0) return participantIds;
  const activeMembers = await prisma.projectMember.findMany({
    where: { projectId: conversation.projectId, userId: { in: participantIds } },
    select: { userId: true },
  });
  return activeMembers.map((member) => member.userId);
}

// The unique identity of a DIRECT conversation between two users: their ids
// sorted, so the pair maps to one key regardless of who starts the chat.
export function directKeyFor(userAId: string, userBId: string): string {
  return [userAId, userBId].sort().join('|');
}

const CONVERSATION_INCLUDE = {
  participants: {
    select: { userId: true, lastReadAt: true, user: { select: { id: true, fullName: true } } },
  },
} as const;

// Create-or-get the 1:1 conversation between two users (#769).
// Returns null when the pair isn't allowed to message each other — the caller
// turns that into a 403. Authorization is checked HERE so no route can skip it.
//
// Concurrency: the pair's identity lives in the unique `directKey` column, so
// two simultaneous requests can't produce two conversations for the same pair —
// the loser of the race gets a unique-constraint violation and reads the winner's
// row instead. Matching on `directKey` (rather than scanning participants) also
// means a GROUP conversation, or a conversation that happens to include both
// users plus a third, can never be returned by mistake.
export async function findOrCreateDirectConversation(userAId: string, userBId: string) {
  if (!(await canMessage(userAId, userBId))) return null;

  const key = directKeyFor(userAId, userBId);
  const existing = await prisma.conversation.findUnique({
    where: { directKey: key },
    include: CONVERSATION_INCLUDE,
  });
  if (existing) return existing;

  try {
    return await prisma.conversation.create({
      data: {
        type: 'DIRECT',
        directKey: key,
        participants: { create: [{ userId: userAId }, { userId: userBId }] },
      },
      include: CONVERSATION_INCLUDE,
    });
  } catch (e) {
    // Lost the race — the other request created it microseconds earlier.
    if (isUniqueViolation(e)) {
      return prisma.conversation.findUnique({ where: { directKey: key }, include: CONVERSATION_INCLUDE });
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// One 1:1 thread per pair (#1156).
//
// A 1:1 chat grew two parallel homes: the original mentorship thread
// (Message.relationId, /messages/<relationId>) and the conversation layer
// (Message.conversationId, /messages/c/<id>). A mentor who wrote from the mentee
// page and again from a user card ended up with the same person twice in the
// inbox, each row holding half the history.
//
// The DIRECT conversation is now the single home for a 1:1 thread. A mentorship's
// messages are adopted into it on first touch, and new messages keep their
// relationId as an annotation, so everything that reads a thread through the
// mentorship — reply-by-email tokens, the unread digest, the onboarding
// checklist — keeps working off it.
// ---------------------------------------------------------------------------

// The pair's mentorship, if any; the most recently started one when a pair has
// several (nothing stops an admin from assigning the same mentee twice). Used to
// stamp a new conversation message so it stays visible to the mentorship-scoped
// features, and to tell a 1:1 thread which side of it is the mentor.
export async function latestMentorshipFor(
  userAId: string,
  userBId: string,
): Promise<{ id: string; mentorId: string } | null> {
  if (!userAId || !userBId || userAId === userBId) return null;
  return prisma.mentorshipRelation.findFirst({
    where: {
      OR: [
        { mentorId: userAId, menteeId: userBId },
        { mentorId: userBId, menteeId: userAId },
      ],
    },
    orderBy: { startDate: 'desc' },
    select: { id: true, mentorId: true },
  });
}

// The other side of a 1:1 conversation, from the viewer's seat.
export function directCounterpartId(
  conversation: { type: string; participants: { userId: string }[] },
  userId: string,
): string | null {
  if (conversation.type !== 'DIRECT') return null;
  return conversation.participants.map((p) => p.userId).find((id) => id !== userId) ?? null;
}

// The conversation that holds a mentorship's 1:1 thread, creating it on first
// use and pulling the relation's own messages in with it.
//
// No canMessage() check: a mentorship IS permission to message (see
// hasMentorship above), so re-deriving it here would only cost queries on a page
// that resolves one of these per mentee. The adoption is idempotent — messages
// already carrying a conversationId are left alone, so this is safe to call on
// every page load. It asks before it writes: an UPDATE that matches nothing still
// locks every message of the relation while it looks, against the person typing.
export async function conversationForRelation(relation: { id: string; mentorId: string; menteeId: string }) {
  const key = directKeyFor(relation.mentorId, relation.menteeId);
  let conversation = await prisma.conversation.findUnique({ where: { directKey: key }, include: CONVERSATION_INCLUDE });
  if (!conversation) {
    try {
      conversation = await prisma.conversation.create({
        data: {
          type: 'DIRECT',
          directKey: key,
          participants: { create: [{ userId: relation.mentorId }, { userId: relation.menteeId }] },
        },
        include: CONVERSATION_INCLUDE,
      });
    } catch (e) {
      // Lost the race with another request (or a second relation for the same
      // pair, resolved in parallel) — read the winner's row.
      if (!isUniqueViolation(e)) throw e;
      conversation = await prisma.conversation.findUnique({ where: { directKey: key }, include: CONVERSATION_INCLUDE });
    }
  }
  if (!conversation) return null;
  const unadopted = { relationId: relation.id, conversationId: null };
  if (await prisma.message.findFirst({ where: unadopted, select: { id: true } })) {
    await prisma.message.updateMany({ where: unadopted, data: { conversationId: conversation.id } });
  }
  return conversation;
}

// The same for every mentorship of an inbox: two reads tell which pairs still need
// something, and only those go through conversationForRelation(). After the first
// visit that is none, where it used to be one UPDATE per mentee on every render (#4457).
export async function adoptRelationConversations(relations: { id: string; mentorId: string; menteeId: string }[]) {
  if (relations.length === 0) return;
  const keyOf = (r: { mentorId: string; menteeId: string }) => directKeyFor(r.mentorId, r.menteeId);
  const [conversations, unadopted] = await Promise.all([
    prisma.conversation.findMany({ where: { directKey: { in: relations.map(keyOf) } }, select: { directKey: true } }),
    prisma.message.groupBy({ by: ['relationId'], where: { relationId: { in: relations.map((r) => r.id) }, conversationId: null } }),
  ]);
  const existing = new Set(conversations.map((c) => c.directKey));
  const waiting = new Set(unadopted.map((m) => m.relationId));
  await Promise.all(relations.filter((r) => !existing.has(keyOf(r)) || waiting.has(r.id)).map(conversationForRelation));
}

// Creates the project's single GROUP conversation on first use and reconciles
// all current ProjectMember rows into its participant list. The compound unique
// key keeps concurrent callers idempotent at database level.
//
// The inbox calls this for every project on every render, so the common case —
// room exists, every member already in it — must not write at all. It used to
// upsert unconditionally, and two renders of /messages racing each other (a
// double tap on "back", a live refresh landing mid-navigation) deadlocked in
// InnoDB on the participant `createMany` and threw P2034 into the error
// boundary. A write that is still needed is retried on that deadlock.
export async function createOrGetProjectConversation(projectId: string) {
  if (!projectId) return null;
  const memberIds = await projectMemberIds(projectId);
  const existing = await prisma.conversation.findUnique({
    where: { type_projectId: { type: 'GROUP', projectId } },
    include: CONVERSATION_INCLUDE,
  });
  if (existing) {
    const present = new Set(existing.participants.map((p) => p.userId));
    if (memberIds.every((id) => present.has(id))) return existing;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await upsertProjectConversation(projectId, memberIds);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
}

async function upsertProjectConversation(projectId: string, memberIds: string[]) {
  try {
    return await prisma.conversation.upsert({
      where: { type_projectId: { type: 'GROUP', projectId } },
      update: memberIds.length
        ? { participants: { createMany: { data: memberIds.map((userId) => ({ userId })), skipDuplicates: true } } }
        : {},
      create: {
        type: 'GROUP',
        projectId,
        ...(memberIds.length ? { participants: { create: memberIds.map((userId) => ({ userId })) } } : {}),
      },
      include: CONVERSATION_INCLUDE,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return prisma.conversation.findUnique({
        where: { type_projectId: { type: 'GROUP', projectId } },
        include: CONVERSATION_INCLUDE,
      });
    }
    throw error;
  }
}

export async function removeProjectConversationParticipant(projectId: string, userId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { type_projectId: { type: 'GROUP', projectId } },
    select: { id: true },
  });
  if (!conversation) return;
  await prisma.conversationParticipant.deleteMany({
    where: { conversationId: conversation.id, userId },
  });
}

// May this user still POST into this conversation? (#770)
//
// Reading is participant-based and permanent — conversation history stays
// visible to the people who were in it. Writing is re-checked against the
// live permission, so someone removed from the shared project can no longer
// send new messages into a DM that project membership originally unlocked.
// GROUP conversations are governed by their own membership, so participation
// is the rule there.
export async function canPostToConversation(
  user: SessionUser,
  conversation: { id: string; type: string; projectId?: string | null; teamKey?: string | null; participants: { userId: string }[] },
): Promise<boolean> {
  // The sales team room follows the live team rule, for reading and writing.
  if (conversation.type === 'GROUP' && conversation.teamKey) return salesTeamRoomOpensFor(user.id, conversation.teamKey);
  // An admin viewing someone else's conversation isn't a participant and has
  // nothing to post; participants are what matter here.
  if (!conversation.participants.some((p) => p.userId === user.id)) return false;
  if (conversation.type === 'GROUP') {
    return Boolean(conversation.projectId && (await groupRoomOpensFor(user, conversation.projectId)));
  }
  if (conversation.type !== 'DIRECT') return false;
  const others = await otherConversationParticipants(conversation, user.id);
  const other = others[0];
  if (!other) return false;
  return canMessage(user.id, other);
}

// May this user act on this message? A message belongs to a mentorship thread
// (legacy `relationId`), a conversation (`conversationId`), or — in principle —
// both. Authorization follows whichever link it has, so the message/reaction/
// attachment sub-routes work identically on both paths. A message with neither
// link is unreachable (fail closed).
export async function canAccessMessage(
  user: SessionUser,
  message: { relationId: string | null; conversationId: string | null },
  opts: { write?: boolean } = {},
): Promise<boolean> {
  if (message.relationId && (await getThreadIfAllowed(user, message.relationId, opts))) return true;
  if (message.conversationId && (await getConversationIfAllowed(user, message.conversationId, opts))) return true;
  return false;
}

// ---------------------------------------------------------------------------
// The sales team room: one GROUP conversation per organisation, keyed by the
// unique `Conversation.teamKey` (src/lib/salesTeamMessagingRule.ts). It reuses
// the group thread end to end (messages, reactions, read markers, mute, the
// bell and push); only who is in it differs — the org's active sales staff,
// read live on every request rather than from the stored participant rows.
// ---------------------------------------------------------------------------

/** The org's active sales staff; empty for a vertical without the sales surface. */
export async function salesTeamStaffIds(orgId: string): Promise<string[]> {
  if (!orgId) return [];
  const capabilities = await shellCapabilities(orgId);
  if (!hasSalesSurface('MENTOR', capabilities)) return [];
  const rows = await prisma.user.findMany({
    where: { orgId, isActive: true, role: { in: ['ADMIN', 'MENTOR'] } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** May this user open (read and write) the team room behind `teamKey` right now? */
export async function salesTeamRoomOpensFor(userId: string, teamKey: string | null | undefined): Promise<boolean> {
  const orgId = orgOfSalesTeamKey(teamKey);
  if (!userId || !orgId) return false;
  const me = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, orgId: true, isActive: true },
  });
  return isSalesStaffOf(me, orgId, await shellCapabilities(orgId));
}

async function getConversationAfterJoin(conversationId: string) {
  return prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: {
        select: {
          userId: true,
          lastReadAt: true,
          user: { select: { id: true, fullName: true, preferredLanguage: true } },
        },
      },
    },
  });
}

/**
 * The caller's team room, created on first use. Null when the caller is not
 * sales staff of their org right now. The current team is reconciled into the
 * participant rows (added, never removed: access is the live rule above), and
 * the common case — room there, everyone in it — writes nothing.
 */
export async function salesTeamRoomFor(user: { id: string; orgId?: string | null }) {
  const orgId = user.orgId ?? null;
  if (!orgId) return null;
  const teamKey = salesTeamKey(orgId);
  if (!(await salesTeamRoomOpensFor(user.id, teamKey))) return null;
  const staff = await salesTeamStaffIds(orgId);
  const existing = await prisma.conversation.findUnique({ where: { teamKey }, include: CONVERSATION_INCLUDE });
  if (existing) {
    const present = new Set(existing.participants.map((p) => p.userId));
    if (staff.every((id) => present.has(id))) return existing;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await upsertTeamRoom(teamKey, staff);
    } catch (error) {
      // Two renders racing on the participant insert can deadlock (see the
      // project room above); the write is retried.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
}

async function upsertTeamRoom(teamKey: string, staff: string[]) {
  try {
    return await prisma.conversation.upsert({
      where: { teamKey },
      update: staff.length
        ? { participants: { createMany: { data: staff.map((userId) => ({ userId })), skipDuplicates: true } } }
        : {},
      create: {
        type: 'GROUP',
        teamKey,
        ...(staff.length ? { participants: { create: staff.map((userId) => ({ userId })) } } : {}),
      },
      include: CONVERSATION_INCLUDE,
    });
  } catch (error) {
    // Lost the race to create it: the unique teamKey kept it to one room.
    if (isUniqueViolation(error)) {
      return prisma.conversation.findUnique({ where: { teamKey }, include: CONVERSATION_INCLUDE });
    }
    throw error;
  }
}
