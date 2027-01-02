import { NextResponse } from 'next/server';
import { imageAltField, imageRefusal, validateAnnouncementImage } from '@/lib/announcementImage';
import { demoFileRefusal } from '@/lib/demoUploads';
import { safeJson } from '@/lib/multipartJson';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { z } from 'zod';
import { scheduleRefusal } from '@/lib/scheduleTime';
import type { EmailStatus, Prisma } from '@prisma/client';
import { pageNumber } from '@/lib/listUrlState';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import {
  canonicalNewsletterContent,
  newsletterImageUrl,
  normalizeNewsletterContent,
  writtenNewsletterLocales,
} from '@/lib/newsletter';
import { requirePermission } from '@/lib/authz';

/**
 * One issue: read it, edit it while it can still change, cancel it, delete it
 * (#1469).
 *
 * ── THE RULE THIS FILE ENFORCES ────────────────────────────────────────────
 * A SENT issue is immutable and undeletable.
 *
 * That is a deliberate difference from announcements, which *can* be edited
 * after the fact (#1162) — because an announcement's edit corrects a
 * notification still sitting in everyone's bell, i.e. it fixes what people are
 * about to read. A newsletter has already left the building. Editing the row
 * would not change a single delivered inbox; it would only make the archive
 * disagree with what was actually sent, and this module exists to keep that
 * record. So: edit the draft, cancel the schedule, and once it is out, it is
 * history.
 */

/** One page of an issue's delivery record. */
const SENDS_PAGE = 50;
const NOT_REACHED: EmailStatus[] = ['FAILED', 'SKIPPED'];

const patchSchema = z.object({
  audience: z.enum(['MENTEE', 'MENTOR', 'BOTH']).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
  // Null clears the schedule and returns the issue to DRAFT.
  scheduledAt: z.iso.datetime().nullable().optional(),
  // 'schedule' arms it, 'draft' disarms it, 'cancel' pulls it for good.
  action: z.enum(['schedule', 'draft', 'cancel']).optional(),
  removeImage: z.boolean().optional(),
  // The hero image's description (#3388). Absent = unchanged; '' = decorative.
  imageAlt: z.string().max(TEXT_LIMITS.imageAltText).optional(),
});

/** JSON, or multipart when the composer sends another image with it. */
async function readBody(request: Request): Promise<{ fields: unknown; image: File | null }> {
  if (!(request.headers.get('content-type') || '').includes('multipart/form-data')) {
    return { fields: await request.json().catch(() => null), image: null };
  }
  const form = await request.formData().catch(() => new FormData());
  const image = form.get('image');
  return {
    fields: {
      ...(form.get('audience') ? { audience: form.get('audience') } : {}),
      ...(form.get('content') ? { content: safeJson(form.get('content')) } : {}),
      ...(form.get('scheduledAt') ? { scheduledAt: form.get('scheduledAt') } : {}),
      ...(form.get('action') ? { action: form.get('action') } : {}),
      ...(form.get('removeImage') === 'true' ? { removeImage: true } : {}),
      ...(form.has('imageAlt') ? { imageAlt: String(form.get('imageAlt')) } : {}),
    },
    image: image instanceof File && image.size > 0 ? image : null,
  };
}

// GET — the issue plus its delivery record. This is the "who was it sent to"
// view, so the per-recipient rows come with it, a page at a time; `?reached=0`
// narrows them to those it did not reach.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const { id } = await params;
  // The caller's own tenant's issue only (#2542, #2590): another product's issue
  // reads exactly like an id that does not exist. See the list route.
  const issue = await prisma.newsletter.findFirst({
    where: withinTenant({ id }, await tenantWhere(session)),
    select: {
      id: true, templateKey: true, audience: true, status: true, subject: true, content: true,
      scheduledAt: true, sentAt: true, createdById: true, recipientCount: true, sentCount: true,
      failedCount: true, skippedCount: true, createdAt: true,
      image: { select: { id: true, altText: true } },
    },
  });
  if (!issue) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { searchParams } = new URL(request.url);
  const page = pageNumber(searchParams.get('page'));
  const where = { newsletterId: id, ...(searchParams.get('reached') === '0' ? { status: { in: NOT_REACHED } } : {}) };
  const [total, notReached, sends] = await Promise.all([
    prisma.newsletterSend.count({ where }),
    prisma.newsletterSend.count({ where: { newsletterId: id, status: { in: NOT_REACHED } } }),
    prisma.newsletterSend.findMany({
      where,
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * SENDS_PAGE,
      take: SENDS_PAGE,
      select: { id: true, email: true, locale: true, status: true, error: true, sentAt: true, user: { select: { id: true, fullName: true, role: true } } },
    }),
  ]);

  const variants = normalizeNewsletterContent(issue.content);
  const { image, content: _content, ...rest } = issue;
  return NextResponse.json({
    newsletter: {
      ...rest,
      content: variants,
      languages: writtenNewsletterLocales(variants),
      createdBySystem: issue.createdById === 'system',
      imageUrl: image ? newsletterImageUrl(issue.id) : null,
      imageAlt: image?.altText ?? null,
    },
    sends,
    total,
    notReached,
    pageSize: SENDS_PAGE,
  });
}

// PATCH — edit a draft, (re)schedule it, disarm it, or cancel it.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const { id } = await params;
  const { fields, image } = await readBody(request);
  const refusedOnDemo = demoFileRefusal(image ? 1 : 0);
  if (refusedOnDemo) return refusedOnDemo;
  const parsed = patchSchema.safeParse(fields);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });

  const existing = await prisma.newsletter.findFirst({
    where: withinTenant({ id }, await tenantWhere(session)),
    select: { id: true, status: true, content: true },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // 409 rather than 403: the request is allowed, the issue's state is what
  // refuses it. SENDING is excluded too — editing an issue mid-flight would
  // send two different newsletters under one subject line.
  if (existing.status !== 'DRAFT' && existing.status !== 'SCHEDULED') {
    return NextResponse.json({ error: `A ${existing.status.toLowerCase()} newsletter can no longer be changed`, code: 'newsletter_sent', status: existing.status }, { status: 409 });
  }

  // Before anything is written, as on POST: a refused image leaves the issue as it was.
  let imageData: Buffer | null = null;
  if (image) {
    const invalid = await validateAnnouncementImage(image);
    if (invalid) return NextResponse.json({ error: 'This image cannot be used', ...imageRefusal(invalid) }, { status: 400 });
    imageData = Buffer.from(await image.arrayBuffer());
  }

  const data: Prisma.NewsletterUpdateManyMutationInput = {};

  if (parsed.data.content) {
    const content = normalizeNewsletterContent(parsed.data.content);
    const canonical = canonicalNewsletterContent(content);
    if (!canonical) {
      return NextResponse.json(
        { error: 'Validation failed', code: 'newsletter_empty', details: { formErrors: ['At least one language needs a subject, an intro and one tip'] } },
        { status: 400 }
      );
    }
    data.content = content as unknown as Prisma.InputJsonValue;
    // The canonical subject is derived, never sent by the client: it has to
    // stay the default locale's actual subject line.
    data.subject = canonical.subject;
  }

  if (parsed.data.audience) data.audience = parsed.data.audience;
  if (parsed.data.scheduledAt !== undefined) data.scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null;

  if (parsed.data.action === 'schedule') {
    const at = data.scheduledAt ?? null;
    if (!at) return NextResponse.json({ error: 'Validation failed', code: 'schedule_time_required', details: { formErrors: ['scheduledAt is required to schedule'] } }, { status: 400 });
    const refused = scheduleRefusal(at as Date);
    if (refused) return NextResponse.json({ error: 'Validation failed', code: refused, details: { formErrors: ['scheduledAt'] } }, { status: 400 });
    data.status = 'SCHEDULED';
  } else if (parsed.data.action === 'draft') {
    data.status = 'DRAFT';
    // A draft with a time still on it would look armed while being ignored.
    data.scheduledAt = null;
  } else if (parsed.data.action === 'cancel') {
    data.status = 'CANCELED';
    data.scheduledAt = null;
  }

  // The write asks for the state again: the dispatch may have started since the
  // read above, and an issue on its way out must not become a draft or a
  // canceled one. `updatedAt` is set by hand because an update without fields
  // (only the image changes) counts as zero rows.
  const { count } = await prisma.newsletter.updateMany({ where: { id, status: { in: ['DRAFT', 'SCHEDULED'] } }, data: { ...data, updatedAt: new Date() } });
  if (count === 0) {
    return NextResponse.json({ error: 'This newsletter can no longer be changed', code: 'newsletter_sent' }, { status: 409 });
  }
  if (imageData && image) {
    const file = { contentType: image.type, size: image.size, data: imageData, altText: imageAltField(parsed.data.imageAlt ?? null) };
    await prisma.newsletterImage.upsert({ where: { newsletterId: id }, create: { newsletterId: id, ...file }, update: file });
  } else if (parsed.data.removeImage) await prisma.newsletterImage.deleteMany({ where: { newsletterId: id } });

  // updateMany, not a nested update: there may be no image, which is fine.
  if (!imageData && parsed.data.imageAlt !== undefined && !parsed.data.removeImage) {
    await prisma.newsletterImage.updateMany({ where: { newsletterId: id }, data: { altText: imageAltField(parsed.data.imageAlt) } });
  }

  await logActivity({
    action: parsed.data.action === 'cancel' ? 'newsletter.canceled' : 'newsletter.updated',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'newsletter',
    targetId: id,
  });

  return NextResponse.json({ ok: true });
}

// DELETE — only a draft or a canceled issue. See the header: a sent issue is
// the record of what people received, and the module's job is to keep it.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request: _request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const { id } = await params;
  const existing = await prisma.newsletter.findFirst({
    where: withinTenant({ id }, await tenantWhere(session)),
    select: { status: true },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (existing.status !== 'DRAFT' && existing.status !== 'CANCELED') {
    return NextResponse.json({ error: 'A sent newsletter is part of the record and cannot be deleted', code: 'newsletter_sent', status: existing.status }, { status: 409 });
  }

  const { count } = await prisma.newsletter.deleteMany({ where: { id, status: { in: ['DRAFT', 'CANCELED'] } } });
  if (count === 0) {
    return NextResponse.json({ error: 'This newsletter changed in the meantime', code: 'newsletter_sent' }, { status: 409 });
  }
  await logActivity({
    action: 'newsletter.deleted',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'newsletter',
    targetId: id,
  });
  return NextResponse.json({ ok: true });
}
