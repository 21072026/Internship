import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere } from '@/lib/tenantFilter';
import { emit } from '@/lib/events/emit';
import { withTenantScope } from '@/lib/orgContext';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { utcWeekStart } from '@/lib/week';
import { canReadWeeklyReports, openReportWeeks, reportOrganizationId, tellMentorOfWeeklyReport, weeklyReportRelation } from '@/lib/weeklyReports';
import { isUniqueViolation } from '@/lib/prismaErrors';

const createSchema = z.strictObject({
  relationId: z.string().min(1),
  // The week the report is about; left out, the running one. A past week has to
  // be one this internship still owes a report for.
  weekStart: z.iso.date().optional(),
  summary: z.string().max(TEXT_LIMITS.weeklyReportSummary).default(''),
  hoursSpent: z.number().int().min(0).max(168).nullable().optional(),
  blockers: z.string().max(TEXT_LIMITS.weeklyReportBlockers).nullable().optional(),
  status: z.enum(['DRAFT', 'SUBMITTED']).default('DRAFT'),
});

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return withTenantScope(session, async () => {
    const query = new URL(request.url).searchParams;
    const relationId = query.get('relationId') || '';
    const relation = await weeklyReportRelation(relationId, await tenantWhere(session));
    if (!relation) return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
    if (!(await canReadWeeklyReports(session.user, relation))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const page = pageNumber(query.get('page'));
    const pageSize = Math.min(50, Math.max(1, Number(query.get('pageSize')) || 20));
    // Asked for by the author only: nobody else can write in them.
    const open = page === 1 && relation.menteeId === session.user.id && relation.status === 'ACTIVE' ? openReportWeeks(relation) : null;
    const [reports, total, openWeeks] = await Promise.all([
      prisma.weeklyReport.findMany({ where: { relationId }, orderBy: { weekStart: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.weeklyReport.count({ where: { relationId } }),
      open ?? [],
    ]);
    return NextResponse.json({
      reports,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      hasMore: page * pageSize < total,
      currentWeekStart: utcWeekStart(new Date()),
      openWeeks,
    });
  });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  if (session.user.role !== 'MENTEE') return NextResponse.json({ error: 'Only mentees can create weekly reports' }, { status: 403 });
  return withTenantScope(session, async () => {
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    const relation = await weeklyReportRelation(parsed.data.relationId, await tenantWhere(session));
    if (!relation) return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
    if (relation.menteeId !== session.user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (relation.status !== 'ACTIVE') return NextResponse.json({ error: 'The mentorship is not active', code: 'inactive_relation' }, { status: 409 });
    const orgId = reportOrganizationId(relation);
    if (!orgId) return NextResponse.json({ error: 'The mentorship has no organization configured', code: 'missing_organization' }, { status: 409 });
    const summary = parsed.data.summary.trim();
    if (parsed.data.status === 'SUBMITTED' && !summary) return NextResponse.json({ error: 'Summary is required before submission', code: 'summary_required' }, { status: 400 });
    const runningWeek = utcWeekStart(new Date());
    const weekStart = parsed.data.weekStart ? new Date(parsed.data.weekStart) : runningWeek;
    if (weekStart.getTime() !== runningWeek.getTime() && !(await openReportWeeks(relation)).some((week) => week.weekStart.getTime() === weekStart.getTime())) {
      const exists = await prisma.weeklyReport.count({ where: { orgId, relationId: relation.id, weekStart } });
      return exists
        ? NextResponse.json({ error: 'A report already exists for this week', code: 'weekly_report_exists' }, { status: 409 })
        : NextResponse.json({ error: 'No report is expected for this week', code: 'week_not_open' }, { status: 409 });
    }
    try {
      const report = await prisma.weeklyReport.create({
        data: {
          orgId,
          relationId: relation.id,
          weekStart,
          summary,
          hoursSpent: parsed.data.hoursSpent ?? null,
          blockers: parsed.data.blockers?.trim() || null,
          status: parsed.data.status,
          submittedAt: parsed.data.status === 'SUBMITTED' ? new Date() : null,
        },
      });
      if (report.status === 'SUBMITTED') {
        await emit('weekly_report.submitted', { reportId: report.id, relationId: relation.id, weekStart: report.weekStart.toISOString(), resubmission: false }, { orgId, actor: { id: session.user.id, type: 'user' } });
        await tellMentorOfWeeklyReport(relation, session.user.name);
      }
      return NextResponse.json({ report }, { status: 201 });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return NextResponse.json({ error: 'A report already exists for this week', code: 'weekly_report_exists' }, { status: 409 });
      }
      throw error;
    }
  });
}
