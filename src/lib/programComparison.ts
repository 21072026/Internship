// The cross-programme comparison payload (#1652) of
// GET /api/admin/analytics/programs. The route gates itself (role, `mentorship`
// capability, ADVANCED_ANALYTICS) — this only computes, inside the caller's
// tenant scope.

import type { Session } from 'next-auth';
import { cohortComparison, unassignedProgramRow } from '@/lib/analyticsReports';
import { tenantWhere } from '@/lib/tenantFilter';
import { grantCohortIds, reportRelationScope, type GrantLike } from '@/lib/programScopeRule';
import type { Locale } from '@/i18n/config';

/** `grants`: a PROGRAM_ADMIN's, and then only its programmes and relations count (#1577). */
export async function programComparison(session: Session, locale: Locale, grants?: readonly GrantLike[]) {
  const stageOrgId = session.user.orgId ?? null;
  const scope = { stageOrgId, tenant: await tenantWhere(session), locale, reach: reportRelationScope(grants) };
  const { rows, outcome } = await cohortComparison(scope);
  const unassigned = await unassignedProgramRow(scope, outcome);
  const named = grants && new Set(grantCohortIds(grants));
  return {
    // A programme is listed because a grant names it, or because a company grant reaches pairs in it.
    programs: named ? rows.filter((r) => named.has(r.id) || r.total > 0) : rows,
    // Relations with no programme, so programmes + unassigned = the tenant total.
    unassigned,
    finishedLabel: outcome.finishedLabel,
    finishedLabelIsCustom: outcome.finishedLabelIsCustom,
  };
}
