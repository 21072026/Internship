import { NextResponse, after } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { tenantAdminWhere } from '@/lib/tenantAdmins';
import { prisma } from '@/lib/prisma';
import { markSupportNotificationsRead } from '@/lib/messageNotifications';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notify';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { orgSupportEmail } from '@/lib/orgSupportEmail';
import { sendSupportPush } from '@/lib/messagePush';
import { notifyEvent } from '@/lib/notifications/router';
import { adminTicketHref, supportPushRecipients } from '@/lib/supportPushRule';
import {
  buildSupportAttachments,
  readSupportMessageRequest,
} from '@/lib/supportMessageRequest';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { enforceRateLimit } from '@/lib/rateLimit';
import { affiliatePartnerGate } from '@/lib/affiliateContract';
import { describeRecords, ownRecord } from '@/lib/affiliateRecordRef';
import { demoFileRefusal } from '@/lib/demoUploads';

// User side of the support channel (#593): every role has a pinned "Support"
// conversation. The first message opens a SupportTicket; further messages join
// the user's open (OPEN/IN_PROGRESS) ticket; a closed ticket means the next
// message opens a fresh one. Separate from the mentorship message API.
//
// A partner's message may carry `recordRef` (#3353): the commission or customer
// it asks about. Only a row of the sender's own partner is accepted (anything
// else is 404 `record_not_found`); it changes nothing, it only points.

const postSchema = z.object({ body: z.string().max(5000).optional().default(''), recordRef: z.string().max(120).optional() });
const ATTACHMENT_SELECT = { id: true, filename: true, contentType: true, size: true, altText: true } as const;

// GET — the caller's tickets (newest first) with their messages. Admin replies
// are marked read on view, mirroring the mentorship thread behaviour.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return await withTenantScope(session, async () => {
    const tickets = await prisma.supportTicket.findMany({
      where: { requesterId: session.user.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        status: true,
        subject: true,
        createdAt: true,
        closedAt: true,
        messages: {
          // The newest 100, put back in reading order below.
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            body: true,
            createdAt: true,
            senderId: true,
            recordRef: true,
            sender: { select: { fullName: true, role: true } },
            attachments: { select: ATTACHMENT_SELECT },
          },
        },
      },
    });

    await prisma.supportMessage.updateMany({
      where: { ticket: { requesterId: session.user.id }, senderId: { not: session.user.id }, readAt: null },
      data: { readAt: new Date() },
    });
    // Opening the support thread retires its bell rows too (#1464) — same rule
    // as every other thread: reading the message IS reading the notification.
    await markSupportNotificationsRead(session.user.id);

    const records = session.user.orgId
      ? await describeRecords(session.user.orgId, tickets.flatMap((t) => t.messages.map((m) => m.recordRef)))
      : new Map();
    return NextResponse.json({
      tickets: tickets.map((t) => ({
        ...t,
        messages: t.messages.reverse().map(({ recordRef, ...m }) => ({ ...m, record: (recordRef && records.get(recordRef)) || null })),
      })),
      me: session.user.id,
      // The organization's own address, for whoever prefers to write a mail.
      email: await orgSupportEmail(await settingsOrgOf(session)),
    });
  });
}

// POST — send a message to support.
export async function POST(request: Request) {
    // Support submissions may store attachments, so 5 per 15 minutes limits storage abuse.
  const limited = enforceRateLimit(request, 'support', { limit: 5, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;
  const session = await getServerSession(authOptions);

  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 },
    );
  }

  return await withTenantScope(session, async () => {
    // multipart (text + files) or the original JSON text-only shape.
    const read = await readSupportMessageRequest(request);

    if (!read.ok) {
      return NextResponse.json({ error: read.error }, { status: read.status });
    }

    const { payload, files } = read;
    const refusedOnDemo = demoFileRefusal(files.length);
    if (refusedOnDemo) return refusedOnDemo;
    const parsed = postSchema.safeParse(payload);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request' },
        { status: 400 },
      );
    }

    const body = parsed.data.body.trim();

    if (!body && files.length === 0) {
      return NextResponse.json(
        { error: 'Invalid request' },
        { status: 400 },
      );
    }

    // A question about one of the partner's own rows (#3353).
    let recordRef: string | null = null;
    if (parsed.data.recordRef) {
      const gate = await affiliatePartnerGate(session);
      if (!gate.ok) return NextResponse.json({ code: 'record_not_found' }, { status: 404 });
      const own = await ownRecord({ orgId: gate.partner.orgId, partnerId: gate.partner.id }, parsed.data.recordRef);
      if (!own) return NextResponse.json({ code: 'record_not_found' }, { status: 404 });
      recordRef = own.ref;
    }

    const built = await buildSupportAttachments(files, read.altTexts);

    if (!built.ok) {
      return NextResponse.json({ error: built.error }, { status: built.status });
    }

    const attachments = built.attachments;

    const result = await prisma.$transaction(async (tx) => {
      let ticket = await tx.supportTicket.findFirst({
        where: {
          requesterId: session.user.id,
          status: {
            in: ['OPEN', 'IN_PROGRESS'],
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        select: {
          id: true,
        },
      });

      const isNew = !ticket;

      if (!ticket) {
        ticket = await tx.supportTicket.create({
          data: {
            requesterId: session.user.id,
            subject: (body || files[0]?.name || 'Attachment').slice(0, 80),
          },
          select: {
            id: true,
          },
        });
      }

      const message = await tx.supportMessage.create({
        data: {
          ticketId: ticket.id,
          senderId: session.user.id,
          body,
          recordRef,
          attachments: attachments.length
            ? {
                create: attachments,
              }
            : undefined,
        },
        select: {
          id: true,
        },
      });

      await tx.supportTicket.update({
        where: {
          id: ticket.id,
        },
        data: {
          updatedAt: new Date(),
        },
      });

      return {
        ticketId: ticket.id,
        messageId: message.id,
        isNew,
      };
    });

    // Only the admins of the ticket's org — the requester's own (cross-world
    // isolation). Every org's admins used to be told about every ticket. The
    // org is read from the requester's row (a JWT minted before a backfill can
    // still say null), and a NULL org is the default one's, by tenantFilter's
    // rule.
    const requester = await prisma.user.findUnique({ where: { id: session.user.id }, select: { orgId: true } });
    const ticketOrgId = requester?.orgId ?? resolveOrgId(session) ?? (await defaultOrgId());
    // An org-level notice: no PROGRAM_ADMIN (#3485).
    const admins = await prisma.user.findMany({
      where: await tenantAdminWhere(ticketOrgId),
      select: {
        id: true,
      },
    });

    const from = session.user.name;
    const eventKey = result.isNew
      ? (from ? 'support.new' : 'support.newGeneric')
      : (from ? 'support.newMessage' : 'support.newMessageGeneric');

    // The bell for every admin, and a push for every admin but the writer
    // (#3154): the same admins, the same event, the same link. All at once and
    // awaited before responding, like the message route; sendSupportPush
    // swallows everything, so a push service that is down cannot fail the send.
    await Promise.all([
      ...admins.map((admin) =>
        notify(
          admin.id,
          eventKey,
          from ? { from } : {},
          adminTicketHref(result.ticketId),
        ),
      ),
      ...supportPushRecipients(admins.map((admin) => admin.id), session.user.id).map((adminId) =>
        sendSupportPush(adminId, {
          type: eventKey,
          params: from ? { from } : {},
          preview: body,
          ticketId: result.ticketId,
          messageId: result.messageId,
        }),
      ),
    ]);

    // Opening a ticket is mailed too, so a question does not wait for the next
    // admin who signs in. Its later messages are not: bell and push only.
    if (result.isNew) {
      const others = supportPushRecipients(admins.map((admin) => admin.id), session.user.id);
      after(() =>
        (from
          ? notifyEvent(others, 'support.new', { from, ticketId: result.ticketId }, { channels: ['email'], orgId: ticketOrgId, dedupeKey: `support-mail:${result.messageId}` })
          : notifyEvent(others, 'support.newGeneric', { ticketId: result.ticketId }, { channels: ['email'], orgId: ticketOrgId, dedupeKey: `support-mail:${result.messageId}` }))
          .catch((error) => logger.error('Support ticket mail failed', { error })));
    }

    return NextResponse.json(result, { status: 201 });
  });
}
