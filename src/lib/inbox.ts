import { prisma } from '@/lib/prisma';
import { conversationForRelation, createOrGetProjectConversation, salesTeamRoomFor, salesTeamStaffIds } from '@/lib/conversations';
import { isArchived, isMuted, sortInbox } from '@/lib/conversationState';

// The message inbox, read once for every surface that lists it: the /messages
// page and GET /api/conversations (the native app, #2775). Two copies of this
// query would drift — which threads count, which ones get created on first
// visit, what "unread" means — so both call this.

export interface InboxThread {
  conversationId: string;
  type: 'DIRECT' | 'GROUP';
  /** The other person (1:1), the project's name (group room), or the team room's label. */
  name: string;
  /** Who a 1:1 row is about; null for a group room. */
  otherId: string | null;
  last: { body: string; createdAt: Date; senderId: string } | null;
  unread: number;
  /** The viewer's own inbox state (#1609, src/lib/conversationState.ts). */
  pinned: boolean;
  muted: boolean;
  mutedUntil: Date | null;
  /** Effective: an archived thread someone wrote into since is back in the list. */
  archived: boolean;
}

export interface Inbox {
  threads: InboxThread[];
  /** Project co-members the viewer may start a DM with (server-derived, #771). */
  candidates: { id: string; fullName: string; projectName: string }[];
  supportUnread: number;
  /**
   * The viewer is sales staff with the org's team room (#4003): the "new chat"
   * list holds their colleagues, not project co-members, and says so.
   */
  salesTeam: boolean;
}

/**
 * @param groupName renders a project room's name (the caller's dictionary,
 *   `t.messages.projectGroup`), so this stays free of i18n.
 * @param team the viewer's org and the team room's label
 *   (`t.messages.salesTeamRoom`): on the sales surface the org's one team room
 *   is listed and the "new chat" picker offers the sales colleagues
 *   (src/lib/salesTeamMessagingRule.ts). Anywhere else both are no-ops.
 */
export async function loadInbox(
  me: string,
  groupName: (projectName: string) => string,
  team: { orgId?: string | null; roomName: string } = { roomName: '' },
): Promise<Inbox> {
  const supportUnread = await prisma.supportMessage.count({
    where: { ticket: { requesterId: me }, senderId: { not: me }, readAt: null },
  });

  const myProjectIds = (
    await prisma.projectMember.findMany({ where: { userId: me }, select: { projectId: true } })
  ).map((m) => m.projectId);

  // Every mentorship the viewer is in, resolved to the pair's one conversation
  // and taking the relation's own messages with it (#1156). This list used to
  // render mentorship threads *alongside* conversations, so anyone reachable
  // both ways — as a mentee and as a project co-member — appeared twice, with
  // half of the history behind each row. Runs before the query below so the
  // adopted messages count towards the preview and the unread badge.
  const myRelations = await prisma.mentorshipRelation.findMany({
    where: { OR: [{ mentorId: me }, { menteeId: me }] },
    select: { id: true, mentorId: true, menteeId: true },
  });
  await Promise.all(myRelations.map(conversationForRelation));

  // Lazy-create chats for projects that predate #771, then list GROUP and DIRECT
  // conversations together so the project chat is reachable from the inbox.
  const projectGroupIds = (await Promise.all(myProjectIds.map(createOrGetProjectConversation)))
    .flatMap((conversation) => conversation ? [conversation.id] : []);
  // The sales team room, created on first visit; null for anyone who is not
  // sales staff of their org right now (the rule is read live).
  const teamRoom = await salesTeamRoomFor({ id: me, orgId: team.orgId });
  const groupIds = teamRoom ? [...projectGroupIds, teamRoom.id] : projectGroupIds;
  const conversations = await prisma.conversation.findMany({
    where: {
      OR: [
        { type: 'DIRECT', participants: { some: { userId: me } } },
        ...(groupIds.length ? [{ type: 'GROUP' as const, id: { in: groupIds } }] : []),
      ],
    },
    select: {
      id: true,
      type: true,
      teamKey: true,
      project: { select: { name: true } },
      participants: {
        select: { userId: true, archivedAt: true, mutedUntil: true, pinnedAt: true, user: { select: { fullName: true } } },
      },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { body: true, createdAt: true, senderId: true },
      },
      _count: { select: { messages: { where: { readAt: null, senderId: { not: me } } } } },
    },
  });

  // Project co-members the viewer may start a DM with. Membership is the
  // permission (see canMessage in src/lib/conversations.ts), so this list is
  // derived on the server — the client never decides who is messageable.
  const coMemberRows = myProjectIds.length
    ? await prisma.projectMember.findMany({
        where: { projectId: { in: myProjectIds }, userId: { not: me } },
        select: { userId: true, user: { select: { fullName: true } }, project: { select: { name: true } } },
      })
    : [];

  // One row per conversation — which, for a 1:1 chat, means one row per person.
  // Pinned first, then by latest message (#1609); which of them a filter chip
  // shows is the page's business (filterInbox), so the native app gets all of
  // them with their flags.
  const now = new Date();
  const threads: InboxThread[] = sortInbox(
    conversations.map((c) => {
      const other = c.type === 'GROUP' ? null : c.participants.find((p) => p.userId !== me) ?? null;
      const mine = c.participants.find((p) => p.userId === me) ?? { archivedAt: null, mutedUntil: null, pinnedAt: null };
      const last = c.messages[0] ?? null;
      const muted = isMuted(mine.mutedUntil, now);
      return {
        conversationId: c.id,
        type: c.type as InboxThread['type'],
        name: c.teamKey ? team.roomName : c.type === 'GROUP' ? groupName(c.project?.name ?? '—') : other?.user.fullName ?? '—',
        otherId: other?.userId ?? null,
        last,
        unread: c._count.messages,
        pinned: mine.pinnedAt != null,
        muted,
        mutedUntil: muted ? mine.mutedUntil : null,
        archived: isArchived(mine, last, me, now),
      };
    }),
  );

  // Offer only people we don't already have a DM with — those threads are in
  // the list above. DIRECT only: every co-member is also a participant of the
  // shared project's GROUP chat, so counting group participants here would
  // empty the picker for everyone who is in a project. Deduped, since two
  // shared projects would otherwise surface the same person twice.
  const existingDmPartnerIds = new Set(
    conversations
      .filter((c) => c.type === 'DIRECT')
      .flatMap((c) => c.participants.map((p) => p.userId))
      .filter((id) => id !== me),
  );
  const candidates = [
    ...new Map(
      coMemberRows
        .filter((row) => !existingDmPartnerIds.has(row.userId))
        .map((row) => [row.userId, { id: row.userId, fullName: row.user.fullName, projectName: row.project.name }]),
    ).values(),
  ].sort((a, b) => a.fullName.localeCompare(b.fullName));

  // On the sales surface the colleagues are who a rep writes to (there are no
  // projects). The same live team the room is built from; canMessage() decides
  // again when the chat is opened.
  if (teamRoom && team.orgId) {
    const offered = new Set(candidates.map((c) => c.id));
    const colleagueIds = (await salesTeamStaffIds(team.orgId)).filter(
      (id) => id !== me && !existingDmPartnerIds.has(id) && !offered.has(id),
    );
    const colleagues = colleagueIds.length
      ? await prisma.user.findMany({ where: { id: { in: colleagueIds } }, select: { id: true, fullName: true } })
      : [];
    candidates.push(...colleagues.map((u) => ({ id: u.id, fullName: u.fullName, projectName: team.roomName })));
    candidates.sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  return { threads, candidates, supportUnread, salesTeam: !!teamRoom };
}
