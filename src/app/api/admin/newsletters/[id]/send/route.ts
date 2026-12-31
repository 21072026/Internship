import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { sendEmail } from '@/services/emailService';
import { broadcastQuotaError } from '@/lib/broadcastQuota';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import {
  NEWSLETTER_EMAIL_CATEGORY,
  canonicalNewsletterContent,
  normalizeNewsletterContent,
  type NewsletterAudience,
} from '@/lib/newsletter';
import {
  NEWSLETTER_IMAGE_CID,
  dispatchNewsletter,
  newsletterImageFilename,
  renderNewsletterFor,
} from '@/lib/newsletterDispatch';
import { mailQueueNotice } from '@/lib/mailOutbox';
import { resolveOrgId } from '@/lib/orgScope';
import { requirePermission } from '@/lib/authz';

const schema = z.object({
  // 'now' sends the issue to its audience. 'test' sends one copy to the admin
  // making the request and nothing else.
  mode: z.enum(['now', 'test']).default('now'),
});

/**
 * POST — send this issue now, or send yourself one test copy (#1469).
 *
 * The test send goes to the requesting admin's own registered address and to
 * nowhere else — deliberately not "an address you type", which is how a test
 * feature becomes a way to mail strangers from our From header. It writes no
 * NewsletterSend row either: a test is not a delivery to the audience, and
 * putting it in the record would make "who received issue X" wrong. EmailLog
 * still has it, which is the right place for "did this message leave".
 *
 * A test copy is NOT metered against the broadcast quota (#1754): it is one
 * mail to the requesting admin's own verified address, and making careful
 * proofreading cost audience would be the wrong incentive.
 *
 * When the quota refuses a **send now**, this returns 403 and nothing is sent.
 * A draft that was armed a few lines above stays SCHEDULED on purpose — the
 * dispatch cron then sends it by itself as soon as the band allows, instead of
 * making the admin remember to come back.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  // The caller's own tenant's issue only (#2542, #2590): "send now" mails the
  // issue's members, so an id from another product must read like one that does
  // not exist — the list route says why this is explicit and not left to the
  // (dormant) middleware.
  const issue = await prisma.newsletter.findFirst({
    where: withinTenant({ id }, await tenantWhere(session)),
    select: {
      id: true, status: true, audience: true, content: true,
      image: { select: { contentType: true, data: true, altText: true } },
    },
  });
  if (!issue) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (parsed.data.mode === 'test') {
    const variants = normalizeNewsletterContent(issue.content);
    const canonical = canonicalNewsletterContent(variants);
    if (!canonical) return NextResponse.json({ error: 'This newsletter has no sendable content yet', code: 'newsletter_empty' }, { status: 400 });

    const me = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { email: true, role: true, orgId: true, preferredLanguage: true },
    });
    if (!me?.email) return NextResponse.json({ error: 'Your account has no e-mail address', code: 'no_own_email' }, { status: 400 });

    const { subject, html } = await renderNewsletterFor({
      variants,
      canonical,
      audience: issue.audience as NewsletterAudience,
      // The admin's own role decides whether the mentor block shows, so the
      // test is a true preview of what THIS reader would get.
      role: me.role,
      preferredLanguage: me.preferredLanguage,
      imageSrc: issue.image ? `cid:${NEWSLETTER_IMAGE_CID}` : null,
      imageAlt: issue.image?.altText ?? null,
      // No unsubscribe link: it is a test copy, not a subscription, and a
      // working unsubscribe here would let an admin silence themselves by
      // reflex while checking their own formatting.
      userId: null,
      // Read from the row rather than from the session token, which can predate
      // a move between organizations.
      orgId: me.orgId,
    });

    let emailSent: boolean;
    try {
      const result = await sendEmail({
        to: me.email,
        subject: `[TEST] ${subject}`,
        html,
        category: NEWSLETTER_EMAIL_CATEGORY,
        // The test copy must arrive exactly as a reader's would, sender included.
        orgId: me.orgId,
        // no-opt-out: a test copy an admin sends to themselves to check their own
        // formatting, not a subscription. The admin has a User row, so this is not
        // a `no-user-row:` case — passing it would render a working unsubscribe in
        // a mail whose whole purpose is to be clicked around, and an admin who
        // silences the newsletter by reflex while proofreading it would have no
        // idea why the next issue never arrived.
        attachments: issue.image
          ? [{
              filename: newsletterImageFilename(issue.image.contentType),
              content: Buffer.from(issue.image.data),
              contentType: issue.image.contentType,
              cid: NEWSLETTER_IMAGE_CID,
            }]
          : undefined,
      });
      emailSent = mailIsOnItsWay(result);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Test send failed', code: 'mail_failed' }, { status: 502 });
    }

    await logActivity({
      action: 'newsletter.test_sent',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'newsletter',
      targetId: id,
    });
    return NextResponse.json({ ok: true, mode: 'test', to: me.email, emailSent });
  }

  // Send now. A DRAFT is armed first — `dispatchNewsletter` only accepts
  // SCHEDULED/SENDING, which is what keeps the cron away from drafts.
  // `armedHere` records that WE armed it, so a quota refusal below can put the
  // row back exactly where the request found it.
  let armedHere = false;
  if (issue.status === 'DRAFT') {
    // Only a draft is armed: a second click that read DRAFT a moment ago must
    // not put an issue already sent back on the schedule.
    const armed = await prisma.newsletter.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'SCHEDULED', scheduledAt: new Date() } });
    if (armed.count === 0) {
      return NextResponse.json({ error: 'This newsletter is already being sent', code: 'newsletter_sent' }, { status: 409 });
    }
    armedHere = true;
  } else if (issue.status !== 'SCHEDULED') {
    return NextResponse.json({ error: `A ${issue.status.toLowerCase()} newsletter cannot be sent again`, code: 'newsletter_sent', status: issue.status }, { status: 409 });
  }

  await logActivity({
    action: 'newsletter.send_now',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'newsletter',
    targetId: id,
  });

  const dispatch = await dispatchNewsletter(id);
  // Over the month's broadcast band: nothing was sent, and nothing must be sent
  // later either (#1754). A refusal puts the row back where the request found
  // it — a DRAFT we armed a moment ago goes back to DRAFT, because leaving it
  // SCHEDULED with `scheduledAt` in the past means the cron mails on its next
  // tick the very issue the admin was just told had not been sent.
  //
  // An issue that was ALREADY SCHEDULED is left alone on purpose: the admin
  // chose that date, and silently unscheduling it would be its own surprise.
  // The refusal copy has to say which of the two happened, or "nothing was
  // sent" reads as "nothing will be sent" in a case where it still will.
  if (dispatch.quota) {
    if (armedHere) {
      await prisma.newsletter.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'DRAFT', scheduledAt: null } });
    }
    return NextResponse.json(
      { ...broadcastQuotaError(dispatch.quota), status: armedHere ? 'DRAFT' : 'SCHEDULED', stillScheduled: !armedHere },
      { status: 403 }
    );
  }
  return NextResponse.json({
    ok: !dispatch.noop,
    dispatch,
    // Copies on the mail queue and the rough time they take (#2951).
    ...(dispatch.queued ? { mailQueue: await mailQueueNotice(dispatch.queued, { orgId: resolveOrgId(session), channel: 'bulk' }) } : {}),
  });
}
