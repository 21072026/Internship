import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { scanCompanyPairs } from '@/lib/companyDuplicates';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';

// GET — the organisation's companies that look like one another (#4352).
// Read-only; `?dismissed=1` lists the pairs somebody ruled out.
export async function GET(request: Request) {
  const gate = await requirePermission('company.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const gated = await requireCapability(session.user.orgId, 'companies');
  if (gated) return gated;

  return withTenantScope(session, async () => {
    const dismissed = new URL(request.url).searchParams.get('dismissed') === '1';
    return NextResponse.json({ pairs: await scanCompanyPairs(resolveOrgId(session), { dismissed }) });
  });
}
