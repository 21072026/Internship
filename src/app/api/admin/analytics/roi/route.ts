import { NextResponse } from 'next/server';
import { requireCapability } from '@/lib/capabilityGate';
import { can, requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { entitled } from '@/lib/entitlements';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { grantCohortIds, reportRelationScope, wholeCohortIds } from '@/lib/programScopeRule';
import { getLocale } from '@/i18n/server';
import { CURRENCY_RE, DEFAULT_ASSUMPTIONS, normaliseCurrency } from '@/lib/roi';
import { loadRoiReport, type RoiQuery } from '@/lib/roiReport';

// GET /api/admin/analytics/roi — the programme ROI report (#1895), every
// intermediate step included. Premium: ADVANCED_ANALYTICS, checked here against
// the caller's org — hiding the screen is not access control.
//
// Query: from, to (YYYY-MM-DD, inclusive; default the last 12 months),
// cohortId, currency (keep only cost lines in that currency), and the
// assumption overrides the screen edits as query state — nothing is saved:
//   unfilledRoleCostPerMonthMinor, vacancyMonthsAvoidedPerPlacement,
//   recruiterFeeAvoidedPerPlacementMinor, mentorHourValueMinor, mentorHours.
// A value that is not a number is a 400; a number the model refuses (not a
// whole minor amount, negative months) comes back as its typed error.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ASSUMPTION_KEYS = ['unfilledRoleCostPerMonthMinor', 'vacancyMonthsAvoidedPerPlacement', 'recruiterFeeAvoidedPerPlacementMinor', 'mentorHourValueMinor'] as const;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const validDay = (v: string | null) => (v && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);

export async function GET(request: Request) {
  const gate = await requirePermission('analytics.read', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, actor, grants } = gate;
  // The internship product's report (#2348): refused in a vertical without `mentorship`.
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const settingsOrg = await settingsOrgOf(session);
  if (!(await entitled(settingsOrg, 'ADVANCED_ANALYTICS'))) {
    return NextResponse.json({ error: 'feature_locked', code: 'feature_locked', feature: 'ADVANCED_ANALYTICS' }, { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const today = new Date();
  const to = validDay(params.get('to')) ?? isoDay(today);
  const defaultFrom = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate() + 1));
  let from = validDay(params.get('from')) ?? isoDay(defaultFrom);
  if (from > to) from = to;

  const assumptions: RoiQuery['assumptions'] = {};
  for (const key of ASSUMPTION_KEYS) {
    const raw = params.get(key);
    if (raw === null || raw === '') continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) return NextResponse.json({ error: 'invalid_number', field: key }, { status: 400 });
    assumptions[key] = value;
  }
  const rawHours = params.get('mentorHours');
  const mentorHours = rawHours ? Number(rawHours) : 0;
  if (!Number.isFinite(mentorHours)) return NextResponse.json({ error: 'invalid_number', field: 'mentorHours' }, { status: 400 });
  const rawCurrency = params.get('currency');
  const currency = rawCurrency && CURRENCY_RE.test(normaliseCurrency(rawCurrency)) ? normaliseCurrency(rawCurrency) : null;
  const cohortId = params.get('cohortId') || null;
  const locale = await getLocale();

  return withTenantScope(session, async () => {
    // The tenant is a hand-written conjunct (#2542): the middleware's filter is
    // a no-op while MT_ENFORCE_ISOLATION is off.
    const tenant = await tenantWhere(session);
    // A PROGRAM_ADMIN's programmes are the ones its grants name (#1577).
    const ownCohorts = withinTenant(grants ? { id: { in: grantCohortIds(grants) } } : {}, tenant);
    // Another tenant's cohort reads exactly like a missing one (#1577): the
    // report below would only come back empty, but echoing the id with a 200
    // confirms nothing and still answers a question about a foreign row.
    if (cohortId && !(await prisma.cohort.findFirst({ where: withinTenant({ AND: [{ id: cohortId }, ownCohorts] }, tenant), select: { id: true } }))) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    const [report, cohorts, canEditCosts] = await Promise.all([
      loadRoiReport(tenant, settingsOrg, locale, { from, to, cohortId, currency, assumptions, mentorHours }, grants && { relation: reportRelationScope(grants)!, costCohortIds: wholeCohortIds(grants) }),
      prisma.cohort.findMany({ where: ownCohorts, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      // Whether the screen offers to write cost lines (#4364); the write route asks again.
      can(actor, 'org.settings.write', undefined, session),
    ]);
    return NextResponse.json({
      window: { from, to },
      cohortId,
      currency,
      mentorHours,
      defaults: DEFAULT_ASSUMPTIONS,
      cohorts,
      canEditCosts,
      ...report,
    });
  });
}
