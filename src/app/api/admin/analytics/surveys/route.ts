import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { getLocale } from '@/i18n/server';
import { OPENED_SURVEYS, SURVEY_OVERVIEW_LIMIT, loadSurveyOverview } from '@/lib/surveyOverview';

// The surveys block of the print report (#1910): one row per
// survey that was opened, floored
// like the results screen. ADMIN only, checked here.
export async function GET(request: Request) {
  const gate = await requirePermission('analytics.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const locale = await getLocale();
  return withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const [surveys, total] = await Promise.all([
      loadSurveyOverview(tenant, locale, SURVEY_OVERVIEW_LIMIT, OPENED_SURVEYS),
      prisma.survey.count({ where: withinTenant(OPENED_SURVEYS, tenant) }),
    ]);
    return NextResponse.json({ surveys, total });
  });
}
