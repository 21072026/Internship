import { NextResponse } from 'next/server';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { scanMessageForSafeguarding } from '@/lib/safeguardingScan';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { enforceRateLimit } from '@/lib/rateLimit';
import { z } from 'zod';
import { getThreadIfAllowed, otherParticipant, threadRecipients } from '@/lib/messaging';
import {
  getConversationIfAllowed,
  otherConversationParticipants,
  canPostToConversation,
  conversationForRelation,
  directCounterpartId,
  directKeyFor,
  latestMentorshipFor,
  mutedParticipants,
  salesTeamStaffIds,
} from '@/lib/conversations';
import { orgOfSalesTeamKey } from '@/lib/salesTeamMessagingRule';
import { markThreadRead } from '@/lib/threadRead';
import { publishRealtime } from '@/lib/realtimeBus';
import { notifyEvent } from '@/lib/notifications/router';
import { loadProjectTeam } from '@/lib/projectTeam';
import { notify } from '@/lib/notify';
import { conversationReplyAddress, replyAddress } from '@/lib/replyToken';
import { reactionLinksHtml, markReadUrl } from '@/lib/emailActionToken';
import { sendEmail, appUrlFor } from '@/services/emailService';
import { getOrgBranding } from '@/lib/orgBranding';
import { verticalFor } from '@/lib/verticalContext';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { logger } from '@/lib/logger';
import { emailAllowed, notificationCategoryAllowed } from '@/lib/notificationPrefs';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { ALLOWED_DOC_MIME, MAX_DOC_BYTES } from '@/lib/documentAccess';
import { contentMatchesType, CONTENT_MISMATCH_ERROR } from '@/lib/fileType';
import { withTenantScope } from '@/lib/orgContext';
import { withRequestScope } from '@/lib/requestContext';
import { accountState, type AccountState } from '@/lib/accountState';
import { decodePageCursor, olderThan, parsePageLimit, toPage } from '@/lib/messagePage';

const ATTACHMENT_SELECT = { id: true, filename: true, contentType: true, size: true, altText: true } as const;

// GET ?relationId= — messages in a thread (participants/admin only).
//
// Paged (#1609): `?limit=` (default 50, max 100) newest messages, oldest first
// in the response, plus `{ hasMore, nextCursor }`; `?before=<nextCursor>` asks
// for the page older than that. A page request is only a read of history — it
// returns the messages and nothing else, and does not mark the thread read
// (opening the thread, the cursor-less request, already did).
//
// The request-correlation context (#1601) wraps the tenant scope, so the two are
// established together at the top of the handler and every log line below
// carries the `x-request-id` the caller got back on the response.
export async function GET(request: Request) {
  return withRequestScope(request, () => handleGet(request));
}

async function handleGet(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const relationId = params.get('relationId') || '';
    const conversationId = params.get('conversationId') || '';
    if (!relationId && !conversationId) {
      return NextResponse.json({ error: 'relationId or conversationId required' }, { status: 400 });
    }
    const limit = parsePageLimit(params.get('limit'));
    const rawBefore = params.get('before');
    const before = decodePageCursor(rawBefore);
    if (rawBefore && !before) return NextResponse.json({ error: 'invalid cursor' }, { status: 400 });

    // Authorize through whichever layer the caller addressed: a mentorship
    // thread (legacy relationId) or a conversation (#769). Both fail closed.
    const rel = relationId ? await getThreadIfAllowed(session.user, relationId) : null;
    const conversation = conversationId ? await getConversationIfAllowed(session.user, conversationId) : null;
    if (!rel && !conversation) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    // Exactly one link is queried — never an OR across both, which would leak
    // messages from the sibling layer into this thread's view.
    const scope = rel ? { relationId: rel.id } : { conversationId: conversation!.id };

    // Bounded (#1609): newest first in keyset order, one row past the page to
    // know whether there is more, then flipped back to reading order.
    const newestFirst = await prisma.message.findMany({
      // Exclude messages this viewer deleted "for me".
      where: { ...scope, hiddenFor: { none: { userId: session.user.id } }, ...(before ? olderThan(before) : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { attachments: { select: ATTACHMENT_SELECT }, reactions: { select: { emoji: true, userId: true } } },
    });
    const { messages: rows, hasMore, nextCursor } = toPage(newestFirst, limit);

    // Summarize reactions per message: emoji → { count, mine }.
    const summarizeReactions = (reactions: { emoji: string; userId: string }[]) => {
      const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
      for (const r of reactions) {
        const cur = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
        cur.count += 1;
        if (r.userId === session.user.id) cur.mine = true;
        map.set(r.emoji, cur);
      }
      return Array.from(map.values());
    };

    // Mask "deleted for everyone" messages server-side so the original body/
    // attachments never leak; the client renders a placeholder instead.
    const messages = rows.map((m) =>
      m.deletedForEveryoneAt
        ? {
            id: m.id,
            senderId: m.senderId,
            body: '',
            channel: m.channel,
            readAt: m.readAt,
            createdAt: m.createdAt,
            editedAt: null,
            deleted: true,
            attachments: [],
            reactions: [],
          }
        : {
            id: m.id,
            senderId: m.senderId,
            body: m.body,
            channel: m.channel,
            readAt: m.readAt,
            createdAt: m.createdAt,
            editedAt: m.editedAt,
            deleted: false,
            attachments: m.attachments,
            reactions: summarizeReactions(m.reactions),
          },
    );

    // An older page is history only: no roster, no read marker, no counterpart.
    if (before) return NextResponse.json({ messages, hasMore, nextCursor });

    // A group chat is a room, so it has to say who is in it (#51): the roster is
    // the project's team, annotated onto the participant list so the chat header
    // can show "6 people · who they are" instead of an anonymous thread.
    let group: { type: string; projectId: string | null; projectName: string | null; teamRoom: boolean } | null = null;
    let participants: {
      id: string;
      fullName: string;
      role: string | null;
      functionalRole: string | null;
      preferredLanguage: string | null;
    }[] = [];
    if (conversation) {
      const team =
        conversation.type === 'GROUP' && conversation.projectId
          ? await loadProjectTeam(conversation.projectId)
          : [];
      const project =
        conversation.type === 'GROUP' && conversation.projectId
          ? await prisma.project.findUnique({ where: { id: conversation.projectId }, select: { name: true } })
          : null;
      group = {
        type: conversation.type,
        projectId: conversation.projectId,
        projectName: project?.name ?? null,
        // The sales team room (src/lib/salesTeamMessagingRule.ts): named by the
        // client, and its roster is the team as it is now.
        teamRoom: Boolean(conversation.teamKey),
      };
      const teamOrgId = orgOfSalesTeamKey(conversation.teamKey);
      const liveTeam = teamOrgId ? new Set(await salesTeamStaffIds(teamOrgId)) : null;
      participants = conversation.participants.filter((p) => !liveTeam || liveTeam.has(p.userId)).map((p) => {
        const member = team.find((m) => m.id === p.user.id);
        return {
          id: p.user.id,
          fullName: p.user.fullName,
          role: member?.role ?? null,
          functionalRole: member?.functionalRole ?? null,
          preferredLanguage: p.user.preferredLanguage,
        };
      });
    }

    // Which side of a 1:1 chat is the mentor, when a mentorship stands behind it.
    // The empty-thread openers differ for the two (a mentor welcomes, everyone
    // else says hello), and since the mentorship thread hands over to the
    // conversation (#1156) that has to be answerable here too.
    const counterpartId = conversation ? directCounterpartId(conversation, session.user.id) : null;
    const counterpartMentorship = counterpartId ? await latestMentorshipFor(session.user.id, counterpartId) : null;
    const mentorId = counterpartMentorship?.mentorId ?? null;

    // Opening a thread is what marks it read, and that is one helper for every
    // entry point (#1204) — the two message counters, the conversation cursor,
    // AND the bell rows this thread produced (#1464). Both ids are handed over
    // whenever both can be resolved: a 1:1 thread has been addressed by relation
    // and by conversation over its life, so a notification sitting in the bell
    // may carry either link and only clearing one of them is what left the blue
    // unread icon standing after the message had been read.
    const siblingConversationId = rel
      ? (await prisma.conversation.findUnique({
          where: { directKey: directKeyFor(rel.mentorId, rel.menteeId) },
          select: { id: true },
        }))?.id ?? null
      : null;
    await markThreadRead(session.user.id, {
      relationId: rel?.id ?? counterpartMentorship?.id ?? null,
      conversationId: conversation?.id ?? siblingConversationId,
    });

    // Can the person on the other side of a 1:1 thread actually read this?
    // An account that cannot sign in never sees an in-app message, and a
    // stand-in address means the email mirror is discarded too — so the
    // composer says so before you type instead of after days of silence
    // (#1194). Group chats have no single counterpart, hence 1:1 only.
    const otherId = rel ? otherParticipant(rel, session.user.id) : counterpartId;
    let counterpartState: AccountState | null = null;
    if (otherId) {
      const other = await prisma.user.findUnique({
        where: { id: otherId },
        select: { isActive: true, emailVerified: true, pendingApproval: true, email: true, password: true },
      });
      if (other) counterpartState = accountState(other);
    }

    return NextResponse.json({
      counterpartState,
      ...(rel
        ? { relationId: rel.id, mentor: rel.mentor, mentee: rel.mentee }
        : {
            conversationId: conversation!.id,
            ...group,
            participants,
            mentorId,
            // The mentorship behind a 1:1 conversation, so the mentor's composer
            // can ask for a grounded draft for it (#2048). The draft route does
            // its own authorization; this only names the relation.
            mentorshipId: counterpartMentorship?.id ?? null,
            // Lets the client render the thread read-only instead of failing on
            // send. The POST route enforces the same rule regardless (#770).
            canPost: await canPostToConversation(session.user, conversation!),
          }),
      messages,
      hasMore,
      nextCursor,
    });
  });
}

// Either relationId (mentorship thread) or conversationId (#769) identifies the
// target; `body` may be empty only on the multipart path, where files can stand
// in for text.
const schema = z
  .object({
    relationId: z.string().min(1).optional(),
    conversationId: z.string().min(1).optional(),
    body: z.string().min(1).max(5000),
  })
  .refine((d) => Boolean(d.relationId) || Boolean(d.conversationId), {
    error: 'relationId or conversationId required',
  });

// POST — post a message to a thread (participants/admin). Notifies the other
// party. Accepts either JSON (text-only, the original shape) or multipart
// form-data (text + an optional file attachment).
export async function POST(request: Request) {
  return withRequestScope(request, () => handlePost(request));
}

async function handlePost(request: Request) {
  // 60 per minute allows a normal back-and-forth conversation while stopping automated bursts.
  const limited = enforceRateLimit(request, 'messages', { limit: 60, windowMs: 60 * 1000 });
  if (limited) return limited;

  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
    const contentType = request.headers.get('content-type') || '';
    let relationId = '';
    let conversationId = '';
    let body: string;
    let files: File[] = [];
    // One `altText` field per `file` field, in the same order (#2864); '' when
    // the sender gave none or the file is not an image.
    let altTexts: (string | null)[] = [];

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      relationId = String(form.get('relationId') || '');
      conversationId = String(form.get('conversationId') || '');
      body = String(form.get('body') || '');
      // Accept multiple files (pasted images + picked files). Cap the count.
      const rawAlts = form.getAll('altText').map((v) => (typeof v === 'string' ? v : ''));
      const paired = form
        .getAll('file')
        .map((f, i) => ({ f, alt: rawAlts[i] ?? '' }))
        .filter((p): p is { f: File; alt: string } => p.f instanceof File && p.f.size > 0)
        .slice(0, 10);
      files = paired.map((p) => p.f);
      altTexts = paired.map((p) => (p.f.type.startsWith('image/') && p.alt.trim() ? p.alt.trim() : null));
      if (altTexts.some((a) => a !== null && a.length > TEXT_LIMITS.imageAltText)) {
        return NextResponse.json({ error: 'Validation failed', code: 'too_long' }, { status: 400 });
      }
      if ((!relationId && !conversationId) || (!body.trim() && files.length === 0) || body.length > 5000) {
        return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
      }
      for (const file of files) {
        if (!ALLOWED_DOC_MIME.has(file.type)) {
          return NextResponse.json({ error: 'File type not allowed', code: 'file_type' }, { status: 400 });
        }
        if (file.size > MAX_DOC_BYTES) {
          return NextResponse.json({ error: 'File too large (max 10 MB)', code: 'file_too_large', maxMb: 10 }, { status: 400 });
        }
      }
    } else {
      const parsed = schema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
      relationId = parsed.data.relationId ?? '';
      conversationId = parsed.data.conversationId ?? '';
      body = parsed.data.body;
    }

    // Same two-layer authorization as GET; both paths fail closed.
    const rel = relationId ? await getThreadIfAllowed(session.user, relationId) : null;
    const conversation = conversationId ? await getConversationIfAllowed(session.user, conversationId) : null;
    if (!rel && !conversation) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    // Reading a conversation is permanent for its participants, but posting is
    // re-checked against the live permission: someone removed from the shared
    // project can still read the DM's history and no longer add to it (#770).
    if (conversation && !(await canPostToConversation(session.user, conversation))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Read each file once into a Buffer, reused for both DB storage and the
    // recipient's email attachments.
    const fileBufs = await Promise.all(
      files.map(async (f, i) => ({ filename: f.name, contentType: f.type, size: f.size, data: Buffer.from(await f.arrayBuffer()), altText: altTexts[i] ?? null })),
    );
    // The MIME check above trusts a client-written header; now that the bytes
    // are in hand, check they agree (#888).
    if (fileBufs.some((f) => !contentMatchesType(f.data, f.contentType))) {
      return NextResponse.json({ error: CONTENT_MISMATCH_ERROR }, { status: 400 });
    }

    // Both links are set whenever both exist (#1156): the conversation is where
    // the thread lives, and the relationId keeps the message inside the
    // mentorship-scoped features (reply-by-email, the unread digest, the
    // onboarding checklist). Addressed by relation, that means resolving the
    // pair's conversation; addressed by conversation, looking up the mentorship
    // behind a 1:1 chat. A project DM between two people with no mentorship, and
    // a group chat, keep a conversationId alone.
    const relConversationId = rel ? (await conversationForRelation(rel))?.id ?? null : null;
    const directOtherId = conversation ? directCounterpartId(conversation, session.user.id) : null;
    const stampRelationId = directOtherId ? (await latestMentorshipFor(session.user.id, directOtherId))?.id ?? null : null;

    const message = await prisma.message.create({
      data: {
        ...(rel
          ? { relationId: rel.id, ...(relConversationId ? { conversationId: relConversationId } : {}) }
          : { conversationId: conversation!.id, ...(stampRelationId ? { relationId: stampRelationId } : {}) }),
        senderId: session.user.id,
        body,
        channel: 'IN_APP',
        ...(fileBufs.length
          ? { attachments: { create: fileBufs.map((fb) => ({ filename: fb.filename, contentType: fb.contentType, size: fb.size, data: fb.data, altText: fb.altText })) } }
          : {}),
      },
      include: { attachments: { select: ATTACHMENT_SELECT } },
    });

    // Safeguarding (#2056): flag a shared contact detail or a watch keyword for
    // the admin queue. After the write and never able to fail or hold it — the
    // message is delivered whatever this finds.
    await scanMessageForSafeguarding({ messageId: message.id, body, senderId: session.user.id });

    // Notify everyone but the sender — the single other party on a mentorship
    // thread, or every other participant of a conversation. An admin posting
    // into someone else's thread isn't a recipient of their own message.
    const recipients = (
      rel ? await threadRecipients(rel, session.user.id) : await otherConversationParticipants(conversation!, session.user.id)
    ).filter((id) => id && id !== session.user.id);
    // Always the thread the recipient will actually read it in.
    const threadConversationId = relConversationId ?? conversation?.id ?? null;
    const link = threadConversationId ? `/messages/c/${threadConversationId}` : `/messages/${rel!.id}`;
    // Email replies are routed by a relation-scoped token, so reply-by-email is
    // offered wherever a mentorship stands behind the thread — including the
    // conversation the mentorship thread now redirects to.
    const replyRelationId = rel?.id ?? stampRelationId;

    // Push the thread to whoever has it open — the recipients, and the sender's
    // own other tabs (#1464). Ids only: the client refetches through the GET
    // above, so there is exactly one authorized way to read a message. Published
    // before the e-mail fan-out below, which is the slow part of this handler.
    publishRealtime([...recipients, session.user.id], {
      type: 'message',
      conversationId: threadConversationId,
      relationId: rel?.id ?? stampRelationId,
      senderId: session.user.id,
    });

    // Store the raw sender name (or the Generic variant when there is none) —
    // the sentence is rendered in the recipient's locale at display time.
    const senderName = session.user.name;

    // Same event, third channel (#1464): the bell reaches an open tab, the
    // e-mail below reaches an inbox, and this reaches a phone with the app
    // closed. Started here and awaited *after* the loop, all at once: a push is
    // an HTTPS round trip to someone else's service, so doing them one per
    // recipient inside the loop would add that latency N times to a group
    // chat's POST. Still awaited before responding, so a slow push service
    // cannot log after the response is gone; never able to fail the send,
    // because notifyEvent() never throws. Through the router (#1715): the push
    // is a ledger row (a muted category or the matrix is a recorded SKIPPED,
    // a phone-less recipient is `no_device`), keyed on the message id so a
    // retried POST never buzzes twice.
    // Whoever muted this thread (#1609) is not interrupted by it at all: no
    // push, no e-mail mirror, no bell. The realtime publish above still went to
    // them — it only refreshes a tab that already has the thread open.
    const muted = await mutedParticipants(threadConversationId, recipients);
    // The sales team room is a room, not a mailing list: the bell and the push
    // reach the team, the e-mail mirror does not.
    const mirrorByEmail = !conversation?.teamKey;
    // The same thread link the bell row carries (`link` above), built by the router.
    const threadIds = threadConversationId ? { conversationId: threadConversationId } : { relationId: rel!.id };
    const pushOpts = { channels: ['push'] as const, preview: body, dedupeKey: `message:${message.id}` };
    const pushes = recipients
      .filter((recipient) => !muted.has(recipient))
      .map((recipient) =>
        senderName
          ? notifyEvent(recipient, 'message.new', { from: senderName, ...threadIds }, pushOpts)
          : notifyEvent(recipient, 'message.newGeneric', { ...threadIds }, pushOpts),
      );


    for (const recipient of recipients) {
      if (muted.has(recipient)) continue;
      // Read the recipient's preferences BEFORE either channel (#1426). The
      // "Messages" switch on /account is documented — in all three locales — as
      // applying to e-mail and in-app alike, but the in-app insert below used to
      // run ungated while the e-mail branch four lines down obeyed it. Someone
      // who turned the category off still got the bell filling up.
      const rcpt = await prisma.user.findUnique({
        where: { id: recipient },
        select: { email: true, emailNotifications: true, notificationPrefs: true, orgId: true },
      });
      // Fail OPEN on a missing row: `!rcpt || allowed`, never `rcpt && allowed`.
      // A notification that vanishes because a lookup came back empty is worse
      // than one that arrives despite an opt-out, and the default is ON anyway.
      if (!rcpt || notificationCategoryAllowed(rcpt, 'messages')) {
        await notify(recipient, senderName ? 'message.new' : 'message.newGeneric', senderName ? { from: senderName } : {}, link);
      }

      // Mirror the message to the recipient's inbox (unless they opted out). The
      // Reply-To routes email replies back into this thread via /api/inbound-email.
      // Both conjuncts: #1426's legacy 'messages' key gates the bell above AND
      // this mail, while the group check is the e-mail-only switch. The bell
      // deliberately does NOT consult the group — turning off `direct_messages`
      // e-mail is not a request to go silent inside the app.
      if (mirrorByEmail && rcpt?.email && emailAllowed(rcpt, 'messages') && emailGroupAllowedForCategory(rcpt, 'message')) {
        // The mail belongs to the RECIPIENT's world (docs/worlds.md): its sender
        // name and every one-click link. Per recipient, because a group thread
        // can span organizations.
        const [origin, brand] = await Promise.all([
          appUrlFor(rcpt.orgId).catch(() => undefined),
          getOrgBranding(rcpt.orgId).catch(() => null),
        ]);
        // Unreachable in practice (User.fullName is required); the org read
        // runs only then, and INTERNSHIP keeps the fallback it always had.
        const sender =
          session.user.name ??
          (rcpt.orgId && (await verticalFor(rcpt.orgId).catch(() => DEFAULT_VERTICAL)) !== DEFAULT_VERTICAL
            ? 'Someone'
            : 'Your mentor');
        const safe = body.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string));
        const attachCount = fileBufs.length;
        // One-click actions straight from the inbox (#1204). Someone who reads
        // on a phone and never opens the app could previously only reply — so
        // the thread stayed unread and the digest kept resurfacing it. The
        // emoji row is the same five the composer offers, bound to this exact
        // message; "mark as read" needs a mentorship to scope the thread, which
        // is the same condition reply-by-email already has.
        const actions = replyRelationId
          ? `${reactionLinksHtml(message.id, recipient, origin)}<p style="font-size:13px;color:#6b7280;">${
              `<a href="${markReadUrl(replyRelationId, recipient, origin)}" style="color:#6b7280;">Mark this conversation as read</a>`
            }</p>`
          : '';
        // Only invite a reply by e-mail when a reply address exists (#2217). A
        // thread with no mentorship behind it (a project group chat, a project
        // DM) is answered through a conversation-scoped token (#1713).
        const replyTo = replyRelationId
          ? replyAddress(replyRelationId, recipient)
          : threadConversationId
            ? conversationReplyAddress(threadConversationId, recipient)
            : undefined;
        sendEmail({
          to: rcpt.email,
          category: 'message',
          // `recipient` is the OTHER party's id (otherParticipant / the
          // participants minus the sender), which is exactly whose preferences
          // and unsubscribe token this mail must carry — passing the sender's id
          // here would mint a token that lets one user switch off another's mail.
          // No `locale`: the body below is hard-coded English, and a translated
          // footer under an English message reads as a bug rather than a courtesy.
          userId: recipient,
          orgId: rcpt.orgId ?? null,
          fromName: brand?.name,
          subject: `New message from ${sender}`,
          html: `<p>${sender} sent you a message:</p>${safe.trim() ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444">${safe.replace(/\n/g, '<br>')}</blockquote>` : ''}${attachCount ? `<p>📎 ${attachCount} attachment(s) included.</p>` : ''}<p>${replyTo ? 'Reply to this email or open the conversation in the app.' : 'Open the conversation in the app to reply.'}</p>${actions}`,
          ...(replyTo ? { replyTo } : {}),
          // Mirror the attachments (incl. pasted images) into the email too.
          attachments: fileBufs.map((fb) => ({ filename: fb.filename, content: fb.data, contentType: fb.contentType })),
        }).catch((e) => logger.error('Failed to mirror message email', { error: String(e) }));
      }
    }

    await Promise.all(pushes);

    return NextResponse.json({ message }, { status: 201 });
  });
}
