import { logAdminChange } from '@/lib/activity';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { STATUS_NOTE_MAX } from '@/lib/supportReportIntegrationRule';
import { sendSupportReportUpdateEmail } from '@/services/emailService';
import { withTenantScope } from '@/lib/orgContext';
import { reportAdminOrg, SUPPORT_REPORT_STATUSES } from '@/lib/supportReportAccess';
import { withRequestScope } from '@/lib/requestContext';
import { notifyEvent } from '@/lib/notifications/router';

// One bug report (#3130): GET the full record (context + file metadata, never
// bytes), PATCH its status. Another org's id is 404, like a missing one.

const patchSchema = z.object({
  status: z.enum(SUPPORT_REPORT_STATUSES),
  // #3132: tell the reporter — honoured only when they allowed contact.
  notifyReporter: z.boolean().optional().default(false),
  note: z.string().trim().max(STATUS_NOTE_MAX).optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('support.read', { request });
    if ('error' in gate) return gate.error;
    const admin = { session: gate.session, orgId: await reportAdminOrg(gate.session) };
    const { id } = await params;
    return withTenantScope(admin.session, async () => {
      const report = await prisma.supportReport.findFirst({
        where: { id, orgId: admin.orgId },
        include: {
          user: { select: { id: true, fullName: true, email: true, role: true } },
          files: { select: { id: true, kind: true, filename: true, contentType: true, size: true } },
        },
      });
      if (!report) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      return NextResponse.json({ report });
    });
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('support.write', { request });
    if ('error' in gate) return gate.error;
    const admin = { session: gate.session, orgId: await reportAdminOrg(gate.session) };
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { id } = await params;
    return withTenantScope(admin.session, async () => {
      const before = await prisma.supportReport.findFirst({ where: { id, orgId: admin.orgId }, select: { status: true, userId: true } });
      if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const { count } = await prisma.supportReport.updateMany({
        where: { id, orgId: admin.orgId },
        data: { status: parsed.data.status },
      });
      if (count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      await logAdminChange(admin.session, request, 'support_report.status', { type: 'SupportReport', id }, parsed.data.status);
      // The reporter's bell (#3878): a real change of status, or a note to them.
      // In-app only, so no consent to contact is needed; never to the admin
      // acting on their own report.
      const tellInApp =
        before.userId !== admin.session.user.id &&
        (before.status !== parsed.data.status || (parsed.data.notifyReporter && !!parsed.data.note));
      let notified = false;
      if (parsed.data.notifyReporter) {
        const report = await prisma.supportReport.findFirst({
          where: { id, orgId: admin.orgId },
          select: { contactAllowed: true, orgId: true, user: { select: { id: true, email: true, preferredLanguage: true, isActive: true } } },
        });
        if (!report?.contactAllowed) {
          return NextResponse.json({ error: 'The reporter did not allow contact', code: 'contact_not_allowed' }, { status: 409 });
        }
        // The note is the reporter's answer: kept for their own list (#3877),
        // whatever becomes of the mail. Without a note the earlier one stays.
        if (parsed.data.note) {
          await prisma.supportReport.updateMany({
            where: { id, orgId: admin.orgId },
            data: { reporterNote: parsed.data.note, reporterNoteAt: new Date() },
          });
        }
        if (report.user.isActive) {
          try {
            const sent = await sendSupportReportUpdateEmail({
              to: report.user.email,
              userId: report.user.id,
              locale: report.user.preferredLanguage,
              orgId: report.orgId,
              status: parsed.data.status,
              note: parsed.data.note || null,
            });
            // A blocked mail (#3771) reached nobody: not "notified".
            notified = mailIsOnItsWay(sent);
          } catch (e) {
            logger.warning('support_report.update_mail_failed', { reportId: id, error: e instanceof Error ? e.message : String(e) });
          }
        }
      }
      if (tellInApp) {
        await notifyEvent(before.userId, 'support_report.updated', { reportId: id }, { channels: ['inApp'], orgId: admin.orgId });
      }
      return NextResponse.json({ ok: true, status: parsed.data.status, notified });
    });
  });
}
