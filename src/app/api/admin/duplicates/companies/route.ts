import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { pickableCompanies, scanCompanyPairs } from '@/lib/companyDuplicates';
import { recordPickOf } from '@/lib/recordPick';
import { tenantWhere } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';

// GET — the organisation's companies that look like one another (#4352).
// Read-only; `?dismissed=1` lists the pairs somebody ruled out, `?q=` or `?id=`
// answers companies to pick a pair from by hand (#4566).
export async function GET(request: Request) {
  const gate = await requirePermission('company.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const gated = await requireCapability(session.user.orgId, 'companies');
  if (gated) return gated;

  return withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const pick = recordPickOf(params);
    if (pick) return NextResponse.json({ records: await pickableCompanies(await tenantWhere(session), pick) });
    const dismissed = params.get('dismissed') === '1';
    return NextResponse.json({ pairs: await scanCompanyPairs(resolveOrgId(session), { dismissed }) });
  });
}
