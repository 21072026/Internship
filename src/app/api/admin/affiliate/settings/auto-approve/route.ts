import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { AffiliateSettingsError, saveAutoApprovePartners } from '@/lib/affiliateProgramSettings';

// PUT { autoApprovePartners: boolean } — whether an application from the public
// form becomes a partner at once (#4077, src/lib/affiliateApplications.ts).
// `affiliate.write`, MARKETING only; the org comes from the session. Anything but
// a boolean is 400 `invalid_input`. The current value is in GET
// /api/admin/affiliate/applications (`autoApprovePartners`).
export async function PUT(request: Request) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('autoApprovePartners' in body)) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  try {
    const result = await saveAutoApprovePartners(orgId, (body as { autoApprovePartners: unknown }).autoApprovePartners, auth.session.user.id);
    if (!result.ok) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof AffiliateSettingsError) return NextResponse.json({ code: e.code }, { status: 409 });
    throw e;
  }
}
