import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { settingsOrgOf } from '@/lib/settingsOrg';
import type { Session } from 'next-auth';
import { emit } from '@/lib/events/emit';
import { withTenantScope } from '@/lib/orgContext';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { canReadWeeklyReports, tellMentorOfWeeklyReport } from '@/lib/weeklyReports';
import { PORTAL_LINKS } from '@/lib/portalLinks';
import { notify } from '@/lib/notify';
import { notificationCategoryAllowed } from '@/lib/notificationPrefs';

const menteeSchema = z.strictObject({
  summary: z.string().max(TEXT_LIMITS.weeklyReportSummary).optional(),
  hoursSpent: z.number().int().min(0).max(168).nullable().optional(),
  blockers: z.string().max(TEXT_LIMITS.weeklyReportBlockers).nullable().optional(),
  status: z.literal('SUBMITTED').optional(),
});
const mentorSchema = z.strictObject({
  status: z.enum(['APPROVED', 'CHANGES_REQUESTED']),
  mentorComment: z.string().max(TEXT_LIMITS.weeklyReportMentorComment).nullable().optional(),
});

// Inside the caller's org only (#3588): `canReadWeeklyReports()` lets any ADMIN
// through, and the middleware that would narrow this lookup is off in every
// deployment. `WeeklyReport.orgId` is required, so the strict org matches.
async function loadReport(id: string, session: Session) {
  return prisma.weeklyReport.findFirst({
    where: { id, orgId: await settingsOrgOf(session) },
    include: { relation: { select: { id: true, mentorId: true, menteeId: true, status: true, mentee: { select: { preferredLanguage: true, notificationPrefs: true } } } } },
  });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return withTenantScope(session, async () => {
    const report = await loadReport((await params).id, session);
    if (!report) return NextResponse.json({ error: 'Report not found' }, { status: 404 });
    if (!(await canReadWeeklyReports(session.user, report.relation))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    return NextResponse.json({ report });
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  if (session.user.role === 'ADMIN') return NextResponse.json({ error: 'Administrators have read-only access' }, { status: 403 });
  return withTenantScope(session, async () => {
    const report = await loadReport((await params).id, session);
    if (!report) return NextResponse.json({ error: 'Report not found' }, { status: 404 });
    if (report.relation.status !== 'ACTIVE') return NextResponse.json({ error: 'The mentorship is not active', code: 'inactive_relation' }, { status: 409 });

    if (session.user.role === 'MENTEE') {
      if (report.relation.menteeId !== session.user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      if (!['DRAFT', 'CHANGES_REQUESTED'].includes(report.status)) return NextResponse.json({ error: 'This report can no longer be edited', code: 'invalid_transition' }, { status: 409 });
      const parsed = menteeSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
      const summary = parsed.data.summary === undefined ? report.summary : parsed.data.summary.trim();
      if (parsed.data.status === 'SUBMITTED' && !summary) return NextResponse.json({ error: 'Summary is required before submission', code: 'summary_required' }, { status: 400 });
      // Handed in or reviewed from another tab since: that version stands.
      const { count } = await prisma.weeklyReport.updateMany({
        where: { id: report.id, orgId: await settingsOrgOf(session), status: report.status },
        data: {
          // Never empty: an update without fields counts as zero rows.
          updatedAt: new Date(),
          ...(parsed.data.summary !== undefined ? { summary } : {}),
          ...(parsed.data.hoursSpent !== undefined ? { hoursSpent: parsed.data.hoursSpent } : {}),
          ...(parsed.data.blockers !== undefined ? { blockers: parsed.data.blockers?.trim() || null } : {}),
          // submittedAt keeps the FIRST hand-in: a resubmission after changes
          // were requested is not a late report (#1917).
          ...(parsed.data.status ? { status: 'SUBMITTED' as const, submittedAt: report.submittedAt ?? new Date(), mentorComment: null, reviewedById: null, reviewedAt: null } : {}),
        },
      });
      if (count === 0) return NextResponse.json({ error: 'This report changed in the meantime', code: 'invalid_transition' }, { status: 409 });
      const reportUpdate = await prisma.weeklyReport.findUniqueOrThrow({ where: { id: report.id } });
      // Handed in (#1998): from DRAFT, or again after changes were requested.
      if (parsed.data.status) {
        await emit(
          'weekly_report.submitted',
          { reportId: report.id, relationId: report.relationId, weekStart: reportUpdate.weekStart.toISOString(), resubmission: report.status === 'CHANGES_REQUESTED' },
          { orgId: reportUpdate.orgId, actor: { id: session.user.id, type: 'user' } },
        );
        await tellMentorOfWeeklyReport({ id: report.relationId, mentorId: report.relation.mentorId }, session.user.name);
      }
      return NextResponse.json({ report: reportUpdate });
    }

    if (session.user.role !== 'MENTOR' || report.relation.mentorId !== session.user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (report.status !== 'SUBMITTED') return NextResponse.json({ error: 'Only submitted reports can be reviewed', code: 'invalid_transition' }, { status: 409 });
    const parsed = mentorSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    const mentorComment = parsed.data.mentorComment?.trim() || null;
    if (parsed.data.status === 'CHANGES_REQUESTED' && !mentorComment) return NextResponse.json({ error: 'A mentor comment is required when requesting changes', code: 'mentor_comment_required' }, { status: 400 });
    const transition = await prisma.weeklyReport.updateMany({
      where: { id: report.id, status: 'SUBMITTED', relation: { is: { status: 'ACTIVE', mentorId: session.user.id } } },
      data: { status: parsed.data.status, mentorComment, reviewedById: session.user.id, reviewedAt: new Date() },
    });
    if (transition.count !== 1) return NextResponse.json({ error: 'This report has already been reviewed', code: 'invalid_transition' }, { status: 409 });
    const reportUpdate = await prisma.weeklyReport.findUniqueOrThrow({ where: { id: report.id } });
    if (notificationCategoryAllowed(report.relation.mentee, 'weeklyReports')) {
      await notify(
        report.relation.menteeId,
        parsed.data.status === 'APPROVED' ? 'weekly_report_review.approved' : 'weekly_report_review.changes',
        {},
        PORTAL_LINKS.weeklyReports,
      );
    }
    return NextResponse.json({ report: reportUpdate });
  });
}
