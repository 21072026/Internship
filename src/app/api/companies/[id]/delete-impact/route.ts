import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { DELETE_IMPACT, impactOf, impactSelect } from '@/lib/deleteImpact';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { scheduledAnnouncementsNaming } from '@/lib/scheduledAudience';
import { logger } from '@/lib/logger';

// What deleting this company would cost (#2441).
//
// The delete route itself has existed for a long time; what was missing is the
// sentence before it. `window.confirm("Are you sure you want to delete X?")`
// names the company and nothing else, so the one fact an admin needs — that some
// kinds of row go WITH it and others merely lose their link — was only
// discoverable by doing it.
//
// Which relations are counted, and on which side, is `src/lib/deleteImpact.ts`.
//
// ADMIN-only and inside `withTenantScope`, matching the DELETE it precedes
// exactly: a count of an account's records is the same fact as the records.

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const gate = await requirePermission('company.read', { request: _request });
    if ('error' in gate) return gate.error;
    const { session } = gate;

    return await withTenantScope(session, async () => {
      // Tenant-filtered by hand like the DELETE it precedes (#2542): a company
      // of another tenant is the same 404 as one that does not exist.
      const company = await prisma.company.findFirst({
        where: withinTenant({ id }, await tenantWhere(session)),
        select: {
          id: true,
          name: true,
          _count: { select: impactSelect(DELETE_IMPACT.Company) },
        },
      });

      if (!company) {
        return NextResponse.json({ error: 'Company not found' }, { status: 404 });
      }

      const impact = impactOf(DELETE_IMPACT.Company, company._count);
      const announcements = await scheduledAnnouncementsNaming(await settingsOrgOf(session), 'companyIds', id);
      return NextResponse.json({ impact: { name: company.name, cascade: impact.cascade, detach: { ...impact.detach, ...announcements } } });
    });
  } catch (error) {
    logger.error('Company delete impact error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
