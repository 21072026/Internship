import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { notifyEvent } from '@/lib/notifications/router';
import { logActivity } from '@/lib/activity';
import { hasConsent } from '@/lib/consent';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';
import { capRows, readListLimit } from '@/lib/listLimit';

// Testimonial moderation (#1098). The pool NEVER shows an evaluation unless
// BOTH the author and the subject hold an active TESTIMONIAL consent —
// moderation does not override consent, not even for an admin's eyes. The
// original comment is never modified: the admin drafts publicExcerpt, the
// author approves that exact wording, and only then can publish succeed.

const ACTIVE_CONSENT = {
  consents: { some: { type: 'TESTIMONIAL' as const, grantedAt: { not: null }, revokedAt: null } },
};

// GET — the moderation pool, bucketed client-side by state:
//   candidate: consented + comment present, no excerpt yet
//   pending:   excerpt drafted, author approval outstanding
//   approved:  author approved, not yet published
//   published: live
export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Testimonials are mentorship quotes: a vertical without mentors has none,
  // so the whole surface is closed there, reads included (not only hidden).
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  // Hand-written tenant filter (#2542): withTenantScope() is a no-op while
  // MT_ENFORCE_ISOLATION is off, so the relation is narrowed to the caller's org.
  const tenant = await tenantWhere(session);
  return await withTenantScope(session, async () => {
    const limit = readListLimit(request, 100);
    const found = await prisma.evaluation.findMany({
      where: {
        comment: { not: null },
        // Both relation sides must hold the consent — this covers the author
        // when the author is a participant; admin-authored rows are filtered
        // out below (no participant author to attribute the quote to).
        relation: { is: withinTenant({ mentor: ACTIVE_CONSENT, mentee: ACTIVE_CONSENT }, tenant) },
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        id: true,
        comment: true,
        publicExcerpt: true,
        excerptApprovedAt: true,
        publishedAt: true,
        testimonialSkippedAt: true,
        sharedPublicly: true,
        createdAt: true,
        authorId: true,
        relation: {
          select: {
            mentorId: true,
            menteeId: true,
            mentor: { select: { id: true, fullName: true } },
            mentee: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    const { rows, hasMore } = capRows(found, limit);
    const testimonials = rows
      // The `where` already requires a relation with consenting sides, so this
      // narrowing only tells the compiler what the query guarantees. An
      // interview scorecard (#824) has no relation at all and is therefore
      // never a testimonial — which is exactly right: it was written about a
      // candidate, not about a mentorship.
      .filter((e): e is typeof e & { relation: NonNullable<typeof e.relation> } => !!e.relation)
      .filter((e) => e.authorId === e.relation.mentorId || e.authorId === e.relation.menteeId)
      .map((e) => ({
        id: e.id,
        comment: e.comment,
        publicExcerpt: e.publicExcerpt,
        excerptApprovedAt: e.excerptApprovedAt,
        publishedAt: e.publishedAt,
        skippedAt: e.testimonialSkippedAt,
        createdAt: e.createdAt,
        authorName: e.authorId === e.relation.mentorId ? e.relation.mentor.fullName : e.relation.mentee.fullName,
        authorRole: e.authorId === e.relation.mentorId ? 'mentor' : 'mentee',
        subjectName: e.authorId === e.relation.mentorId ? e.relation.mentee.fullName : e.relation.mentor.fullName,
      }));
    return NextResponse.json({ testimonials, hasMore });
  });
}

const patchSchema = z.object({
  evaluationId: z.string().min(1),
  action: z.enum(['saveExcerpt', 'discard', 'skip', 'unskip', 'publish', 'unpublish']),
  excerpt: z.string().max(1000).optional(),
});

// PATCH — the moderation moves. Publish is server-side strict: excerpt
// present, author approval present, both consents STILL active.
export async function PATCH(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Testimonials are mentorship quotes: a vertical without mentors has none,
  // so the whole surface is closed there, reads included (not only hidden).
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  // Hand-written tenant filter (#2542): withTenantScope() is a no-op while
  // MT_ENFORCE_ISOLATION is off, so the relation is narrowed to the caller's org.
  const tenant = await tenantWhere(session);
  return await withTenantScope(session, async () => {
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { evaluationId, action, excerpt } = parsed.data;

    // Another tenant's evaluation reads as not found — never as "exists".
    const evaluation = await prisma.evaluation.findFirst({
      where: { id: evaluationId, relation: { is: withinTenant({}, tenant) } },
      select: {
        id: true,
        authorId: true,
        publicExcerpt: true,
        excerptApprovedAt: true,
        relation: { select: { mentorId: true, menteeId: true } },
      },
    });
    if (!evaluation) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // A relation-less row is an interview scorecard (#824), never a testimonial:
    // there are no two consenting mentorship sides to attribute a quote to.
    if (!evaluation.relation) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    if (action === 'saveExcerpt') {
      const text = excerpt?.trim();
      if (!text) return NextResponse.json({ error: 'Excerpt is required', code: 'no_excerpt' }, { status: 400 });
      // The wording the author already approved: nothing to ask, and nothing to take offline.
      if (text === evaluation.publicExcerpt && evaluation.excerptApprovedAt) return NextResponse.json({ ok: true });
      // Every edit invalidates a previous approval — the author approves an
      // exact wording, not the idea of one.
      await prisma.evaluation.update({
        where: { id: evaluationId },
        data: { publicExcerpt: text, excerptApprovedAt: null, publishedAt: null, sharedPublicly: false, testimonialSkippedAt: null },
      });
      await notifyEvent(evaluation.authorId, 'testimonial.approvalRequested', {});
      await logActivity({
        action: 'testimonial.excerpt_drafted',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'evaluation',
        targetId: evaluationId,
        request,
      });
      return NextResponse.json({ ok: true });
    }

    // A quote nobody wants to use after all: back to the candidates. A published
    // one is withdrawn first, so taking a page down is never a side effect.
    if (action === 'discard') {
      const { count } = await prisma.evaluation.updateMany({
        where: { id: evaluationId, publishedAt: null, publicExcerpt: { not: null } },
        data: { publicExcerpt: null, excerptApprovedAt: null },
      });
      if (count === 0) return NextResponse.json({ error: 'Published', code: 'testimonial_published' }, { status: 409 });
      await logActivity({
        action: 'testimonial.excerpt_discarded',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'evaluation',
        targetId: evaluationId,
        request,
      });
      return NextResponse.json({ ok: true });
    }

    // A comment that will not become a quote leaves the candidates, and comes back
    // on request. One that is a draft already is discarded instead.
    if (action === 'skip' || action === 'unskip') {
      const { count } = await prisma.evaluation.updateMany({
        where: { id: evaluationId, publicExcerpt: null },
        data: { testimonialSkippedAt: action === 'skip' ? new Date() : null },
      });
      if (count === 0) return NextResponse.json({ error: 'There is an excerpt already', code: 'conflict' }, { status: 409 });
      await logActivity({
        action: action === 'skip' ? 'testimonial.skipped' : 'testimonial.unskipped',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'evaluation',
        targetId: evaluationId,
        request,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'publish') {
      if (!evaluation.publicExcerpt?.trim()) {
        return NextResponse.json({ error: 'No excerpt to publish', code: 'no_excerpt' }, { status: 400 });
      }
      if (!evaluation.excerptApprovedAt) {
        return NextResponse.json({ error: 'The author has not approved this excerpt', code: 'not_approved' }, { status: 400 });
      }
      // Consents may have been revoked since drafting — re-check both sides.
      const [mentorOk, menteeOk] = await Promise.all([
        hasConsent(evaluation.relation.mentorId, 'TESTIMONIAL'),
        hasConsent(evaluation.relation.menteeId, 'TESTIMONIAL'),
      ]);
      if (!mentorOk || !menteeOk) {
        return NextResponse.json({ error: 'Consent is no longer active', code: 'consent_missing' }, { status: 400 });
      }
      // Exactly the wording the author approved: an edit saved since then
      // cleared the approval, and must not go public under it.
      const published = await prisma.evaluation.updateMany({
        where: { id: evaluationId, publicExcerpt: evaluation.publicExcerpt, excerptApprovedAt: evaluation.excerptApprovedAt },
        data: { publishedAt: new Date(), sharedPublicly: true },
      });
      if (published.count === 0) {
        return NextResponse.json({ error: 'The author has not approved this excerpt', code: 'not_approved' }, { status: 409 });
      }
      await logActivity({
        action: 'testimonial.publish',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'evaluation',
        targetId: evaluationId,
        request,
      });
      return NextResponse.json({ ok: true });
    }

    // unpublish
    await prisma.evaluation.update({
      where: { id: evaluationId },
      data: { publishedAt: null, sharedPublicly: false },
    });
    await logActivity({
      action: 'testimonial.unpublish',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'evaluation',
      targetId: evaluationId,
      request,
    });
    return NextResponse.json({ ok: true });
  });
}
