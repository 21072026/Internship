import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { z } from 'zod';
import {
  brandHeader,
  emailBrand,
  sendEmail,
  verifySmtpConnection,
  verifyBulkSmtpConnection,
  mailChannelInfo,
} from '@/services/emailService';
import { logActivity } from '@/lib/activity';
import { resolveOrgId } from '@/lib/orgScope';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { inboundEmailDomain } from '@/lib/replyToken';
import { escapeHtmlStrict as esc } from '@/lib/escapeHtml';

const schema = z.object({ to: z.email() });

// GET — SMTP connectivity + the addresses the app sends from, so an admin can
// confirm configuration at a glance before sending a probe.
export async function GET(request: Request) {
  const gate = await requirePermission('mail.read', { request });
  if ('error' in gate) return gate.error;
  const [smtp, bulkSmtp] = await Promise.all([verifySmtpConnection(), verifyBulkSmtpConnection()]);
  return NextResponse.json({
    smtp,
    // The second outbound channel (#1203). `configured: false` means every
    // category rides the primary transport — a valid setup, not a fault.
    bulkSmtp,
    channels: mailChannelInfo(),
    from: process.env.SMTP_FROM || process.env.SMTP_USER || null,
    host: process.env.SMTP_HOST || null,
    // null = reply-by-email is off (#2217); never a guessed default.
    inboundDomain: inboundEmailDomain(),
  });
}

// POST — send a real deliverability probe to an address the admin chooses.
// Point it at a reply-based tester (e.g. check-auth@verifier.port25.com, which
// emails back an SPF/DKIM/SpamAssassin report) or a mail-tester.com address to
// diagnose the 550-5.7.26 "sender unauthenticated" (SPF/DKIM) rejections.
export async function POST(request: Request) {
  const gate = await requirePermission('mail.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'A valid recipient email is required' }, { status: 400 });

  if (!process.env.SMTP_USER) {
    return NextResponse.json({ ok: false, error: 'SMTP is not configured (SMTP_USER unset).' }, { status: 200 });
  }

  const stamp = new Date().toISOString();
  try {
    // The probe speaks for the admin's own product (docs/worlds.md): a marketing
    // admin's test must not arrive as an Internship CRM mail. The default world
    // keeps the probe it always had. Inside the try, so a failed brand read is
    // reported like any other probe failure.
    const orgId = resolveOrgId(session);
    const brand = await emailBrand(orgId);
    const ownWorld = brand.vertical !== DEFAULT_VERTICAL;
    const productName = ownWorld ? brand.name : 'Internship CRM';
    const result = await sendEmail({
      to: parsed.data.to,
      category: 'test',
      subject: `${productName} deliverability test — ${stamp}`,
      // Names the sender after the org outside the default world (sendEmail).
      orgId,
      html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${ownWorld ? brandHeader(brand, 'Deliverability test') : '<h2 style="color:#2563eb;">Deliverability test</h2>'}
        <p>This is an automated test email from ${esc(productName)} to verify outbound delivery
        and sender authentication (SPF / DKIM / DMARC).</p>
        <p style="color:#6b7280;font-size:13px;">Sent at ${stamp} from
        ${process.env.SMTP_FROM || process.env.SMTP_USER} via ${process.env.SMTP_HOST || 'the configured SMTP host'}.</p>
      </div>`,
    });
    await logActivity({
      action: 'admin.email_test',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'email',
      targetId: parsed.data.to,
    });
    // A temporary refusal no longer throws (#2944): the probe mail is on the
    // mail queue and will be retried. That is not a passed probe — the relay
    // did not take it — so say so; the email log row carries the reason.
    if (result === 'QUEUED') {
      return NextResponse.json(
        {
          ok: false,
          queued: true,
          error: 'The relay refused the test mail temporarily or did not answer in time. It was queued and will be retried; the email log shows the reason.',
        },
        { status: 200 }
      );
    }
    // Nothing left: the address opted out or bounced, or this organization sends
    // no mail to it. The email log row carries the reason.
    if (!mailIsOnItsWay(result)) {
      return NextResponse.json({ ok: false, result, error: 'The test mail was not sent.' }, { status: 200 });
    }
    return NextResponse.json({ ok: true, sentAt: stamp });
  } catch (e) {
    // Surface the SMTP error verbatim — this is the whole point of the probe.
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 200 });
  }
}
