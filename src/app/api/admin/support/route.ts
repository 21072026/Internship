import { NextResponse, after } from 'next/server';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { supportAltText } from '@/lib/supportMessageRequest';
import { requirePermission } from '@/lib/authz';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notify';
import { notifyEvent } from '@/lib/notifications/router';
import { sendSupportPush } from '@/lib/messagePush';
import { supportPushRecipients } from '@/lib/supportPushRule';
import { notificationLink } from '@/lib/notificationLink';
import { tenantWhere } from '@/lib/tenantFilter';
import type { Prisma } from '@prisma/client';
import { searchWhere } from '@/lib/searchText';
import { describeRecords } from '@/lib/affiliateRecordRef';
import {
  SUPPORT_ATTACHMENT_MAX_COUNT,
  validateSupportFile,
} from '@/lib/supportAttachments';
import { capRows, readListLimit } from '@/lib/listLimit';
import { demoFileRefusal } from '@/lib/demoUploads';

const ATTACHMENT_SELECT = { id: true, filename: true, contentType: true, size: true, altText: true } as const;

const TICKET_SELECT = {
  id: true,
  status: true,
  subject: true,
  createdAt: true,
  updatedAt: true,
  closedAt: true,
  requester: { select: { id: true, fullName: true, email: true, role: true } },
  assignedAdmin: { select: { id: true, fullName: true } },
  messages: {
    // The newest 100, put back in reading order below.
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true, body: true, createdAt: true, senderId: true, readAt: true, recordRef: true,
      sender: { select: { fullName: true, role: true } },
      attachments: { select: ATTACHMENT_SELECT },
    },
  },
} satisfies Prisma.SupportTicketSelect;

// Admin side of the support channel (#594): the queue at /admin/support.
// Admins see every ticket OF THEIR OWN TENANT, reply into the thread, move
// tickets through OPEN → IN_PROGRESS → CLOSED (and back), and take assignment.
//
// A ticket has no orgId of its own; it belongs to its requester's org, so every
// handler narrows by `requester: { is: tenant }` (cross-world isolation — the
// middleware is dormant while MT_ENFORCE_ISOLATION is off). Another tenant's
// ticket id answers 404, the same as an id that does not exist.

const replySchema = z.object({
  ticketId: z.string().min(1),
  body: z.string().max(5000).optional().default(''),
});

const updateSchema = z.object({
  ticketId: z.string().min(1),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'CLOSED']).optional(),
  assignToMe: z.boolean().optional(),
  /** Who the queue showed as responsible (null = nobody): taking a ticket over is a choice, not an accident (#4914). */
  expectedAssigneeId: z.string().nullable().optional(),
});

// GET — the full queue, optionally filtered: ?status=OPEN|IN_PROGRESS|CLOSED,
// ?owner=me|none (the reader's own tickets, or the ones nobody took) and
// ?search= over the requester, the subject and what was written. ?ticket=<id>
// names the one a notice leads to: it is in the answer however old it is.
export async function GET(request: Request) {
  const gate = await requirePermission('support.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  const params = new URL(request.url).searchParams;
  const statusParam = params.get('status');
  const status = ['OPEN', 'IN_PROGRESS', 'CLOSED'].includes(statusParam ?? '')
    ? (statusParam as 'OPEN' | 'IN_PROGRESS' | 'CLOSED')
    : undefined;
  const owner = params.get('owner');
  const search = (params.get('search') ?? '').trim().slice(0, 200);

  const limit = readListLimit(request, 100);
  const requester = { is: await tenantWhere(session) };
  const found = await prisma.supportTicket.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(owner === 'me' ? { assignedAdminId: session.user.id } : owner === 'none' ? { assignedAdminId: null } : {}),
      requester,
      ...searchWhere<Prisma.SupportTicketWhereInput>(search, (text) => [
        { requester: { is: { fullName: text } } },
        { requester: { is: { email: text } } },
        { subject: text },
        { messages: { some: { body: text } } },
      ]),
    },
    orderBy: { updatedAt: 'desc' },
    take: limit + 1,
    select: TICKET_SELECT,
  });

  const { rows: tickets, hasMore } = capRows(found, limit);
  const ticketId = params.get('ticket');
  if (ticketId && !status && !owner && !search && !tickets.some((t) => t.id === ticketId)) {
    const asked = await prisma.supportTicket.findFirst({ where: { id: ticketId, requester }, select: TICKET_SELECT });
    if (asked) tickets.unshift(asked);
  }
  // A partner's question names the affiliate row it is about (#3353): described
  // inside the admin's own org only.
  const records = session.user.orgId
    ? await describeRecords(session.user.orgId, tickets.flatMap((t) => t.messages.map((m) => m.recordRef)))
    : new Map();
  return NextResponse.json({
    tickets: tickets.map((t) => ({
      ...t,
      messages: t.messages.reverse().map(({ recordRef, ...m }) => ({ ...m, record: (recordRef && records.get(recordRef)) || null })),
    })),
    hasMore,
    me: session.user.id,
  });
}

// POST — reply into a ticket. Replying moves an OPEN ticket to IN_PROGRESS,
// takes assignment if the ticket has none, marks the requester's messages
// read, and notifies the requester.
export async function POST(request: Request) {
  const gate = await requirePermission('support.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  let payload: unknown;
  let files: File[] = [];
  // One `altText` per `files` entry, same order (#3407).
  let altTexts: string[] = [];

  if (request.headers.get('content-type')?.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: 'Invalid multipart request' }, { status: 400 });
    payload = { ticketId: form.get('ticketId'), body: form.get('body') ?? '' };
    files = form.getAll('files').filter((value): value is File => typeof value !== 'string');
    altTexts = form.getAll('altText').map((value) => (typeof value === 'string' ? value : ''));
    const refusedOnDemo = demoFileRefusal(files.length);
    if (refusedOnDemo) return refusedOnDemo;
  } else {
    payload = await request.json().catch(() => null);
  }

  const parsed = replySchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const body = parsed.data.body.trim();
  if (!body && files.length === 0) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  if (files.length > SUPPORT_ATTACHMENT_MAX_COUNT) {
    return NextResponse.json(
      { error: `Too many attachments (max ${SUPPORT_ATTACHMENT_MAX_COUNT})` },
      { status: 400 },
    );
  }

  const fileKeys = new Set<string>();
  for (const file of files) {
    const key = [file.name, file.size, file.type, file.lastModified].join('\0');
    if (fileKeys.has(key)) {
      return NextResponse.json({ error: `Duplicate attachment: ${file.name}` }, { status: 400 });
    }
    fileKeys.add(key);

    const validationError = await validateSupportFile(file);
    if (validationError) {
      const errors = {
        unsupported: `Unsupported file type: ${file.name}`,
        tooLarge: `File too large: ${file.name}`,
        unreadable: `File is empty, corrupted, or unreadable: ${file.name}`,
      };
      return NextResponse.json({ error: errors[validationError] }, { status: 400 });
    }
  }

  const alts = files.map((file, i) => supportAltText(file, altTexts[i]));
  if (alts.some((a) => a !== null && a.length > TEXT_LIMITS.imageAltText)) {
    return NextResponse.json({ error: 'Image description too long' }, { status: 400 });
  }

  const attachments = await Promise.all(
    files.map(async (file, i) => ({
      filename: file.name,
      contentType: file.type,
      size: file.size,
      data: Buffer.from(await file.arrayBuffer()),
      altText: alts[i],
    })),
  );

  const ticket = await prisma.supportTicket.findFirst({
    where: { id: parsed.data.ticketId, requester: { is: await tenantWhere(session) } },
    select: { id: true, status: true, requesterId: true, assignedAdminId: true, requester: { select: { role: true } } },
  });
  if (!ticket) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const message = await prisma.supportMessage.create({
    data: {
      ticketId: ticket.id,
      senderId: session.user.id,
      body,
      attachments: attachments.length ? { create: attachments } : undefined,
    },
    select: { id: true },
  });
  await prisma.supportTicket.update({
    where: { id: ticket.id },
    data: {
      updatedAt: new Date(),
      ...(ticket.status === 'OPEN' ? { status: 'IN_PROGRESS' } : {}),
      ...(ticket.assignedAdminId ? {} : { assignedAdminId: session.user.id }),
    },
  });
  await prisma.supportMessage.updateMany({
    where: { ticketId: ticket.id, senderId: ticket.requesterId, readAt: null },
    data: { readAt: new Date() },
  });

  // The bell and, unless the admin is answering their own ticket, a push to the
  // requester's phone (#3154). A closure below writes the bell row only:
  // supportPushRule.ts says why.
  const link = notificationLink(ticket.requester.role, 'support', {});
  await Promise.all([
    notify(ticket.requesterId, 'support.replied', {}, link),
    ...supportPushRecipients([ticket.requesterId], session.user.id).map((requesterId) =>
      sendSupportPush(requesterId, { type: 'support.replied', params: {}, preview: body, ticketId: ticket.id, messageId: message.id }),
    ),
  ]);

  // And by mail: whoever asked has usually left the page. The mail says that
  // there is an answer and links to it; the words stay in the app.
  if (ticket.requesterId !== session.user.id) {
    after(() =>
      notifyEvent(ticket.requesterId, 'support.replied', {}, { channels: ['email'], dedupeKey: `support-mail:${message.id}` })
        .catch((error) => logger.error('Support answer mail failed', { error })));
  }

  return NextResponse.json({ messageId: message.id }, { status: 201 });
}

// PUT — status transitions and assignment.
export async function PUT(request: Request) {
  const gate = await requirePermission('support.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.status && !parsed.data.assignToMe)) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const ticket = await prisma.supportTicket.findFirst({
    where: { id: parsed.data.ticketId, requester: { is: await tenantWhere(session) } },
    select: { id: true, status: true, requesterId: true, assignedAdminId: true, requester: { select: { role: true } } },
  });
  if (!ticket) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { status, assignToMe, expectedAssigneeId } = parsed.data;
  if (assignToMe && expectedAssigneeId !== undefined && ticket.assignedAdminId !== session.user.id) {
    const { count } = await prisma.supportTicket.updateMany({
      where: { id: ticket.id, assignedAdminId: expectedAssigneeId },
      data: { assignedAdminId: session.user.id },
    });
    if (count === 0) {
      return NextResponse.json({ error: 'Handled in the meantime', code: 'handled_meanwhile' }, { status: 409 });
    }
  }
  const updated = await prisma.supportTicket.update({
    where: { id: ticket.id },
    data: {
      ...(status ? { status, closedAt: status === 'CLOSED' ? new Date() : null } : {}),
      ...(assignToMe ? { assignedAdminId: session.user.id } : {}),
    },
    select: { id: true, status: true, closedAt: true, assignedAdminId: true },
  });

  if (status === 'CLOSED' && ticket.status !== 'CLOSED') {
    await notify(ticket.requesterId, 'support.closed', {}, notificationLink(ticket.requester.role, 'support', {}));
  }

  return NextResponse.json({ ticket: updated });
}
