import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { resolveOrgId } from '@/lib/orgScope';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { z } from 'zod';
import { scheduleRefusal } from '@/lib/scheduleTime';
import { Prisma } from '@prisma/client';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import {
  validateAnnouncementImage,
  imageAltField,
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  CONTENT_MISMATCH_ERROR,
  imageRefusal,
} from '@/lib/announcementImage';
import {
  canonicalNewsletterContent,
  newsletterImageUrl,
  normalizeNewsletterContent,
  writtenNewsletterLocales,
} from '@/lib/newsletter';
import { dispatchNewsletter, newsletterQuotaHold } from '@/lib/newsletterDispatch';
import { mailQueueNotice } from '@/lib/mailOutbox';
import { broadcastQuotaError } from '@/lib/broadcastQuota';
import { requirePermission } from '@/lib/authz';
import { safeJson } from '@/lib/multipartJson';
import { demoFileRefusal } from '@/lib/demoUploads';

/**
 * Newsletter issues: the history, and creating one (#1469).
 *
 * The image rules are deliberately the SAME objects the announcement composer
 * uses (`announcementImage.ts`) rather than a second copy — identical
 * constraints (a blob in our own DB, served from our own origin, no SVG because
 * an SVG can carry script) and a copy would only drift.
 */

const contentSchema = z.record(z.string(), z.unknown());

const schema = z.object({
  templateKey: z.string().max(64).optional(),
  audience: z.enum(['MENTEE', 'MENTOR', 'BOTH']).default('MENTEE'),
  // Per-locale bodies. Unknown keys and incomplete languages are dropped by
  // normalizeNewsletterContent rather than rejected, so a composer with three
  // tabs and one filled in is valid.
  content: contentSchema,
  // ISO 8601. Required for 'schedule', ignored otherwise.
  scheduledAt: z.iso.datetime().optional(),
  // 'draft' saves it, 'schedule' hands it to the dispatcher, 'send' dispatches
  // it in this request. Three verbs rather than a status field: the caller says
  // what it wants to happen, the route owns which status that is.
  action: z.enum(['draft', 'schedule', 'send']).default('draft'),
});

const IMAGE_ERROR: Record<string, string> = {
  unsupported: 'Only PNG, JPEG, WebP or GIF images are allowed',
  tooLarge: `Image too large (max ${ANNOUNCEMENT_IMAGE_MAX_BYTES / (1024 * 1024)} MB)`,
  unreadable: CONTENT_MISMATCH_ERROR,
};

/**
 * JSON when there is no image, multipart when there is — normalised here so the
 * handler sees one shape. Same arrangement as the announcement composer.
 */
async function readBody(request: Request): Promise<{ fields: unknown; image: File | null; imageAlt: string | null }> {
  try {
    if (!(request.headers.get('content-type') || '').includes('multipart/form-data')) {
      return { fields: await request.json(), image: null, imageAlt: null };
    }
    const form = await request.formData().catch(() => new FormData());
    const image = form.get('image');
    return {
      fields: {
        ...(form.get('templateKey') ? { templateKey: form.get('templateKey') } : {}),
        ...(form.get('audience') ? { audience: form.get('audience') } : {}),
        ...(form.get('content') ? { content: safeJson(form.get('content')) } : {}),
        ...(form.get('scheduledAt') ? { scheduledAt: form.get('scheduledAt') } : {}),
        ...(form.get('action') ? { action: form.get('action') } : {}),
      },
      image: image instanceof File && image.size > 0 ? image : null,
      imageAlt: imageAltField(form.get('imageAlt')),
    };
  } catch {
    return { fields: null, image: null, imageAlt: null };
  }
}

// GET — the sending history, newest first. This is the record the module exists
// to keep, so nothing is ever filtered out of it: drafts, canceled issues and
// sent ones all appear, with their per-recipient tallies.
export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const { searchParams } = new URL(request.url);
  const page = pageNumber(searchParams.get('page'));
  const pageSize = 20;

  // The caller's own tenant, by hand (#2542, #2590). This history — and the
  // by-id actions built on it (edit, cancel, delete, SEND) — used to span every
  // tenant: with a second product on the same database, an admin of one saw the
  // other's issues and could arm one that mails the OTHER product's members. The
  // middleware scopes nothing while MT_ENFORCE_ISOLATION is off (and these
  // handlers bind no tenant scope), so the filter is explicit. A no-op for a
  // single-tenant deployment: every issue there is the default org's, and the
  // default org also matches a legacy `orgId IS NULL` row.
  const tenant = await tenantWhere(session);
  const [total, issues] = await Promise.all([
    prisma.newsletter.count({ where: withinTenant({}, tenant) }),
    prisma.newsletter.findMany({
      where: withinTenant({}, tenant),
      // Newest activity first, whichever kind it was: a draft touched today
      // belongs above an issue sent last month.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        templateKey: true,
        audience: true,
        status: true,
        subject: true,
        content: true,
        scheduledAt: true,
        sentAt: true,
        createdById: true,
        // Read for the quota-hold check below only; not part of the response.
        orgId: true,
        recipientCount: true,
        sentCount: true,
        failedCount: true,
        skippedCount: true,
        createdAt: true,
        // `select` on the relation, never `include` — an include would drag
        // every hero image's bytes into the history response.
        image: { select: { id: true, altText: true } },
      },
    }),
  ]);

  const authorIds = [...new Set(issues.map((i) => i.createdById))];
  const authors = await prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, fullName: true } });
  const authorName = new Map(authors.map((a) => [a.id, a.fullName]));

  // A due issue its tenant's broadcast band is holding (#2335). Without this the
  // row just reads "Scheduled" with a time in the past — the cron refuses it
  // every fifteen minutes and nobody can see why. Only due SCHEDULED rows are
  // asked (newsletterQuotaHold returns null for everything else without a
  // query), so a page of sent history costs nothing extra.
  //
  // Only for the viewer's OWN tenant. This listing is not tenant-scoped yet
  // (the middleware stays dormant until MT_ENFORCE_ISOLATION), and the figures
  // are another organization's broadcast usage: an admin is told why their own
  // issue is waiting, never how far along somebody else's month is.
  const now = new Date();
  const viewerOrgId = resolveOrgId(session);
  const holds = await Promise.all(
    issues.map((issue) =>
      issue.orgId !== null && issue.orgId === viewerOrgId ? newsletterQuotaHold(issue, now) : Promise.resolve(null),
    ),
  );

  return NextResponse.json({
    newsletters: issues.map(({ image, content, orgId: _orgId, ...issue }, index) => {
      const variants = normalizeNewsletterContent(content);
      return {
        ...issue,
        quotaHold: holds[index],
        // Normalised rather than raw: the edit form binds one tab per language
        // and should never be handed an unexpected key.
        content: variants,
        languages: writtenNewsletterLocales(variants),
        createdByName: authorName.get(issue.createdById) ?? null,
        // 'system' is the sentinel the auto-schedule writes: there is no user
        // row behind it, and "queued by the schedule" is more useful to show
        // than a blank author.
        createdBySystem: issue.createdById === 'system',
        imageUrl: image ? newsletterImageUrl(issue.id) : null,
        imageAlt: image?.altText ?? null,
      };
    }),
    total,
    page,
    pageSize,
  });
}

// POST — create an issue as a draft, schedule it, or send it now.
export async function POST(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const { fields, image, imageAlt } = await readBody(request);
  const refusedOnDemo = demoFileRefusal(image ? 1 : 0);
  if (refusedOnDemo) return refusedOnDemo;
  if (imageAlt && imageAlt.length > TEXT_LIMITS.imageAltText) {
    return NextResponse.json({ error: 'Validation failed', code: 'too_long' }, { status: 400 });
  }
  const parsed = schema.safeParse(fields);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
  const { templateKey, audience, action } = parsed.data;

  const content = normalizeNewsletterContent(parsed.data.content);
  const canonical = canonicalNewsletterContent(content);
  // Not one complete language: subject, intro and at least one tip are what
  // make an issue sendable, and an e-mail missing any of them is a broken
  // e-mail rather than a short one.
  if (!canonical) {
    return NextResponse.json(
      { error: 'Validation failed', code: 'newsletter_empty', details: { formErrors: ['At least one language needs a subject, an intro and one tip'] } },
      { status: 400 }
    );
  }

  // A scheduled issue needs a time; "schedule for nothing" would sit as a
  // SCHEDULED row the dispatcher never picks up.
  let scheduledAt: Date | null = null;
  if (action === 'schedule') {
    if (!parsed.data.scheduledAt) {
      return NextResponse.json({ error: 'Validation failed', code: 'schedule_time_required', details: { formErrors: ['scheduledAt is required to schedule'] } }, { status: 400 });
    }
    scheduledAt = new Date(parsed.data.scheduledAt);
    const refused = scheduleRefusal(scheduledAt);
    if (refused) return NextResponse.json({ error: 'Validation failed', code: refused, details: { formErrors: ['scheduledAt'] } }, { status: 400 });
  } else if (action === 'send') {
    // Due immediately; the dispatch below runs in this request, and the cron is
    // the safety net if it does not finish.
    scheduledAt = new Date();
  }

  // Validated before the row is written — a rejected image must not leave
  // behind an issue that was never really created.
  let imageData: Buffer | null = null;
  if (image) {
    const invalid = await validateAnnouncementImage(image);
    if (invalid) return NextResponse.json({ error: IMAGE_ERROR[invalid], ...imageRefusal(invalid) }, { status: 400 });
    imageData = Buffer.from(await image.arrayBuffer());
  }

  const created = await prisma.newsletter.create({
    data: {
      orgId: resolveOrgId(session),
      templateKey: templateKey || null,
      audience,
      status: action === 'draft' ? 'DRAFT' : 'SCHEDULED',
      subject: canonical.subject,
      content: content as unknown as Prisma.InputJsonValue,
      scheduledAt,
      createdById: session.user.id,
      ...(imageData && image
        ? { image: { create: { contentType: image.type, size: image.size, data: imageData, altText: imageAlt } } }
        : {}),
    },
    select: { id: true, status: true, scheduledAt: true },
  });

  await logActivity({
    action: `newsletter.${action}`,
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'newsletter',
    targetId: created.id,
    detail: `${audience} · ${writtenNewsletterLocales(content).join(',')}`.slice(0, 191),
  });

  // Sent inline so the admin sees the real tallies on the button they pressed,
  // the same way the announcement broadcast reports its own fan-out.
  const dispatch = action === 'send' ? await dispatchNewsletter(created.id) : null;

  // Over the month's broadcast band (#1754): nothing was sent, and nothing must
  // be sent later either. The issue is KEPT — throwing away what the admin just
  // wrote because the meter is full would be its own kind of data loss — but it
  // is put back to DRAFT rather than left armed.
  //
  // Leaving it SCHEDULED was the bug: `scheduledAt` for a send-now is `new
  // Date()`, so a refusal the admin was told "nothing was sent" about would be
  // picked up and mailed by the cron on its next tick, unattended. Worse, the
  // natural response to a refusal — press send again — created a SECOND armed
  // issue that would also eventually deliver. A refusal now leaves exactly what
  // the admin can see: a draft they can edit, delete, or send once the band
  // allows it.
  if (dispatch?.quota) {
    await prisma.newsletter.update({
      where: { id: created.id },
      data: { status: 'DRAFT', scheduledAt: null },
    });
    return NextResponse.json({ ...broadcastQuotaError(dispatch.quota), id: created.id, status: 'DRAFT' }, { status: 403 });
  }

  return NextResponse.json(
    {
      id: created.id,
      status: dispatch ? 'SENT' : created.status,
      scheduledAt: created.scheduledAt,
      imageUrl: imageData ? newsletterImageUrl(created.id) : null,
      ...(dispatch ? { dispatch } : {}),
      // How many copies wait on the mail queue and roughly how long they take
      // at this environment's pace (#2951) — the composer says so.
      ...(dispatch?.queued ? { mailQueue: await mailQueueNotice(dispatch.queued, { orgId: resolveOrgId(session), channel: 'bulk' }) } : {}),
    },
    { status: 201 }
  );
}
