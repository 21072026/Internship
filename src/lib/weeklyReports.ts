import { notifyIfAllowed } from '@/lib/notify';
import { notificationLink } from '@/lib/notificationLink';
import { prisma } from '@/lib/prisma';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { outsideProgram } from '@/lib/programReach';
import { INTERNSHIP_STAGE_KEY, expectedWeeks, internshipWindow, openWeeks } from '@/lib/weeklyReportCompliance';
import { utcWeekStart } from '@/lib/week';

export const SUBMITTED_WEEKLY_REPORT_STATUSES = ['SUBMITTED', 'APPROVED', 'CHANGES_REQUESTED'] as const;

export interface WeeklyReportViewer {
  id: string;
  role: string;
  orgId?: string | null;
}

/**
 * The relation a weekly-report request names, inside the caller's tenant only
 * (#3588): `canReadWeeklyReports()` lets any ADMIN through, so the org has to be
 * decided here — the middleware that would narrow this lookup is off in every
 * deployment. Another org's relation reads as missing.
 */
export async function weeklyReportRelation(relationId: string, tenant: TenantWhere) {
  return prisma.mentorshipRelation.findFirst({
    where: withinTenant({ id: relationId }, tenant),
    select: {
      id: true,
      orgId: true,
      mentorId: true,
      menteeId: true,
      status: true,
      pipelineStatus: true,
      startDate: true,
      completedAt: true,
      mentee: { select: { orgId: true, isActive: true, fullName: true, email: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true } },
    },
  });
}

/** Role, participation and a PROGRAM_ADMIN's grants (#1577) — never the org. Pair it with a tenant-scoped lookup. */
export async function canReadWeeklyReports(viewer: WeeklyReportViewer, relation: { id: string; mentorId: string; menteeId: string }): Promise<boolean> {
  if (relation.mentorId === viewer.id || relation.menteeId === viewer.id) return true;
  return viewer.role === 'ADMIN' && !(await outsideProgram(viewer, { relationId: relation.id }));
}

/** The past weeks this relation's intern can still write in (`openWeeks()`), with the report where one was begun. */
export async function openReportWeeks(relation: { id: string; pipelineStatus: string; startDate: Date; completedAt: Date | null }, now = new Date()) {
  const [changes, reports] = await Promise.all([
    prisma.statusChange.findMany({
      where: { relationId: relation.id, OR: [{ toStatus: INTERNSHIP_STAGE_KEY }, { fromStatus: INTERNSHIP_STAGE_KEY }] },
      select: { fromStatus: true, toStatus: true, createdAt: true },
    }),
    prisma.weeklyReport.findMany({ where: { relationId: relation.id } }),
  ]);
  return openWeeks(expectedWeeks(internshipWindow({ ...relation, changes }), now), reports, utcWeekStart(now));
}

export function reportOrganizationId(relation: { orgId: string | null; mentee: { orgId: string | null } }): string | null {
  return relation.orgId ?? relation.mentee.orgId;
}

/**
 * A handed-in report waits for its mentor, who heard nothing about it (#4198):
 * the mentee was told of the review, never the mentor of the report. In-app,
 * under the mentor's own weekly-report switch. The first hand-in and the one
 * after "changes requested" both count; a saved draft does not.
 */
export async function tellMentorOfWeeklyReport(relation: { id: string; mentorId: string }, menteeName: string | null | undefined): Promise<void> {
  await notifyIfAllowed(
    relation.mentorId,
    'weeklyReports',
    'weekly_report_review.submitted',
    { menteeName: menteeName ?? '' },
    notificationLink('MENTOR', 'weeklyReports', { relationId: relation.id }),
  );
}
